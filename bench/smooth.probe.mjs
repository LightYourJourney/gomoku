/**
 * 流畅度探针：`yarn bench:smooth`。
 *
 * 跑在**生产构建**上（自己拉起 vite preview），量两件「点下去之后要等多久」的事：
 *
 *   1. **整局的第一手**：从 `pointerdown` 到棋子出现在盘上的时间，以及这段时间里主线程的长任务。
 *      每一轮都**新开一个浏览器进程**——卡顿来自进程里第一次创建音频上下文，
 *      同一进程里量第二次是量不到的。按下与抬起之间留 100ms，这是人手的节奏；
 *      脚本默认的「同时按下抬起」会把问题量没。
 *   2. **首访时的标题字体**：字体到达时刻比首次绘制晚多少（晚到期间标题是系统字），
 *      以及字体资源请求了几次。在模拟的快 / 慢 4G 下各量一次。
 *      这一项**量了但没有修**：预载能让字体先到，代价是 44 kB 的字体与主包抢带宽，
 *      首次绘制晚 40 ms（快 4G）/ 200 ms（慢 4G）；`fetchpriority="low"` 在本地的 HTTP/1.1
 *      预览服务上量不出任何区别。留着这一项，是为了将来在真实的 HTTP/2 上重量。
 *
 * 数字受机器负载影响，只用来看量级和方向；没有阈值，不进闸门。
 * 要对比两个提交，请各自构建后交替多跑几轮（见 AGENTS.md 的 A/B 约定）。
 */
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from '@playwright/test'

const PORT = 5187
const BASE_URL = `http://localhost:${PORT}`
const ROUNDS = 3
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/** Chrome DevTools 的两档预设：延迟（ms）与上下行（字节 / 秒） */
const NETWORKS = {
  '快 4G': { latency: 60, downloadThroughput: (9e6 / 8) | 0, uploadThroughput: (1.5e6 / 8) | 0 },
  '慢 4G': { latency: 150, downloadThroughput: (1.6e6 / 8) | 0, uploadThroughput: (0.75e6 / 8) | 0 },
}

function startPreview() {
  return spawn('yarn', ['vite', 'preview', '--port', String(PORT), '--strictPort'], {
    cwd: repoRoot,
    stdio: 'ignore',
  })
}

async function waitForServer() {
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      const response = await fetch(BASE_URL)
      if (response.ok) return
    } catch {
      // 还没起来
    }
    await delay(500)
  }
  throw new Error(`预览服务器在 ${BASE_URL} 上没起来——先跑一次 yarn build`)
}

/** 冷浏览器里的第一手 */
async function firstMove() {
  const browser = await chromium.launch({ channel: 'chrome' })
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    await page.addInitScript(() => {
      window.__long = []
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) window.__long.push([entry.startTime, entry.duration])
      }).observe({ type: 'longtask', buffered: true })
      window.addEventListener('pointerdown', () => (window.__down = performance.now()), { capture: true, once: true })
    })
    await page.goto(BASE_URL, { waitUntil: 'load' })
    const cell = page.locator('[role="gridcell"][aria-label^="H8 "]')
    await cell.waitFor()
    await delay(600)

    const box = await cell.boundingBox()
    await page.evaluate(() => {
      const started = () => window.__down
      const tick = () => {
        if (document.querySelector('[data-testid^="stone-"]') !== null && started() !== undefined) {
          /*
           * rAF 的回调跑在这一帧的绘制之前，中间插不进别的任务：
           * 棋子已经在 DOM 里，这一帧画出来的就是它。
           * 不能再等一帧才记——那样紧跟在绘制后面的任务会被算到「棋子出现之前」。
           */
          window.__shown = performance.now()
          return
        }
        requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await delay(100)
    await page.mouse.up()
    await page.waitForFunction(() => window.__shown !== undefined, null, { timeout: 15_000 })
    await delay(1200)

    return await page.evaluate(() => {
      const from = window.__down
      const to = window.__shown
      const inside = window.__long.filter(([start, duration]) => start + duration > from && start < to)
      const after = window.__long.filter(([start]) => start >= to)
      return {
        // 减去人为留的 100ms 按压
        downToStone: Math.round(to - from - 100),
        blockedBeforeStone: Math.round(inside.reduce((sum, [, duration]) => sum + duration, 0)),
        blockedAfterStone: Math.round(after.reduce((sum, [, duration]) => sum + duration, 0)),
      }
    })
  } finally {
    await browser.close()
  }
}

async function titleFont(browser, network, path) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  try {
    const page = await context.newPage()
    const cdp = await context.newCDPSession(page)
    await cdp.send('Network.enable')
    await cdp.send('Network.emulateNetworkConditions', { offline: false, ...NETWORKS[network] })
    await page.goto(BASE_URL + path, { waitUntil: 'load' })
    await page.waitForSelector('[data-title-font]')
    return await page.evaluate(async () => {
      await document.fonts.ready
      // 首次绘制的条目是异步登记的：页面已经画出来了，条目可能还没到。读早了会得到一个假的 0
      const fcp = await new Promise((done) => {
        new PerformanceObserver((list, observer) => {
          const entry = list.getEntriesByName('first-contentful-paint')[0]
          if (entry === undefined) return
          observer.disconnect()
          done(entry.startTime)
        }).observe({ type: 'paint', buffered: true })
      })
      const fonts = performance.getEntriesByType('resource').filter((entry) => /\.woff2(\?|$)/.test(entry.name))
      const arrived = Math.max(0, ...fonts.map((entry) => entry.responseEnd))
      return {
        fcp: Math.round(fcp),
        fontStart: Math.round(Math.min(...fonts.map((entry) => entry.startTime))),
        fontArrived: Math.round(arrived),
        // 正数：标题先用系统字画了这么久才换过来；负数或 0：字体先到
        lateBy: Math.round(arrived - fcp),
        fontRequests: fonts.length,
      }
    })
  } finally {
    await context.close()
  }
}

const server = startPreview()
let browser
try {
  await waitForServer()

  console.log(`\n第一手（冷浏览器，${ROUNDS} 轮；ms）`)
  console.log('  轮  按下→棋子画出  其间主线程被占  画出之后被占')
  for (let round = 1; round <= ROUNDS; round++) {
    const result = await firstMove()
    console.log(
      `  ${round}   ${String(result.downToStone).padStart(6)}        ${String(result.blockedBeforeStone).padStart(6)}        ${String(result.blockedAfterStone).padStart(6)}`,
    )
  }

  browser = await chromium.launch({ channel: 'chrome' })
  console.log('\n标题字体（首访；ms）')
  console.log('  网络   页面     首次绘制  字体开始下  字体到达  晚到  请求数')
  for (const network of Object.keys(NETWORKS)) {
    for (const path of ['/', '/learn']) {
      const result = await titleFont(browser, network, path)
      console.log(
        `  ${network}  ${path.padEnd(7)}  ${String(result.fcp).padStart(6)}  ${String(result.fontStart).padStart(8)}  ${String(result.fontArrived).padStart(8)}  ${String(result.lateBy).padStart(5)}  ${String(result.fontRequests).padStart(4)}`,
      )
    }
  }
  console.log('')
} finally {
  await browser?.close()
  server.kill()
}
