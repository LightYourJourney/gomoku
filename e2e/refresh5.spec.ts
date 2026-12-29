import { expect, test, type Page } from '@playwright/test'

/**
 * UI/UX 第五轮（收边）在真实浏览器里才验得了的部分。
 * 方案与每一步的验收口径见 `docs/ui-redesign/V5_FINISHING_EDGES.md`。
 */

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (window.sessionStorage.getItem('e2e-fresh') === null) {
      window.localStorage.clear()
      window.sessionStorage.setItem('e2e-fresh', '1')
    }
  })
})

const THUMB = 'nav[aria-label="主导航"] .slide-thumb'

/**
 * 开始逐帧记录顶栏底块的 x，并把当前那个节点存下来，换页后拿它与新的比。
 * 同时数这个节点上 `transform` 的 `transitionrun`：逐帧采样在机器很忙时会漏帧——
 * 换到对战页那一下主线程要渲染整个对战页，200ms 的过渡可能整段落在一次长任务里
 * （合成线程照样在播，主线程的采样只看到起点和终点），Firefox 在高负载下这样红过一次。
 *
 * `slideMs`：只在「量途经位置」那一趟用——把这枚底块的过渡时长拉长（内联样式，只改时长；
 * 过渡的属性与曲线仍是样式表里那一条）。见 `walkNav` 调用处的说明。
 * 拉长之前先把样式表算出来的时长记下来（`seconds`）：拉长之后的那一趟证明不了「真实时长够不够滑」，
 * 这个数由不拉长的那一趟来判。
 */
async function startSampling(page: Page, slideMs?: number): Promise<void> {
  await page.evaluate(
    ({ selector, slideMs }) => {
      const w = window as unknown as {
        __thumbNode: HTMLElement | null
        __thumbXs: Set<number>
        __sampling: boolean
        __thumbRuns: number
        __thumbSeconds: number
      }
      w.__thumbNode = document.querySelector<HTMLElement>(selector)
      w.__thumbXs = new Set()
      w.__sampling = true
      w.__thumbRuns = 0
      // 计算值一律以秒序列化（`0.2s`）；读不到节点记 NaN，下面的 `>=` 断言自然会红
      w.__thumbSeconds =
        w.__thumbNode === null ? Number.NaN : Number.parseFloat(getComputedStyle(w.__thumbNode).transitionDuration)
      if (slideMs !== undefined) w.__thumbNode?.style.setProperty('transition-duration', `${slideMs}ms`)
      w.__thumbNode?.addEventListener('transitionrun', (event) => {
        if ((event as TransitionEvent).propertyName === 'transform') w.__thumbRuns += 1
      })
      const tick = () => {
        const node = document.querySelector(selector)
        if (node) w.__thumbXs.add(Math.round(node.getBoundingClientRect().x))
        if (w.__sampling) requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    },
    { selector: THUMB, slideMs },
  )
}

interface ThumbSample {
  /** 换页后底块还是不是原来那个节点 */
  same: boolean
  /** 途经的不同位置数（按整像素） */
  positions: number
  /** 这枚底块上起了几次 `transform` 过渡 */
  runs: number
  /** 点击之前、样式表算出来的过渡时长（秒）。放慢的那一趟从第二步起读到的是拉长后的值，不用它 */
  seconds: number
}

/**
 * 等底块停稳（过渡 200ms，留足余量）后停止记录。
 * 放慢的那一趟（`slideMs`）到这时还在半路，那一趟只用得着途经的位置数。
 */
async function stopSampling(page: Page): Promise<ThumbSample> {
  await page.waitForTimeout(600)
  return page.evaluate((selector) => {
    const w = window as unknown as {
      __thumbNode: Element | null
      __thumbXs: Set<number>
      __sampling: boolean
      __thumbRuns: number
      __thumbSeconds: number
    }
    w.__sampling = false
    return {
      same: w.__thumbNode !== null && w.__thumbNode === document.querySelector(selector) && w.__thumbNode.isConnected,
      positions: w.__thumbXs.size,
      runs: w.__thumbRuns,
      seconds: w.__thumbSeconds,
    }
  }, THUMB)
}

async function walkNav(page: Page, slideMs?: number): Promise<Array<ThumbSample & { name: string }>> {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  const nav = page.getByRole('navigation', { name: '主导航' })
  await expect(nav.getByRole('button', { name: '对战', exact: true })).toHaveAttribute('aria-current', 'page')
  const out: Array<ThumbSample & { name: string }> = []
  for (const name of ['教学', '残局', '复盘', '对战']) {
    await startSampling(page, slideMs)
    await nav.getByRole('button', { name, exact: true }).click()
    await expect(nav.getByRole('button', { name, exact: true })).toHaveAttribute('aria-current', 'page')
    out.push({ name, ...(await stopSampling(page)) })
  }
  return out
}

test.describe('顶栏只建一次', () => {
  test('换页时底块是同一个节点，并且真的滑过去（按样式表的时长起了 transform 过渡；放慢之后采样到的途经位置 ≥ 3）', async ({ page }) => {
    for (const step of await walkNav(page)) {
      expect(step.same, `换到「${step.name}」后底块不是原来那个节点（顶栏被重建了）`).toBe(true)
      expect(step.runs, `换到「${step.name}」时底块上 transform 过渡的次数`).toBeGreaterThanOrEqual(1)
      // 时长不是「有就行」：1ms 的过渡也会报 `transitionrun`，眼睛看到的却是直接跳过去。
      // 0.1s 在 60Hz 下是 6 帧——原先「按真实时长采到 ≥ 3 个位置」要的就是这个量级（令牌 `--dur-slide` 现为 0.2s）
      expect(step.seconds, `换到「${step.name}」前底块的 transition-duration（秒）`).toBeGreaterThanOrEqual(0.1)
    }
    /*
     * 至少有一次换页里主线程采到了过程本身（不是只靠事件说「起了过渡」）。
     *
     * 这一趟把底块的过渡拉长到 2 秒再采。按真实的 200ms 采，判的其实是「主线程在 200ms 里抢不抢得到
     * 3 帧」：换页那一下它正忙着渲染新页面，CI 的 WebKit 上四次换页全都只采到起点和终点（`Received: 0`，
     * v0.12.1 的标签构建与 12-17 的 d1d2633 各红一次），与底块滑没滑无关。
     * 「按样式表里的时长真的起了过渡」上一趟已经逐页判过（`runs` 与 `seconds`，那一趟不动时长）；这一趟要证的是
     * 「过渡途经中间位置，不是从起点跳到终点」——拉长之后在 `stopSampling` 等的 600ms 里只走完一小段，
     * 采到的全是途中位置，帧率再低也够 3 个。
     */
    const sampled = (await walkNav(page, 2000)).filter((step) => step.positions >= 3)
    expect(sampled.length, '四次换页里采样到途经 ≥ 3 个位置的次数').toBeGreaterThanOrEqual(1)
  })

  test('减少动态：仍是同一个节点，但不滑（途经 ≤ 2 个位置）', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    for (const step of await walkNav(page)) {
      expect(step.same, `换到「${step.name}」后底块不是原来那个节点（顶栏被重建了）`).toBe(true)
      expect(step.runs, `换到「${step.name}」时底块上 transform 过渡的次数`).toBe(0)
      expect(step.positions, `换到「${step.name}」时底块途经的位置数`).toBeLessThanOrEqual(2)
    }
  })
})

/*
 * 纯文字的课程步骤（V5 方案 D，所有者定「不画棋盘框」）。「基本规则」第 3 步没有棋盘。
 * 原先那一步占着一块棋盘大小的空框，手机上正文被推到 400px 以下。
 */
test.describe('纯文字的课程步骤', () => {
  async function openTextOnlyStep(page: Page): Promise<void> {
    await page.goto('/learn/rules')
    const next = page.getByRole('button', { name: '下一步' })
    await next.click()
    await next.click()
    await expect(page.getByRole('heading', { level: 2, name: '下满没人赢就是和棋' })).toBeVisible()
  }

  test('手机上不画棋盘框，讲解紧跟在工具栏下面', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await openTextOnlyStep(page)
    await expect(page.getByTestId('board')).toHaveCount(0)
    await expect(page.getByText('这一页没有棋盘')).toHaveCount(0)
    const title = (await page.getByRole('heading', { level: 2, name: '下满没人赢就是和棋' }).boundingBox())!
    // 顶栏 + 工具栏约 115px；原先空框占到 470 左右，标题落在 520 以下
    expect(title.y).toBeLessThan(260)
  })

  test('宽屏铺满两栏，收成居中的阅读列（不留一块空桌面）', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openTextOnlyStep(page)
    await expect(page.getByTestId('board')).toHaveCount(0)
    const step = (await page.getByTestId('lesson-step').boundingBox())!
    expect(step.width).toBeGreaterThan(1400)
    const body = (await page.getByText(/225 个点全部下满/).boundingBox())!
    // 阅读列 36rem，居中：左右空白相差不过 1 个字
    expect(body.width).toBeLessThanOrEqual(576 + 1)
    expect(Math.abs(body.x - (1440 - body.x - body.width))).toBeLessThan(20)
  })

  test('翻回有棋盘的一步，棋盘与右栏照常回来', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openTextOnlyStep(page)
    await page.getByRole('button', { name: '上一步' }).click()
    await expect(page.getByTestId('board')).toBeVisible()
    const board = (await page.getByTestId('board').boundingBox())!
    const step = (await page.getByTestId('lesson-step').boundingBox())!
    expect(step.x).toBeGreaterThan(board.x + board.width)
    expect(board.width).toBeGreaterThanOrEqual(320)
  })
})

/*
 * 手机横屏（V5 方案 E，所有者定「加并排布局」）。
 * 视口取真机横屏去掉浏览器栏之后的可视区（Playwright 的 Pixel 7 / iPhone 15 Pro Max landscape）。
 * 改之前 863×360 下棋盘只有 177px。第八轮起顶栏让到棋盘右边，棋盘不小于 320。
 */
test.describe('手机横屏的对战页', () => {
  for (const [width, height] of [
    [863, 360],
    [814, 380],
    [844, 390],
    [915, 412],
  ] as const) {
    test(`${width}×${height}：棋盘在左、状态与操作在右，都在首屏`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.goto('/')
      const board = page.getByTestId('board')
      await expect(board).toBeVisible()
      const b = (await board.boundingBox())!
      const status = (await page.getByTestId('battle-center-column').locator('> *').first().boundingBox())!
      const controls = (await page.getByRole('group', { name: '对局操作' }).boundingBox())!

      expect(b.width).toBeGreaterThanOrEqual(320)
      // WebKit 的棋盘 SVG 在所有布局里都比宽多 2px（既有，`layout.spec.ts` 的 pixelTolerance 同样放宽）
      expect(Math.abs(b.width - b.height)).toBeLessThanOrEqual(test.info().project.name.includes('webkit') ? 3 : 1)
      // 并排：状态与操作都在棋盘右边
      expect(status.x).toBeGreaterThanOrEqual(b.x + b.width)
      expect(controls.x).toBeGreaterThanOrEqual(b.x + b.width)
      // 状态紧跟在顶栏下面、操作贴底，两者与棋盘都在首屏里
      const header = (await page.getByRole('banner').boundingBox())!
      expect(header.x).toBeGreaterThanOrEqual(b.x + b.width)
      expect(status.y - (header.y + header.height)).toBeGreaterThanOrEqual(0)
      expect(status.y - (header.y + header.height)).toBeLessThanOrEqual(8)
      expect(controls.y).toBeGreaterThan(b.y + b.height / 2)
      expect(b.y + b.height).toBeLessThanOrEqual(height)
      expect(controls.y + controls.height).toBeLessThanOrEqual(height)
      // 不横向滚动
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    })
  }

  test('竖屏与矮的桌面窗口不进这一档', async ({ page }) => {
    // 1280×450：宽 1024 以上的矮窗口归两栏布局，不归手机横屏
    await page.setViewportSize({ width: 1280, height: 450 })
    await page.goto('/')
    await expect(page.getByTestId('board')).toBeVisible()
    const layout = await page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="battle-center-column"]')!).display)
    expect(layout).toBe('flex')
    await page.setViewportSize({ width: 390, height: 844 })
    const portrait = await page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="battle-center-column"]')!).display)
    expect(portrait).toBe('flex')
  })
})

/*
 * 第四轮留下的、没有测试守着的验收（V4 §9.5，V5 方案 G）。
 */
test.describe('第四轮补测', () => {
  test('触屏下棋盘尺寸与位置不变：点击区扩出去的只是透明层，不挤棋盘', async ({ browser }) => {
    const measure = async (hasTouch: boolean) => {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch, isMobile: hasTouch })
      const page = await context.newPage()
      await page.goto('/')
      await expect(page.getByTestId('board')).toBeVisible()
      const coarse = await page.evaluate(() => matchMedia('(pointer: coarse)').matches)
      const box = (await page.getByTestId('board').boundingBox())!
      await context.close()
      return { coarse, box }
    }
    const mouse = await measure(false)
    const touch = await measure(true)
    // 先确认两边真的分别命中了「细指针 / 粗指针」，否则这条比较没有意义
    expect(mouse.coarse).toBe(false)
    expect(touch.coarse).toBe(true)
    for (const key of ['x', 'y', 'width', 'height'] as const) {
      expect(Math.abs(touch.box[key] - mouse.box[key]), key).toBeLessThanOrEqual(1)
    }
  })

  test('文字放大到 200%：顶栏退成两行之后，底块仍压在当前页上', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/')
    await page.addStyleTag({ content: 'html { font-size: 32px }' })
    // 先确认顶栏真的退成了两行（导航落在主题键下面），否则这条量的是一行的情形
    const navBox = (await page.getByRole('navigation', { name: '主导航' }).boundingBox())!
    const themeBox = (await page.getByRole('button', { name: /^主题/ }).boundingBox())!
    expect(navBox.y).toBeGreaterThanOrEqual(themeBox.y + themeBox.height - 1)
    for (const name of ['对战', '残局']) {
      const nav = page.getByRole('navigation', { name: '主导航' })
      await nav.getByRole('button', { name, exact: true }).click()
      const item = nav.getByRole('button', { name, exact: true })
      await expect(item).toHaveAttribute('aria-current', 'page')
      // 等底块的 200ms 过渡走完
      await expect
        .poll(async () => {
          const [t, i] = await Promise.all([page.getByTestId('nav-thumb').boundingBox(), item.boundingBox()])
          return Math.abs(t!.x - i!.x) + Math.abs(t!.y - i!.y) + Math.abs(t!.width - i!.width)
        })
        .toBeLessThanOrEqual(3)
    }
  })
})

test.describe('二级页面拉齐之后', () => {
  // V5 方案第六节 B：按钮从 24px 变 36px，侧栏变长；主操作仍要在首屏
  for (const [width, height] of [
    [1440, 900],
    [1280, 680],
  ] as const) {
    test(`${width}×${height}：编辑器的「分析当前局面」仍在首屏`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.goto('/review/editor')
      await expect(page.getByRole('button', { name: '分析当前局面' })).toBeInViewport({ ratio: 1 })
    })
  }

  test('深色下选中的导航项：停稳之后描边仍看得见（画在最上面的按钮上）', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    const current = page.getByRole('navigation', { name: '主导航' }).locator('[aria-current="page"]')
    await expect.poll(() => current.evaluate((node) => getComputedStyle(node).boxShadow)).toMatch(/inset/)
  })

  test('「认输」有一道看得见的细边', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    const style = await page.getByRole('button', { name: '认输' }).evaluate((node) => {
      const s = getComputedStyle(node)
      return { width: s.borderTopWidth, color: s.borderTopColor, bg: s.backgroundColor }
    })
    expect(style.width).toBe('1px')
    expect(style.color).not.toBe(style.bg)
    expect(style.color).not.toMatch(/rgba\(0, 0, 0, 0\)|transparent/)
  })
})

