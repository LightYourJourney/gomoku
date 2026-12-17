import { expect, test, type Locator, type Page } from '@playwright/test'
import { REPLAY_STEP_MS } from '../src/store/replayStore'
import { seedGameRecords } from './helpers/seed'

/**
 * 等一段时间，用来证明「某件事没有发生」（没有遗留定时器在后台推进游标）。
 *
 * 这类等待**没有可轮询的事件**，固定驻留是正确构造；但时长必须由源码里的
 * 步进间隔推导——写死的话，将来把 `REPLAY_STEP_MS` 调大，等待就静默地不再
 * 覆盖一个周期，用例会变得什么都不证明却依然全绿。
 * 取三个周期：够让一个仍然活着的定时器推进三格，游标不可能还停在 0。
 */
const REPLAY_DWELL_MS = REPLAY_STEP_MS * 3

/**
 * 复盘流程的端到端验收。
 *
 * 成局方式用**本地双人**：没有 AI 应手，每一手都由测试点出，完全确定。
 * 黑棋第 7 行连五点、白棋在第 9 行陪走四点，第 9 手黑棋成五终局。
 */
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (window.sessionStorage.getItem('e2e-fresh') !== null) return
    window.localStorage.clear()
    window.sessionStorage.setItem('e2e-fresh', '1')
    indexedDB.deleteDatabase('gomoku-lab')
  })
})

type Moves = ReadonlyArray<readonly [number, number]>

/** 黑白各走一横排，黑棋第 9 手五连。 */
const NINE_MOVE_WIN: Moves = [
  [3, 7], [3, 9], [4, 7], [4, 9], [5, 7], [5, 9], [6, 7], [6, 9], [7, 7],
]

/**
 * 同为 9 手、黑棋五连，但**有一手引擎算得出亏损**：黑棋第 7 手冲四
 * （左端 C8 已被白棋堵住），白棋第 8 手没去防 H8。
 *
 * 分析类用例必须用它。上面那一局在同视界口径下**一张亏损卡片都没有**：
 * 黑棋做成的是活四，白棋堵哪头都输，引擎首选与实际着法的后续评分相同
 *（那一局以前显示的两张「分差极大」是量纲不同造成的假象，见
 * `docs/research/PHASE_A_PLAN.md` 的 D9）。
 */
const MISSED_BLOCK: Moves = [
  [3, 7], [2, 7], [4, 7], [3, 9], [5, 7], [4, 9], [6, 7], [5, 9], [7, 7],
]

/** 在本地双人模式下把一局下到黑棋五连终局。 */
async function playNineMoveWin(page: Page, moves: Moves = NINE_MOVE_WIN): Promise<void> {
  await page.getByRole('radio', { name: '本地双人' }).click()

  for (const [x, y] of moves) {
    await page.getByTestId(`intersection-${x}-${y}`).click()
  }
}

/** 从对战页切到复盘页。终局后结果弹窗会盖住导航，先关掉它。 */
async function gotoReview(page: Page): Promise<void> {
  const dismiss = page.getByRole('button', { name: '看看棋盘' })
  if (await dismiss.isVisible().catch(() => false)) await dismiss.click()
  await page.getByRole('button', { name: '复盘', exact: true }).click()
}

test('下完一局 → 弹窗说已存入 → 复盘页列出这一局', async ({ page }) => {
  await page.goto('/')
  await playNineMoveWin(page)

  // 终局弹窗如实告知入库结果
  await expect(page.getByText(/这局已存入棋谱库/)).toBeVisible()

  await page.getByRole('button', { name: '看看棋盘' }).click()
  await gotoReview(page)

  const records = page.getByTestId(/^record-/)
  await expect(records).toHaveCount(1)
  await expect(records.first()).toContainText('黑方胜')
  await expect(records.first()).toContainText('9 手')
})

test('回放：落子编号、走一步退一步、自动播放', async ({ page }) => {
  test.setTimeout(60_000)
  await page.goto('/')
  await playNineMoveWin(page)
  await page.getByRole('button', { name: '看看棋盘' }).click()
  await gotoReview(page)
  await page.getByTestId(/^record-/).first().click()

  await expect(page.getByTestId('move-counter')).toHaveText('0 / 9')

  // 走一步：计数器前进，第 1 手的编号标记出现
  await page.getByRole('button', { name: '下一步' }).click()
  await expect(page.getByTestId('move-counter')).toHaveText('1 / 9')
  await expect(page.getByTestId('board-mark-3-7')).toBeVisible()

  // 退一步：回到空盘，标记消失
  await page.getByRole('button', { name: '上一步' }).click()
  await expect(page.getByTestId('move-counter')).toHaveText('0 / 9')
  await expect(page.getByTestId('board-mark-3-7')).toHaveCount(0)

  // 自动播放开着切走再切回：复盘页整个卸载重建，回到列表；
  // 重新打开时必须从 0 开始，且**不会有遗留定时器在后台自己推进**。
  await page.getByRole('button', { name: '自动播放' }).click()
  await expect(page.getByRole('button', { name: '暂停' })).toBeVisible()

  await page.getByRole('button', { name: '对战', exact: true }).click()
  await page.waitForTimeout(REPLAY_DWELL_MS)
  await gotoReview(page)
  await page.getByTestId(/^record-/).first().click()

  const counter = page.getByTestId('move-counter')
  await expect(counter).toHaveText('0 / 9')
  await page.waitForTimeout(REPLAY_DWELL_MS)
  await expect(counter).toHaveText('0 / 9')
})

test('刷新后棋谱仍在（IndexedDB 持久）', async ({ page }) => {
  await page.goto('/')
  await playNineMoveWin(page)
  // 等「已存入」——它是写入落库完成的信号；不等就刷新会打断事务
  await expect(page.getByText(/这局已存入棋谱库/)).toBeVisible()
  await page.getByRole('button', { name: '看看棋盘' }).click()

  await page.reload()
  // 刷新后这局仍是终局，结果弹窗重新出现——先关掉再进复盘
  await page.getByRole('button', { name: '看看棋盘' }).click()
  await gotoReview(page)

  await expect(page.getByTestId(/^record-/)).toHaveCount(1)
})

test('分析：逐手跑完并给出结论，标注引擎出处', async ({ page }) => {
  test.setTimeout(90_000)
  await page.goto('/')
  await playNineMoveWin(page, MISSED_BLOCK)
  await page.getByRole('button', { name: '看看棋盘' }).click()
  await gotoReview(page)
  await page.getByTestId(/^record-/).first().click()

  // 结论的出处必须写在面板上
  await expect(page.getByTestId('analysis-source')).toContainText('中级 · 1000ms')
  await expect(page.getByTestId('analysis-source')).toContainText('引擎 search-6')

  await page.getByRole('button', { name: '开始分析' }).click()

  // 9 手局 = 9 个局面请求，外加着法与引擎首选不同的手各一个对照请求，串行跑完
  await expect(page.getByTestId('analysis-progress')).toContainText('9 / 9', { timeout: 60_000 })
  // 给出结论，且带引擎推荐坐标：白棋第 8 手漏防冲四，引擎要它堵 H8
  const verdict = page.getByTestId(/^verdict-/).first()
  await expect(verdict).toContainText('第 8 手')
  await expect(verdict).toContainText('引擎推荐 H8')
})

test('空状态那颗「开始一局对战」真的切到对战页', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '复盘', exact: true }).click()

  // 全新会话（beforeEach 清过库）→ 空状态
  await expect(page.getByText('还没有保存的对局')).toBeVisible()
  await page.getByRole('button', { name: '开始一局对战' }).click()

  // 真的落在对战页上：状态条与棋盘都在，而不是只换了个界面外观
  await expect(page.getByTestId('status-pill')).toBeVisible()
  await expect(page.getByTestId('board')).toBeVisible()
})

/** 开一局、打完、进复盘、点开第一条。四条新用例开头都是这套，抽出来。 */
async function openFirstRecord(page: Page, moves: Moves = NINE_MOVE_WIN): Promise<void> {
  await page.goto('/')
  await playNineMoveWin(page, moves)
  await page.getByRole('button', { name: '看看棋盘' }).click()
  await gotoReview(page)
  await page.getByTestId(/^record-/).first().click()
  await expect(page.getByTestId('move-counter')).toHaveText('0 / 9')
}

/*
 * 走到头的那颗按钮当场被禁用，焦点掉到 `<body>`（生产构建 Chrome 实测）。
 * 落点是反方向那颗。jsdom 不做焦点修正，只有真浏览器能证明焦点真的没丢。
 */
test('键盘逐步走到终局：焦点从被禁用的「下一步」落到「上一步」；「终局」「开局」互为落点', async ({ page }) => {
  await openFirstRecord(page)

  const next = page.getByRole('button', { name: '下一步' })
  await next.focus()
  for (let i = 0; i < 9; i++) await page.keyboard.press('Enter')
  await expect(page.getByTestId('move-counter')).toHaveText('9 / 9')
  await expect(next).toBeDisabled()
  await expect(page.getByRole('button', { name: '上一步' })).toBeFocused()

  await page.getByRole('button', { name: '开局' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('move-counter')).toHaveText('0 / 9')
  await expect(page.getByRole('button', { name: '终局' })).toBeFocused()
})

/*
 * 复盘回放也吃同一套桌面棋盘预算。
 *
 * `layout.spec.ts` 的 620px 断言覆盖教学练习与残局详情，唯独没覆盖复盘回放——
 * 它同样走 `PageShell` 的 flush 布局，塌陷机制完全相同，不该在这个预算之外。
 */
for (const width of [1024, 1280, 1440, 1920] as const) {
  test(`@${width}×900：回放棋盘长到 620px 以上`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await openFirstRecord(page)

    const box = await page.getByTestId('board').boundingBox()
    expect(box, '找不到棋盘').not.toBeNull()
    expect(box!.width, `@${width} 回放棋盘只有 ${box!.width}px`).toBeGreaterThanOrEqual(620)
  })
}

test('时间轴：拖到任意一手，棋盘、计数与滑块的读数一起走', async ({ page }) => {
  await openFirstRecord(page)

  const slider = page.getByRole('slider', { name: '回放手数' })
  await expect(slider).toHaveValue('0')

  await slider.fill('5')
  await expect(page.getByTestId('move-counter')).toHaveText('5 / 9')
  // 第二轮改版去掉了时间轴上方那行重复的计数（面板题目已经写着「5 / 9 手」，
  // 读屏还会在滑块上再听一遍）。滑块自己的读数是留下来的那一份，量它。
  await expect(slider).toHaveAttribute('aria-valuetext', '第 5 手，共 9 手')
  // **棋盘也要跟着走**——只改数字不算数
  await expect(page.getByTestId(/^board-mark-/)).toHaveCount(5)

  // 边界：到终局
  await slider.fill('9')
  await expect(page.getByTestId('move-counter')).toHaveText('9 / 9')
  await expect(page.getByTestId(/^board-mark-/)).toHaveCount(9)

  // 两个跳跃按钮
  await page.getByRole('button', { name: '开局' }).click()
  await expect(page.getByTestId('move-counter')).toHaveText('0 / 9')
  await page.getByRole('button', { name: '终局' }).click()
  await expect(page.getByTestId('move-counter')).toHaveText('9 / 9')
})

test('播放速度：切到快速后，按新间隔走完', async ({ page }) => {
  await openFirstRecord(page)

  // 默认标准档
  await expect(page.getByTestId('replay-speed-normal')).toHaveAttribute('aria-pressed', 'true')

  await page.getByTestId('replay-speed-fast').click()
  await expect(page.getByTestId('replay-speed-fast')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('replay-speed-normal')).toHaveAttribute('aria-pressed', 'false')

  await page.getByRole('button', { name: '自动播放' }).click()
  await expect(page.getByRole('button', { name: '暂停' })).toBeVisible()

  // 快速档 400ms × 9 手 = 3.6 秒；标准档 900ms × 9 手 = 8.1 秒。超时给 6 秒：快速档还有 2.4 秒余量；
  // 超时从上面「暂停」断言之后才起算（比点击晚 d 秒），速度没生效时要 d ≥ 8.1 − 6 = 2.1 秒才会误过。
  // （原先给 8 秒，只要 d ≥ 0.1 秒标准档就能过，分不出两档。）
  await expect(page.getByTestId('move-counter')).toHaveText('9 / 9', { timeout: 6_000 })
  // 到尾自动停：按钮弹回「自动播放」
  await expect(page.getByRole('button', { name: '自动播放' })).toBeVisible()
})

test('点分析结论里的关键手：棋盘跳到那一手，卡片高亮', async ({ page }) => {
  test.setTimeout(90_000)
  await openFirstRecord(page, MISSED_BLOCK)

  await page.getByRole('button', { name: '开始分析' }).click()
  await expect(page.getByTestId('analysis-progress')).toContainText('9 / 9', { timeout: 60_000 })

  const first = page.getByTestId(/^verdict-/).first()
  await expect(first).toContainText('第')

  // 从卡片自己写的「第 N 手」里取出 N——**这就是 off-by-one 的判据**：
  // 卡片上是 1-based，游标是「已看到第几手」，第 N 手之后就该是 N。
  const label = (await first.textContent()) ?? ''
  const moveNo = Number(/第\s*(\d+)\s*手/.exec(label)?.[1])
  expect(moveNo, `没能从「${label}」里读出第几手`).toBeGreaterThan(0)

  await first.click()

  await expect(page.getByTestId('move-counter')).toHaveText(`${moveNo} / 9`)
  await expect(first).toHaveAttribute('data-selected', 'true')
  // 棋盘真的落到那一手：编号数 = N
  await expect(page.getByTestId(/^board-mark-/)).toHaveCount(moveNo)
})

test('移动端 390：棋盘优先、控制可达、不出现嵌套滚动', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openFirstRecord(page)

  /*
   * 任务书 §四 的第一条是「**棋盘优先**」——棋盘必须在首屏视口内。
   *
   * 这里**不能用 `toBeVisible()`**：它只判元素渲染出来了（非 `display:none`、
   * 非零尺寸），**不判视口相交**——被推到屏幕外的元素照样 "visible"。
   */
  const boardInViewport = await page.getByTestId('board').evaluate((el) => {
    const rect = el.getBoundingClientRect()
    return (
      rect.top >= 0 &&
      rect.bottom <= window.innerHeight &&
      rect.left >= 0 &&
      rect.right <= window.innerWidth
    )
  })
  expect(boardInViewport, '棋盘不在首屏视口内').toBe(true)

  /*
   * 手数计数与「下一步」**不必都在首屏**——§四 第二条只要求「容易触达」，
   * 滚动得到就算。但「可达」得真的走到那一步：`toBeVisible()` 只证明元素
   * 渲染出来了（非 `display:none`、非零尺寸），**不证明滚得到**。
   * 所以先 `scrollIntoViewIfNeeded()`，再判它确实进了视口。
   * 横向不出界由下面那条 scrollWidth 断言守。
   */
  const reachable = async (locator: Locator) => {
    await locator.scrollIntoViewIfNeeded()
    return locator.evaluate((el) => {
      const rect = el.getBoundingClientRect()
      return rect.top >= 0 && rect.bottom <= window.innerHeight
    })
  }
  expect(await reachable(page.getByTestId('move-counter')), '手数计数滚不到视口里').toBe(true)
  expect(
    await reachable(page.getByRole('button', { name: '下一步' })),
    '「下一步」滚不到视口里',
  ).toBe(true)

  // 横向不溢出（390 是最窄的真实手机）
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow, `回放页在 390 下横向溢出了 ${overflow}px`).toBeLessThanOrEqual(0)

  /*
   * 任务书 §四：「不制造多重滚动陷阱」。
   *
   * 判据是 `main` 内部**没有**出现第二个纵向滚动区——手机上手指落在内层
   * 滚动区、页面不跟手，就是「滚不动」的常见成因，而这类问题 jsdom
   * 完全看不见（没有布局）。整页滚动本身是允许的：390 下应用根是
   * `min-h-dvh`，滚的就是文档。
   */
  const nested = await page.evaluate(() => {
    const found: string[] = []
    for (const el of document.querySelectorAll<HTMLElement>('main, main *')) {
      const style = getComputedStyle(el)
      if (style.overflowY !== 'auto' && style.overflowY !== 'scroll') continue
      if (el.scrollHeight <= el.clientHeight + 1) continue
      found.push(`${el.tagName.toLowerCase()}[${el.className.slice(0, 48)}]`)
    }
    return found
  })
  expect(nested, `main 内部出现了嵌套滚动区：${nested.join(' | ')}`).toHaveLength(0)

  // 分析面板在下方，滚得到、点得到
  const analyze = page.getByRole('button', { name: '开始分析' })
  await analyze.scrollIntoViewIfNeeded()
  await expect(analyze).toBeVisible()
})

test('回放编号在最小与桌面视口下都不小于 10px（F-UI-14）', async ({ page }) => {
  // 先在默认视口下开局、进回放（390 下点九手棋容易被布局变化干扰），
  // 再切视口量——布局一变，用户单位对应的像素就变了。
  // 两档都量：§7.5.2 的下限是「最小支持视口」，桌面端的比例是另一条独立事实。
  await openFirstRecord(page)

  for (const [width, height] of [
    [390, 844],
    [1440, 900],
  ] as const) {
    await page.setViewportSize({ width, height })
    if (width !== 390) {
      // 回到开局再走一步，保证每次都是「只有一枚编号」的状态
      await page.getByRole('button', { name: '开局' }).click()
    }
    await page.getByRole('button', { name: '下一步' }).click()
    await expect(page.getByTestId(/^board-mark-/)).toHaveCount(1)

    /*
     * 判据来自 `DESIGN.md` §7.5.2：**棋盘文字在最小支持视口下不得小于 10px**。
     *
     * 换算：棋盘 viewBox 是 16 个用户单位（1 边距 + 14 格 + 1 边距），
     * 所以 1 用户单位 = 棋盘宽 / 16（与 `bench/ui.probe.mjs` 的 `unitPx` 同一手法）。
     * 读**原始属性**而不是 computed style：SVG 里无单位的长度就是用户单位，
     * 让浏览器替我们解释它只会多一层不确定。
     */
    const size = await page.evaluate(() => {
      const board = document.querySelector('[data-testid="board"]')
      const label = document.querySelector('[data-testid^="board-mark-"] text')
      if (board === null || label === null) return null
      const unitPx = board.getBoundingClientRect().width / 16
      const fontSize = Number.parseFloat(label.getAttribute('font-size') ?? '0')
      return fontSize * unitPx
    })

    expect(size, `${width} 下没量到回放编号的文字`).not.toBeNull()
    expect(
      size!,
      `${width} 下编号字号 ${size!.toFixed(2)}px，低于 §7.5.2 的 10px 下限`,
    ).toBeGreaterThanOrEqual(10)
  }
})

/*
 * 回放的手数直接印在棋子上（`Board.tsx` 的 `variant: 'ink'`），三位数是最宽的：按一、二位数的字号
 * 估宽 0.95 格，比棋子直径 0.88 还宽。所以三位数单独降一档字号，先用 `textLength` 钉在估宽上、
 * 再横向缩到 0.74 格。这里量的是真实渲染出来的那串字有没有伸出棋子：数字的字高约 0.72 em，
 * 取它上下沿那一高度的弦长做界——字的四个角都在圆里。
 * 只有真浏览器量得出真实渲染（jsdom 没有这些 SVG 文字接口），而各家在小字号下自动加的字距不一样
 * （上一轮 Firefox 就因此顶出过当时的 pill），所以它在三个引擎上都要跑（`e2e:browsers:full`）。
 *
 * 这也是 KNOWN_ISSUES M-2 当年人工目视的那件事的自动化：120 手，足够出现 21 个三位数。
 */
test('三位数的回放编号：文字完全落在棋子的圆里', async ({ page, browserName }) => {
  // `core/game.test.ts` 的 `drawOrder()` 同款填充：横、竖、两条斜线上的最长同色连续只有 2，
  // 任意前缀都没有五连——取前 120 手就是合法手顺，最后以认输收尾。
  const black: Array<{ x: number; y: number }> = []
  const white: Array<{ x: number; y: number }> = []
  for (let y = 0; y < 15; y += 1) {
    for (let x = 0; x < 15; x += 1) ((x + 2 * y) % 4 < 2 ? black : white).push({ x, y })
  }
  const moves: Array<{ x: number; y: number }> = []
  for (let i = 0; moves.length < 120; i += 1) {
    moves.push(black[i]!)
    if (moves.length < 120) moves.push(white[i]!)
  }

  await seedGameRecords(page, [
    {
      schemaVersion: 1,
      moves,
      firstPlayer: 1,
      mode: 'pvp',
      humanColor: 1,
      difficulty: 'easy',
      resignedBy: 1,
    },
  ])
  await page.goto('/')
  await page.getByRole('button', { name: '复盘', exact: true }).click()
  await page.getByTestId(/^record-/).first().click()
  await page.getByRole('button', { name: '终局' }).click()
  await expect(page.getByTestId('move-counter')).toHaveText('120 / 120')

  for (const [width, height] of [
    [360, 800],
    [390, 844],
    [1440, 900],
  ] as const) {
    await page.setViewportSize({ width, height })
    await expect(page.getByTestId(/^board-mark-/)).toHaveCount(120)

    const measure = () =>
      page.evaluate(() => {
        const STONE_RADIUS = 0.44
        let wide = 0
        let worst = Number.NEGATIVE_INFINITY
        let worstInk = Number.NEGATIVE_INFINITY
        let smallestPx = Number.POSITIVE_INFINITY
        for (const group of document.querySelectorAll('[data-testid^="board-mark-"]')) {
          const text = group.querySelector('text') as SVGTextElement | null
          if (text === null || (text.textContent ?? '').length !== 3) continue
          wide += 1
          /*
           * 用**字符位置**量这串字的左右两端（第一个字的起点、最后一个字的终点），不用 `getBBox()`：
           * 同一串钉在 0.93 格宽的字，三家的字符位置都报 0.93，而 Firefox 的 `getBBox()` 报 1.11
           *（`getBoundingClientRect()` 同样偏大），拿它量会把画对了的东西判成出圆。
           * 位置是文字自己坐标系里的（横向缩放之前）；三位数画在原点上再缩，所以乘上缩放量。
           */
          const last = text.getNumberOfChars() - 1
          const box = { x: text.getStartPositionOfChar(0).x, width: 0 }
          box.width = text.getEndPositionOfChar(last).x - box.x
          const squeeze = Number(text.getAttribute('data-squeeze') ?? 1)
          const center = Number(text.getAttribute('x'))
          const fontSize = Number(text.getAttribute('font-size'))
          // 屏幕上的字号：用户单位 × 这张 SVG 当前一格的像素数（纵向没有缩放）
          smallestPx = Math.min(smallestPx, fontSize * text.getScreenCTM()!.d)
          // 数字上下沿所在高度的半弦长：字在这条线以内，四个角就都在圆里
          const reach = Math.sqrt(STONE_RADIUS ** 2 - (0.36 * fontSize) ** 2)
          // 文字左右各伸出圆多少（用户单位）。负数 = 还在里面
          worst = Math.max(
            worst,
            (center - box.x) * squeeze - reach,
            (box.x + box.width - center) * squeeze - reach,
          )
          // 另一把尺子：字形实际占的框。字符位置是「钉住的宽度」，只要引擎认 `textLength` 它就恒等于估宽；
          // `getBBox()` 量的是画出来的字。两把都留，前者三家通用，后者只在量得准的引擎上判（见下）。
          const ink = text.getBBox()
          worstInk = Math.max(worstInk, (center - ink.x) * squeeze - reach, (ink.x + ink.width - center) * squeeze - reach)
        }
        return { wide, worst, worstInk, smallestPx }
      })

    /*
     * 压窄是为了放进棋子，不能压到看不清：最小的手机宽度上也不低于 10px。
     * 用轮询：改视口之后棋盘要过几帧才按新尺寸排好，CI 的 WebKit 上紧跟着量到过还没排完的 6.1px
     *（0.9.0 发布提交的那次 `browsers-full`）。一直到不了 10px 才是真的太小。
     */
    await expect
      .poll(async () => (await measure()).smallestPx, { message: `${width} 下三位数编号在屏幕上的字号（px）` })
      .toBeGreaterThanOrEqual(10)
    const overflow = await measure()
    expect(overflow.wide, '没量到三位数的编号').toBe(21)
    expect(
      overflow.worst,
      `${width} 下三位数编号的文字伸出棋子 ${overflow.worst.toFixed(3)} 格`,
    ).toBeLessThanOrEqual(0)
    // Firefox 的 `getBBox()` 对钉了宽的文字多报约 0.18 格（实测 1.11 对 0.93），在它那儿不拿这把尺子判
    if (browserName !== 'firefox') {
      expect(
        overflow.worstInk,
        `${width} 下三位数编号的字形伸出棋子 ${overflow.worstInk.toFixed(3)} 格`,
      ).toBeLessThanOrEqual(0)
    }
  }
})

test('点开一局棋谱之后，焦点落在回放页的正文上', async ({ page }) => {
  /*
   * 复盘页是「一个页面、两种形态」：列表与回放返回的都是 `<PageShell>`
   * （**同类型、同位置**），React 会复用实例——`useFocusOnMount` 的 effect
   * 不重跑，于是点开棋谱之后焦点照样掉回 `<body>`，和没修一样。
   * 两个 `<PageShell>` 各带一个 `key` 才把它们拆成两棵树。
   *
   * 顶层的换页由 `a11y.spec.ts` 的「换页时的焦点」守着，这里是页面**内部**的那一半。
   */
  await openFirstRecord(page)

  await expect
    .poll(() =>
      page.evaluate(() => {
        const main = document.querySelector('main')
        return main !== null && document.activeElement === main
      }),
    )
    .toBe(true)
})

test('棋谱库：按住回车不会连带确认删除，刷新后棋谱仍在', async ({ page }) => {
  await page.goto('/')
  await playNineMoveWin(page)
  await expect(page.getByRole('dialog')).toContainText('已存入')
  await gotoReview(page)
  await page.getByRole('button', { name: /^删除棋谱：/ }).focus()

  // 不松手的第二个 keydown 带 repeat，目标已从「删除」换成「确认删除」。
  await page.keyboard.down('Enter')
  const confirm = page.getByRole('button', { name: /^确认删除棋谱：/ })
  await expect(confirm).toBeFocused()
  await page.keyboard.down('Enter')
  await page.keyboard.up('Enter')
  await expect(confirm).toBeFocused()

  await page.reload()
  await expect(page.getByTestId(/^record-/)).toHaveCount(1)
})

test('棋谱库：下完的一局带时间；删除要二次确认，删掉之后刷新也不回来', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('radio', { name: '本地双人' }).click()
  for (const [x, y] of [[3, 7], [3, 9], [4, 7], [4, 9], [5, 7], [5, 9], [6, 7], [6, 9], [7, 7]] as const) {
    await page.getByTestId(`intersection-${x}-${y}`).click()
  }
  await expect(page.getByRole('dialog')).toContainText('黑方获胜')
  await expect(page.getByRole('dialog')).toContainText('已存入')
  await page.getByRole('button', { name: '看看棋盘' }).click()

  await page.getByRole('button', { name: '复盘', exact: true }).click()
  const item = page.getByTestId(/^record-/).first()
  await expect(item).toContainText(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}/)
  const seq = (await item.getAttribute('data-testid'))!.slice('record-'.length)

  // 可访问名是这一行看得到的「结果，时间」，不是内部编号 seq
  await page.getByRole('button', { name: /^删除棋谱：黑方胜，\d{4}-\d{2}-\d{2} \d{2}:\d{2}（第 \d+ 条）$/ }).click()
  await page.getByRole('button', { name: /^确认删除棋谱：黑方胜，\d{4}-\d{2}-\d{2} \d{2}:\d{2}（第 \d+ 条）$/ }).click()
  await expect(page.getByText('已删除这局棋谱。')).toBeVisible()
  await expect(page.getByTestId(`record-${seq}`)).toHaveCount(0)
  await expect(page.getByRole('button', { name: '开始一局对战' })).toBeFocused()

  await page.reload()
  await expect(page.getByText('还没有保存的对局')).toBeVisible()
})

/**
 * 「删除后不能撤销」的警告原先渲染在整张列表上方：30 条记录里删第 20 条时，
 * 它离正在确认的那一行约 1000px、在视口之外（焦点与 `aria-describedby` 是对的，读屏听得到，
 * 明眼用户却看不到）。现在它长在那一行里。
 */
for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }] as const) {
  test(`棋谱库 @${viewport.width}×${viewport.height}：30 条记录里删第 20 条，「不能撤销」警告就在这一行旁边、在视口内`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await seedGameRecords(
      page,
      Array.from({ length: 30 }, () => ({
        schemaVersion: 1,
        moves: NINE_MOVE_WIN.map(([x, y]) => ({ x, y })),
        firstPlayer: 1,
        mode: 'pvp',
        humanColor: 1,
        difficulty: 'easy',
        resignedBy: null,
      })),
    )
    await page.goto('/review')
    await expect(page.getByTestId(/^record-/)).toHaveCount(30)

    await page.getByRole('button', { name: /^删除棋谱：.*（第 20 条）$/ }).click()

    const confirmButton = page.getByRole('button', { name: /^确认删除棋谱：.*（第 20 条）$/ })
    await expect(confirmButton).toBeFocused()
    const warning = page.getByText('删除后不能撤销')
    await expect(warning).toHaveCount(1)
    await expect(warning).toBeInViewport()
    // 在这一行里：与「确认删除」同属一个 <li>
    await expect(page.locator('li', { has: confirmButton }).getByText('删除后不能撤销')).toBeVisible()
    // 视觉上紧贴这一行：垂直距离不超过一行高度的量级（原先在 1000px 之外）
    const buttonBox = await confirmButton.boundingBox()
    const warningBox = await warning.boundingBox()
    expect(Math.abs(warningBox!.y - buttonBox!.y)).toBeLessThan(120)
    // 读屏描述仍然挂在按钮上
    await expect(confirmButton).toHaveAccessibleDescription(/不能撤销/)
  })
}

/*
 * 2026-12-01 审查（真浏览器实测）：删最后一行时，焦点送到「确认删除」，但页面不滚——
 * 警告另起一行落在视口下沿之外，390×844 下只露出上沿几像素。`toBeInViewport()` 默认只要
 * 露一点就算，所以这里要整句都在视口内。
 */
test('棋谱库 @390×844：删最后一行，「不能撤销」警告整句滚进视口', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await seedGameRecords(
    page,
    Array.from({ length: 5 }, () => ({
      schemaVersion: 1,
      moves: NINE_MOVE_WIN.map(([x, y]) => ({ x, y })),
      firstPlayer: 1,
      mode: 'pvp',
      humanColor: 1,
      difficulty: 'easy',
      resignedBy: null,
    })),
  )
  await page.goto('/review')
  await expect(page.getByTestId(/^record-/)).toHaveCount(5)

  const last = page.getByRole('button', { name: /^删除棋谱：.*（第 5 条）$/ })
  await last.scrollIntoViewIfNeeded()
  await last.click()

  await expect(page.getByRole('button', { name: /^确认删除棋谱：.*（第 5 条）$/ })).toBeFocused()
  await expect(page.getByText('删除后不能撤销')).toBeInViewport({ ratio: 1 })
})
