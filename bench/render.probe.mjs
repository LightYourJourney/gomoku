/**
 * 渲染性能探针：`yarn bench:render`。
 *
 * 跑在**生产构建**上（自己拉起 vite preview），量三件事：
 *   1. 首屏：TTFB / FCP / LCP，以及响应结束到 `DOMContentLoaded` 的间隔。
 *      异步挂载可能在 DCL 之后，这一项不是 React 首次提交耗时
 *   2. 落子一手的成本：分别量派发 click 到事件返回、到观察到对应棋子 DOM 的耗时
 *   3. DOM 元素总数
 *
 * 与 `yarn bench` 分开：那个是引擎的纯计算基准，跑在 Node 里；
 * 这个要真浏览器，且只在改了棋盘/首屏渲染时才需要重跑。
 */
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from '@playwright/test'

import { startPreview } from './preview.mjs'
import { measureBoardEvent } from './render-event.mjs'

const MOVES = 30
/** 长棋谱的手数。真人很少下到 100 手以上，200 是压力档。 */
const LONG_RECORD_MOVES = 200

/**
 * 200 手的合法手顺。
 *
 * 用 `src/core/game.test.ts` 的 `drawOrder()` 同款填充模式（`(x + 2y) % 4 < 2`
 * 决定黑子）：横、竖、两条对角线上的最长同色连续都只有 2，而且
 * **无五连局面的任意前缀仍无五连**——所以取前 200 手直接就是合法局面，不用挑。
 */
const LONG_MOVES = (() => {
  const black = []
  const white = []
  for (let y = 0; y < 15; y += 1) {
    for (let x = 0; x < 15; x += 1) {
      ;((x + 2 * y) % 4 < 2 ? black : white).push({ x, y })
    }
  }
  const moves = []
  for (let i = 0; i < black.length && moves.length < LONG_RECORD_MOVES; i += 1) {
    moves.push(black[i])
    if (white[i] !== undefined && moves.length < LONG_RECORD_MOVES) moves.push(white[i])
  }
  return moves
})()

/**
 * 把一条棋谱写进 IndexedDB。
 *
 * **直接写库，不下一局棋**：200 手在界面上点不完；而复盘页的数据本来就来自库。
 * 库名与 store 结构跟 `bench/ui.probe.mjs` 的 `seedIndexedDb` 同源，
 * 这里只写 `records`（渲染性能不关心学习进度），所以没有把那 30 行抽出来共享。
 */
async function seedRecords(page, records) {
  await page.evaluate(async (values) => {
    /*
     * **不带版本号打开**：库由应用自己建、自己升级（调用方先进一次复盘页，让应用把库打开），
     * 这里只往现成的 `records` 表里写。原先写死 `open('gomoku-lab', 2)`，库升到 3、4 之后
     * 这一段直接抛 `VersionError`，长棋谱那一项很久没跑得起来。
     */
    const db = await new Promise((resolvePromise, rejectPromise) => {
      const request = indexedDB.open('gomoku-lab')
      request.onupgradeneeded = () => {
        request.transaction.abort()
        rejectPromise(new Error('库还没建：先让应用打开一次复盘页'))
      }
      request.onsuccess = () => resolvePromise(request.result)
      request.onerror = () => rejectPromise(request.error)
    })

    await new Promise((resolvePromise, rejectPromise) => {
      const tx = db.transaction('records', 'readwrite')
      const store = tx.objectStore('records')
      store.clear()
      for (const value of values) store.put(value)
      tx.oncomplete = () => resolvePromise()
      tx.onerror = () => rejectPromise(tx.error)
    })

    db.close()
  }, records)
}

function report(label, samples) {
  console.log(`\n${label}（${samples.length} 次）`)
  for (const [key, name] of [['dispatchMs', '事件返回'], ['domMs', '观察到目标 DOM']]) {
    const sorted = samples.map((sample) => sample[key]).sort((a, b) => a - b)
    const middle = sorted.length / 2
    const median = (sorted[Math.floor(middle)] + sorted[Math.ceil(middle) - 1]) / 2
    console.log(`  ${name}：中位 ${median.toFixed(2)} ms   最小 ${sorted[0].toFixed(2)}   最大 ${sorted.at(-1).toFixed(2)}`)
  }
}

const server = await startPreview()
const BASE_URL = server.url
let browser
try {
  browser = await chromium.launch({ channel: 'chrome' })
  const page = await browser.newPage()
  // LCP 要在导航之前就开始观察，否则条目已经错过了
  await page.addInitScript(() => {
    window.__lcp = 0
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) window.__lcp = entry.startTime
    }).observe({ type: 'largest-contentful-paint', buffered: true })
  })

  await page.goto(BASE_URL, { waitUntil: 'load' })
  // LCP 在最后一次布局后才定稿，等一拍再读
  await delay(500)

  const navigation = await page.evaluate(() => {
    const [entry] = performance.getEntriesByType('navigation')
    const fcp = performance.getEntriesByName('first-contentful-paint')[0]
    return {
      ttfb: Math.round(entry.responseStart),
      responseToDcl: Math.round(entry.domContentLoadedEventEnd - entry.responseEnd),
      fcp: fcp === undefined ? null : Math.round(fcp.startTime),
      lcp: Math.round(window.__lcp ?? 0),
    }
  })

  console.log(`首屏（${BASE_URL}）`)
  console.log(`  TTFB                 ${navigation.ttfb} ms`)
  console.log(`  响应结束→DCL         ${navigation.responseToDcl} ms`)
  console.log(`  FCP                  ${navigation.fcp ?? '—'} ms`)
  console.log(`  LCP                  ${navigation.lcp} ms`)

  await page.getByRole('radio', { name: '本地双人' }).click()

  // 互不相邻的空位，避免落在同一片区域上
  const points = []
  for (let y = 2; y <= 12 && points.length < MOVES; y += 2) {
    for (let x = 1; x <= 13 && points.length < MOVES; x += 3) points.push([x, y])
  }

  const samples = []
  for (const point of points) samples.push(await page.evaluate(measureBoardEvent, { point }))
  const count = await page.getByTestId(/^stone-/).count()
  if (samples.length !== MOVES || count !== MOVES) {
    throw new Error(`期望 ${MOVES} 手，实测 ${samples.length} 次、${count} 颗棋子`)
  }
  report('落子一手 click', samples)

  const elements = await page.evaluate(() => document.getElementsByTagName('*').length)
  console.log(`\nDOM 元素总数  ${elements}`)

  /*
   * 拖动回放时间轴的成本。
   *
   * 回放位置是**纯派生**的——`replay(moves.slice(0, cursor))` 每次重算，
   * 棋盘还要为落过的每一手渲染一个编号徽标。9 手局的成本量不出来，
   * 所以这里造一条 200 手的（任务书 §十 点名的「长棋谱播放」）。
   */
  const recordOf = (seq, moves) => ({
    seq,
    schemaVersion: 1,
    firstPlayer: 1,
    mode: 'pvp',
    humanColor: 1,
    difficulty: 'easy',
    resignedBy: moves.length % 2 === 0 ? 1 : 2,
    winner: moves.length % 2 === 0 ? 2 : 1,
    createdAt: null,
    moves,
  })
  await page.goto(BASE_URL)
  // 进一次复盘页，让应用把库建好（见 `seedRecords`）
  await page.getByRole('button', { name: '复盘', exact: true }).click()
  await page.getByRole('heading', { level: 1, name: '复盘' }).waitFor()

  /*
   * 棋谱库一批 50 局的渲染成本。每一行带一张终局缩略盘（`MiniBoard`）：一行多一个 SVG，
   * 里面是取景窗内的网格线与棋子。50 局的手数从 20 到 69 各不相同（同一手顺是同一局，会被去重）。
   */
  await seedRecords(
    page,
    Array.from({ length: 50 }, (_, i) => recordOf(i + 1, LONG_MOVES.slice(0, 20 + i))),
  )
  await page.reload()
  const listStart = Date.now()
  await page.getByRole('button', { name: '复盘', exact: true }).click()
  await page.getByTestId('record-50').waitFor()
  const listMs = Date.now() - listStart
  const listStats = await page.evaluate(() => ({
    rows: document.querySelectorAll('[data-testid^="record-"]').length,
    thumbs: document.querySelectorAll('[data-testid="mini-board"]').length,
    thumbElements: [...document.querySelectorAll('[data-testid="mini-board"]')].reduce(
      (sum, svg) => sum + svg.getElementsByTagName('*').length,
      0,
    ),
    elements: document.getElementsByTagName('*').length,
  }))
  if (listStats.rows !== 50 || listStats.thumbs !== 50) {
    throw new Error(`期望 50 局与 50 张缩略盘，实见 ${listStats.rows} 局与 ${listStats.thumbs} 张`)
  }
  console.log(`\n棋谱库列表（${listStats.rows} 局，${listStats.thumbs} 张缩略盘）`)
  console.log(`  点「复盘」到最新一行出现  ${listMs} ms（含读库）`)
  console.log(`  DOM 元素总数 ${listStats.elements}，其中缩略盘 ${listStats.thumbElements}`)

  await seedRecords(page, [recordOf(1, LONG_MOVES)])
  await page.reload()
  await page.getByRole('button', { name: '复盘', exact: true }).click()
  await page.getByTestId('record-1').click()
  await page.waitForSelector(`[data-testid="move-counter"]:has-text("0 / ${LONG_RECORD_MOVES}")`)

  const seeks = [10, 50, 90, 130, 170, LONG_RECORD_MOVES - 1]
  const seekSamples = []
  for (const seek of seeks) {
    seekSamples.push(await page.evaluate(measureBoardEvent, { seek, total: LONG_RECORD_MOVES }))
  }
  report(`拖动回放时间轴 input（${LONG_RECORD_MOVES} 手棋谱）`, seekSamples)
} finally {
  await Promise.all([browser?.close(), server.close()])
}
