import { LESSONS } from '../src/learn/lessons'
import { expect, test } from '@playwright/test'
import { BLACK } from '../src/core/types'
import { seedGameRecords } from './helpers/seed'

/**
 * 触屏相关的验收。
 *
 * 这一组跑在真正开启触摸的移动上下文里（见 playwright.config.ts 的 mobile 项目）——
 * jsdom 不做命中测试，桌面项目也没有触摸事件，只有这里能验。
 */

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (window.sessionStorage.getItem('e2e-fresh') === null) {
      window.localStorage.clear()
      window.sessionStorage.setItem('e2e-fresh', '1')
    }
  })
})

test('页面不出现横向滚动', async ({ page }) => {
  await page.goto('/')
  // 界面可能晚于 `load` 才挂上去：空文档当然不溢出，不等棋盘出来这条就是空转
  await expect(page.getByTestId('board')).toBeVisible()

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )

  expect(overflow).toBe(0)
})

test('棋盘是正方形，并且完整落在视口宽度内', async ({ page }) => {
  await page.goto('/')

  const board = await page.getByTestId('board').boundingBox()
  expect(board).not.toBeNull()
  if (board === null) return

  expect(Math.abs(board.width - board.height)).toBeLessThan(1)
  expect(board.width).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0)
})

test('手指在棋盘上拖动不会滚页面', async ({ page }) => {
  await page.goto('/')
  // 界面可能晚于 `load` 才挂上去：那时文档只有一屏高，下面这条前提会在空文档上红
  await expect(page.getByTestId('board')).toBeVisible()

  // 页面本身必须是可以滚的，否则这条用例证明不了任何事。
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeGreaterThan(
    page.viewportSize()?.height ?? 0,
  )

  const box = await page.getByTestId('intersection-7-7').boundingBox()
  expect(box).not.toBeNull()
  if (box === null) return

  const startX = box.x + box.width / 2
  const startY = box.y + box.height / 2

  // 只有派发真实的触摸序列才验得了这件事：mouse 拖动不会触发页面滚动，
  // 而 touch-action 正是浏览器决定「这一串触摸要不要变成滚动」的开关。
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: startX, y: startY }],
  })
  for (let dy = 10; dy <= 120; dy += 10) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: startX, y: startY - dy }],
    })
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await cdp.detach()

  // 行为放在机制断言前面：先证明「真的没滚」，再确认是靠 touch-action 做到的。
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
  await expect(page.getByTestId('board')).toHaveCSS('touch-action', 'none')
})

test('触摸点按交叉点可以落子', async ({ page }) => {
  await page.goto('/')

  const target = await page.getByTestId('intersection-7-7').boundingBox()
  expect(target).not.toBeNull()
  if (target === null) return

  await page.touchscreen.tap(target.x + target.width / 2, target.y + target.height / 2)

  await expect(page.getByTestId('stone-7-7')).toBeVisible()
  await expect(page.getByTestId('stone-7-7')).toHaveAttribute('data-player', '1')
  // AI 应手后轮次交还玩家
  await expect(page.getByTestId('status-pill')).toHaveText('轮到你落子')
  await expect(page.getByTestId(/^stone-/)).toHaveCount(2)
})

/*
 * 落子前确认（设置里的开关，默认关）是给这块屏幕准备的：390 宽的棋盘一格只有二十来像素。
 * 开了以后手指点一下只放预览子，再点同一处才落；点偏了就是预览放错了地方，再点对的那一格就行。
 */
test('落子前确认：点一下只放预览，点偏了能挪，再点同一处才落子', async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem('gomoku-lab:settings', JSON.stringify({ state: { confirmMove: true } }))
  })
  await page.goto('/')

  await page.getByTestId('intersection-7-7').tap()
  await expect(page.getByTestId('pending-stone')).toBeVisible()
  await expect(page.getByTestId(/^stone-/)).toHaveCount(0)

  // 「点偏了」：其实想下隔壁那一格
  await page.getByTestId('intersection-8-7').tap()
  await expect(page.getByTestId(/^stone-/)).toHaveCount(0)

  await page.getByTestId('intersection-8-7').tap()
  await expect(page.getByTestId('stone-8-7')).toHaveAttribute('data-player', '1')
  // 第一下点的那一格没有落下玩家的子（AI 的应手可能正好下在那里，所以只排除黑子）
  await expect(page.locator('[data-testid="stone-7-7"][data-player="1"]')).toHaveCount(0)
})

test('触摸点按的落子位置与交叉点一致', async ({ page }) => {
  await page.goto('/')

  for (const [x, y] of [
    [0, 0],
    [14, 14],
    [7, 7],
  ] as const) {
    // 必须等 AI 应完手、轮次交还玩家再点下一处，否则这一下会被 interactive
    // 静默吞掉，用例变成「赌 AI 已经走完了」。
    await expect(page.getByTestId('status-pill')).toHaveText('轮到你落子')

    const box = await page.getByTestId(`intersection-${x}-${y}`).boundingBox()
    expect(box).not.toBeNull()
    if (box === null) continue

    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)

    await expect(page.getByTestId(`stone-${x}-${y}`)).toBeVisible()
  }
})

test('学习页在窄屏上不横向溢出，棋盘是正方形', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '教学', exact: true }).click()
  await expect(page.getByRole('heading', { name: '互动教学' })).toBeVisible()

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow).toBe(0)

  // 进入练习页，棋盘是新的一处实例，正方形约束得重新验一遍
  await page.getByTestId('lesson-rules').click()
  // 最后一步的按钮写的是「进入练习 →」（Phase 04 改的），不是「下一步」
  for (let i = 0; i < 2; i++) {
    await page.getByRole('button', { name: '下一步' }).click()
  }
  await page.getByRole('button', { name: '进入练习 →' }).click()

  const box = await page.getByTestId('board').boundingBox()
  expect(box).not.toBeNull()
  if (box === null) return

  expect(Math.abs(box.width - box.height)).toBeLessThanOrEqual(1)
  expect(box.width).toBeLessThanOrEqual(page.viewportSize()!.width)
})

/**
 * 走到「规则」那节课的练习盘。
 *
 * 练习页的棋盘是**另一个实例**，`touch-action` 与命中区都得在它自己身上验一遍。
 */
async function gotoPracticeBoard(page: import('@playwright/test').Page): Promise<void> {
  await page.goto('/')
  await page.getByRole('button', { name: '教学', exact: true }).click()
  await page.getByTestId('lesson-rules').click()
  // 最后一步的按钮写的是「进入练习 →」（Phase 04 改的），不是「下一步」
  for (let i = 0; i < 2; i++) {
    await page.getByRole('button', { name: '下一步' }).click()
  }
  await page.getByRole('button', { name: '进入练习 →' }).click()
}

test('学习页的棋盘：手指拖动不滚页面，也不误落子', async ({ page }) => {
  await gotoPracticeBoard(page)

  // 练习页的棋盘是另一个实例，`touch-action` 得在它自己身上验一遍。
  await expect(page.getByTestId('board')).toHaveCSS('touch-action', 'none')

  const target = await page.getByTestId('intersection-4-7').boundingBox()
  expect(target).not.toBeNull()
  if (target === null) return

  const startX = target.x + target.width / 2
  const startY = target.y + target.height / 2

  // 练习盘自带局面，所以数「拖完之后有没有多出来」而不是数绝对颗数。
  const stones = page.getByTestId(/^stone-/)
  const stonesBefore = await stones.count()

  // 光断言 computed style 证明不了「不滚页面」——那条规则实际生效才算数。
  // 只有派发真实的触摸序列验得了：mouse 拖动根本不触发页面滚动。
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: startX, y: startY }],
  })
  for (let dy = 10; dy <= 120; dy += 10) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: startX, y: startY - dy }],
    })
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await cdp.detach()

  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)

  // 拖动不该被当成落子：手指划过去就落一颗，是误触而不是交互。
  await expect(stones).toHaveCount(stonesBefore)
})

/**
 * 点按那条**单独一个测试**，不与上面的拖动合在一起。
 *
 * 为什么不能合：合起来就是「同一个测试里先用 CDP 注入拖动、再用 `touchscreen.tap` 点按」，
 * 而这两种输入通道混在同一段手势序列里，在 CI runner 的 Chrome 上**第二次不产生 click**
 * ——`touchscreen.tap` 静默不生效，`feedback` 于是根本不存在（本机 macOS 上则通过）。
 * 真实手指不会这样：它两次都走同一条系统通道。所以这是脚手架的产物，不是产品缺陷。
 * （排查过程见 docs/TEST_REPORT.md「〇之十一」：诊断打印过该处元素，
 *  确认落点就是 `rect#intersection-4-7`、那一格也是空的。）
 */
test('学习页的棋盘：点按命中正确，判定结果对得上', async ({ page }) => {
  await gotoPracticeBoard(page)

  const target = await page.getByTestId('intersection-4-7').boundingBox()
  expect(target).not.toBeNull()
  if (target === null) return

  const x = target.x + target.width / 2
  const y = target.y + target.height / 2

  // 点之前先把**前提**写死并验掉。`Board.tsx` 的 handleClick 对已占的格子直接 return
  // （`if (board[idx(x, y)] !== 0) return`），那样点上去不会产生任何反馈，
  // 失败信息只会是「feedback 不存在」——看不出是前提不成立还是点按失灵。
  expect(
    await page.getByTestId('stone-4-7').count(),
    '4-7 已经有子了：handleClick 会对它直接 return，点不出反馈。多半是没走到预期的那一步',
  ).toBe(0)
  expect(await page.getByTestId('feedback').count(), '还没点就已经有判定结果了？').toBe(0)

  await page.touchscreen.tap(x, y)

  // 点到哪就落在哪：落点必须是这一手本身，判定结果也得对上
  await expect(page.getByTestId('feedback')).toHaveAttribute('data-ok', 'true')
})

/**
 * Phase 04：触屏点顶部那颗「继续学习」。
 *
 * 它是列表页**唯一的主操作**（一屏最多一个 `primary`），也是窄屏下最好按的那颗——
 * 列表一长，第一屏看到的往往就是它。命中区大小由 `Button` 的档位保证，
 * 这里验的是**真的点得中、点完真的进了那一节**。
 */
test('触屏点「继续学习」能直接进推荐的课', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '教学', exact: true }).click()

  await page.getByRole('button', { name: /^继续学习：/ }).click()

  await expect(page.getByRole('heading', { name: LESSONS[0]!.steps[0]!.title })).toBeVisible()
})

/**
 * Phase 05：残局在窄屏上的两条。
 *
 * 与上面教学页那两条同一条纪律——**移动端的布局与命中只有真浏览器说得清**
 * （`AGENTS.md` 第 2 条），而这两页共用同一套练习组件与外壳，
 * 教学页验过不等于残局页也对（它们的外层工具栏与侧栏内容都不同）。
 */
test('残局页在窄屏上不横向溢出，棋盘是正方形', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '残局', exact: true }).click()
  await expect(page.getByRole('heading', { name: '残局挑战' })).toBeVisible()

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow).toBe(0)

  // 列表页本身也要能滚到底、每张卡都在视口内
  await page.getByTestId('puzzle-win-h').click()
  await expect(page.getByTestId('board')).toBeVisible()

  const box = await page.getByTestId('board').boundingBox()
  expect(box).not.toBeNull()
  // 正方形（四舍五入到整数像素，允许 1px 的取整误差）
  expect(Math.abs(box!.width - box!.height)).toBeLessThanOrEqual(1)
  // 完整落在视口宽度内，而且没被挤到最小尺寸以下
  expect(box!.x).toBeGreaterThanOrEqual(0)
  expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width)
  expect(box!.width).toBeGreaterThanOrEqual(320)
})

/**
 * 与上面「学习页的点按」同样**单独一个测试**，不与拖动合在一起
 * （理由见那一条的注释：两条输入通道混在同一段手势序列里，
 *  CI 的 Chrome 上第二次不产生 click）。
 */
test('残局的棋盘：触摸点按命中正确，判定结果对得上', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '残局', exact: true }).click()
  await page.getByTestId('puzzle-win-h').click()
  await expect(page.getByTestId('board')).toBeVisible()

  // 坐标从**棋盘上的标记**反解，不写死答案——与 `e2e/puzzles.spec.ts` 同一条纪律
  const hint = page.getByRole('button', { name: /要提示|再具体一点/ })
  await hint.click()
  await hint.click()
  await hint.click()

  const mark = page.locator('[data-testid^="board-mark-"]').first()
  await mark.waitFor()
  const testId = (await mark.getAttribute('data-testid')) ?? ''
  const match = /board-mark-(\d+)-(\d+)/.exec(testId)
  expect(match, `棋盘上应该出现解法标记，实际拿到的是「${testId}」`).not.toBeNull()
  const [, x, y] = match!

  const target = await page.getByTestId(`intersection-${x}-${y}`).boundingBox()
  expect(target).not.toBeNull()
  if (target === null) return

  await page.touchscreen.tap(target.x + target.width / 2, target.y + target.height / 2)

  // 点到哪就落在哪：子就在那一格上，判定为对，连成的五颗圈出来
  await expect(page.getByTestId('feedback')).toHaveAttribute('data-ok', 'true')
  await expect(page.getByTestId(`stone-${x}-${y}`)).toBeVisible()
  await expect(page.getByTestId('win-line')).toBeVisible()
})

test('局面研究：窄屏触摸放子/擦除，且不横向溢出', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '复盘', exact: true }).click()
  await page.getByRole('button', { name: '局面研究' }).click()
  await expect(page.getByRole('heading', { name: '局面研究' })).toBeVisible()

  await page.getByTestId('intersection-7-7').tap()
  await expect(page.getByTestId('stone-7-7')).toHaveAttribute('data-player', '1')

  await page.getByRole('button', { name: '工具：白棋' }).tap()
  await page.getByTestId('intersection-8-8').tap()
  await expect(page.getByTestId('stone-8-8')).toHaveAttribute('data-player', '2')

  await page.getByRole('button', { name: '工具：擦除' }).tap()
  await page.getByTestId('intersection-8-8').tap()
  await expect(page.getByTestId('stone-8-8')).toHaveCount(0)

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow).toBe(0)
})


test('棋谱库：窄屏确认删除时，胜负和难度手数不被导出按钮盖住', async ({ page }) => {
  await seedGameRecords(page, [{
    schemaVersion: 1,
    moves: [{ x: 7, y: 7 }, { x: 8, y: 7 }],
    firstPlayer: BLACK, mode: 'pve', humanColor: BLACK, difficulty: 'easy', resignedBy: BLACK,
  }])
  await page.goto('/review')
  await page.getByRole('button', { name: /^删除棋谱：/ }).tap()
  await expect(page.getByRole('button', { name: /^确认删除棋谱：/ })).toBeVisible()
  const row = page.getByTestId(/^record-/)
  const exportButton = page.getByRole('button', { name: /^导出棋谱：/ })
  for (const width of [320, 375, 390]) {
    await page.setViewportSize({ width, height: 844 })
    const card = (await row.boundingBox())!
    const action = (await exportButton.boundingBox())!
    for (const label of ['白方胜（对手认输）', '人机 · 初级 · 2 手']) {
      const info = (await row.getByText(label, { exact: true }).boundingBox())!
      const right = info.x + info.width
      expect(right, `${width}px：${label} 超出棋谱按钮`).toBeLessThanOrEqual(card.x + card.width + 0.5)
      expect(right <= action.x || info.y + info.height <= action.y, `${width}px：${label} 与导出重叠`).toBe(true)
    }
  }
})

test('棋谱分支：移动端确认框不溢出，能进入探索对战', async ({ page }) => {
  await seedGameRecords(page, [
    {
      schemaVersion: 1,
      moves: [
        { x: 3, y: 7 },
        { x: 3, y: 9 },
        { x: 4, y: 7 },
      ],
      firstPlayer: BLACK,
      mode: 'pvp',
      humanColor: BLACK,
      difficulty: 'easy',
      resignedBy: 2, // 三手后白方认输，才是合法的终局棋谱。
    },
  ])
  await page.goto('/')
  await page.getByRole('button', { name: '复盘', exact: true }).click()
  await page.getByTestId(/^record-/).first().click()

  const slider = page.getByLabel('回放手数')
  await slider.focus()
  await slider.press('Home')
  await slider.press('ArrowRight')
  await page.getByRole('button', { name: '从这里继续对弈' }).tap()
  await expect(page.getByTestId('branch-dialog')).toBeVisible()

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow).toBe(0)

  await page.getByRole('button', { name: '开始探索' }).tap()
  await expect(page.getByTestId('branch-banner')).toContainText('从第 1 手继续')
  await expect(page.getByTestId('board')).toBeVisible()
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBe(0)
})


test('分享：移动端生成链接并打开只读预览，无横向溢出', async ({ page }) => {
  test.setTimeout(60_000)
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await seedGameRecords(page, [
    {
      schemaVersion: 1,
      moves: [
        { x: 3, y: 7 }, { x: 3, y: 9 },
        { x: 4, y: 7 }, { x: 4, y: 9 },
        { x: 5, y: 7 }, { x: 5, y: 9 },
        { x: 6, y: 7 }, { x: 6, y: 9 },
        { x: 7, y: 7 },
      ],
      firstPlayer: BLACK,
      mode: 'pvp',
      humanColor: BLACK,
      difficulty: 'easy',
      resignedBy: null,
    },
  ])
  await page.goto('/')
  await page.getByRole('button', { name: '复盘', exact: true }).click()
  await page.getByTestId(/^record-/).first().click()
  await page.getByRole('button', { name: '分享棋谱' }).tap()
  await page.getByRole('button', { name: '分享整盘' }).tap()
  const link = await page.getByTestId('share-link').inputValue()
  await page.getByRole('button', { name: '复制链接' }).tap()
  await expect(page.getByRole('button', { name: '已复制' })).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link)
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBe(0)
  await page.getByRole('button', { name: '关闭' }).tap()

  await page.goto(link)
  await expect(page.getByTestId('share-kind')).toContainText('单盘棋谱')
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBe(0)
})

/*
 * 弹窗比视口高时，底部按钮必须够得着。
 *
 * 遮罩原先是 `fixed inset-0 grid`、对话框没有最大高度：横屏手机（915×412）上
 * 分支确认框（三个下拉 + 两行事实 + 按钮）比可视高度还高，居中后上下都被裁掉，
 * 遮罩本身不滚、页面又被遮罩挡住——「开始探索」滚不进来，也点不到。
 */
test('横屏手机上弹窗比视口高：底部按钮能滚进可视区并点中', async ({ page }) => {
  await page.setViewportSize({ width: 915, height: 412 })
  await seedGameRecords(page, [
    {
      schemaVersion: 1,
      moves: [
        { x: 3, y: 7 },
        { x: 3, y: 9 },
        { x: 4, y: 7 },
      ],
      firstPlayer: BLACK,
      // 人机局：分支框会多出「玩家执子」「AI 难度」两个下拉，高度才超过 412
      mode: 'pve',
      humanColor: BLACK,
      difficulty: 'easy',
      resignedBy: 2, // 三手后白方认输，才是合法的终局棋谱。
    },
  ])
  await page.goto('/')
  await page.getByRole('button', { name: '复盘', exact: true }).click()
  await page.getByTestId(/^record-/).first().click()

  const slider = page.getByLabel('回放手数')
  await slider.focus()
  await slider.press('Home')
  await slider.press('ArrowRight')
  await page.getByRole('button', { name: '从这里继续对弈' }).tap()
  await expect(page.getByTestId('branch-dialog')).toBeVisible()

  // 前提：这个弹窗在这一档确实比视口高，否则这条用例什么也没测
  const dialogHeight = (await page.getByRole('dialog').evaluate((el) => el.scrollHeight)) as number
  expect(dialogHeight, `弹窗只有 ${dialogHeight}px 高，不足以复现`).toBeGreaterThan(412)

  const confirm = page.getByRole('button', { name: '开始探索' })
  await confirm.scrollIntoViewIfNeeded()
  await expect(confirm).toBeInViewport({ ratio: 1 })
  await confirm.tap()
  await expect(page.getByTestId('branch-banner')).toContainText('从第 1 手继续')
})

/*
 * ── 触控目标 44px（UI 第四轮） ────────────────────────────────
 *
 * 两种做法，量法也不同：
 * - 顶栏与操作栏的按钮外观仍是 36px，上下各用一条透明的 `::after` 多接 4px。
 *   `boundingBox()` 量的是元素盒，看不到伪元素——所以去问浏览器「这个点归谁」。
 * - 设置里的分段选项与面板标题是真的加高了，直接量元素盒。
 */
test.describe('触控目标', () => {
  /** 目标上沿之上、下沿之下 `distance` 像素处的两个点，各自是不是还归这个目标 */
  async function ownsBeyond(target: import('@playwright/test').Locator, distance: number) {
    return target.evaluate((el, by) => {
      const r = el.getBoundingClientRect()
      const x = r.left + r.width / 2
      const owns = (y: number) => {
        const hit = document.elementFromPoint(x, y)
        return hit !== null && (hit === el || el.contains(hit))
      }
      return { height: r.height, above: owns(r.top - by), below: owns(r.bottom + by) }
    }, distance)
  }

  test('顶栏导航、主题键与操作栏：外观不变，点击区上下各多接 4px，凑够 44px', async ({ page }) => {
    await page.goto('/')
    const targets = [
      page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: '教学', exact: true }),
      page.getByRole('banner').getByRole('button', { name: /^主题/ }),
      page.getByRole('button', { name: '求提示' }),
      page.getByRole('button', { name: '重新开始' }),
      page.getByRole('button', { name: '跳到对局设置' }),
    ]

    for (const target of targets) {
      const name = (await target.getAttribute('aria-label')) ?? (await target.innerText())
      const near = await ownsBeyond(target, 3)
      expect(near.above && near.below, `${name}：上下 3px 之外已经不归它`).toBe(true)
      expect(near.height + 8, `${name}：点击区不足 44px`).toBeGreaterThanOrEqual(44)
      // 只多接 4px：再往外就不是它的了，不侵占别人的地方
      const far = await ownsBeyond(target, 6)
      expect(far.above || far.below, `${name}：点击区伸得比 4px 远`).toBe(false)
    }
  })

  test('设置里的分段选项与面板标题：真的有 44px 高', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: '跳到对局设置' }).tap()
    const targets = [
      page.getByRole('radio', { name: '本地双人' }),
      page.getByRole('radio', { name: '专家' }),
      page.getByRole('button', { name: '对局设置', exact: true }),
      page.getByRole('button', { name: '显示与声音' }),
    ]

    for (const target of targets) {
      const box = await target.boundingBox()
      expect(box?.height ?? 0, await target.innerText()).toBeGreaterThanOrEqual(44)
    }
  })

  test('分段选项加高之后滑块仍然压在选中项上', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: '跳到对局设置' }).tap()
    const level = page.getByRole('radiogroup', { name: 'AI 难度' })
    await level.getByRole('radio', { name: '专家' }).tap()

    await expect
      .poll(() =>
        level.evaluate((group) => {
          const thumb = group.querySelector('.slide-thumb')!.getBoundingClientRect()
          const selected = group.querySelector('[aria-checked="true"]')!.getBoundingClientRect()
          return Math.max(
            Math.abs(thumb.top - selected.top),
            Math.abs(thumb.left - selected.left),
            Math.abs(thumb.width - selected.width),
            Math.abs(thumb.height - selected.height),
          )
        }),
      )
      .toBeLessThanOrEqual(1)
  })
})

/**
 * ── 二级页面的触控目标（UI 第五轮 B） ─────────────────────────
 *
 * 局面编辑器与数据管理原先用 24px 的 `sm` 按钮、三种高度的表单控件，第四轮的 44px 点击区没覆盖到它们。
 * 量法照「触控目标」那组：`md` 按钮外观 36px，上下各用透明的 `::after` 多接 4px，
 * 所以问浏览器「上沿之上、下沿之下 3px 处这个点归谁」，仍归它自己才算接上了。
 *
 * 面板里的按钮上下相邻时中间隔 `gap-2`（8px），两边各扩 4px 刚好相接、不重叠，
 * 所以 3px 处的点不会落进邻居的扩展区，可以用同一把严格的尺子，不必放宽成「归自己或归不可点击的元素」。
 * 若以后相邻间距缩到 8px 以下，这里会红，那时该改的是间距而不是这把尺子。
 */
test.describe('二级页面的触控目标', () => {
  /** 滚到视口中央再量：`elementFromPoint` 对视口外的点返回 null，会把「在屏幕外」误判成「不归它」 */
  async function reach(target: import('@playwright/test').Locator) {
    return target.evaluate((el) => {
      el.scrollIntoView({ block: 'center' })
      const r = el.getBoundingClientRect()
      const x = r.left + r.width / 2
      const owns = (y: number) => {
        const hit = document.elementFromPoint(x, y)
        return hit !== null && (hit === el || el.contains(hit))
      }
      return {
        name: el.getAttribute('aria-label') ?? el.textContent?.trim() ?? '',
        height: r.height,
        above: owns(r.top - 3),
        below: owns(r.bottom + 3),
      }
    })
  }

  async function expectTouchTarget(target: import('@playwright/test').Locator) {
    const measured = await reach(target)
    expect(measured.height, `${measured.name}：按钮高度不足 36px`).toBeGreaterThanOrEqual(36)
    expect(measured.above && measured.below, `${measured.name}：上下 3px 之外已经不归它`).toBe(true)
    expect(measured.height + 8, `${measured.name}：点击区不足 44px`).toBeGreaterThanOrEqual(44)
  }

  test('局面编辑器侧栏：每颗按钮高度 ≥ 36 且点击区 ≥ 44', async ({ page }) => {
    await page.goto('/review/editor')
    await expect(page.getByRole('heading', { level: 1, name: '局面研究' })).toBeVisible()

    const buttons = page.locator('aside button:visible')
    // 工具 6 左右 + 下一手 2 + 撤销/重做/清空 + 分析 + 保存/导出/导入/分享 + 打开 + 载入：
    // 数量下限防止选择器哪天悄悄选不到东西、循环空转还显示绿
    const count = await buttons.count()
    expect(count).toBeGreaterThanOrEqual(15)
    for (let i = 0; i < count; i += 1) {
      await expectTouchTarget(buttons.nth(i))
    }
  })

  test('局面编辑器侧栏：下拉与输入框一样高，且 ≥ 44（触屏）', async ({ page }) => {
    await page.goto('/review/editor')
    await expect(page.getByRole('heading', { level: 1, name: '局面研究' })).toBeVisible()

    const fields = page.locator(
      'aside select:visible, aside input:not([type=hidden]):not([type=file]):not(.hidden):visible',
    )
    // 分析档位、局面名称、已保存局面、棋谱、载入手数
    expect(await fields.count()).toBeGreaterThanOrEqual(5)
    const heights = await fields.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height))
    const min = Math.min(...heights)
    const max = Math.max(...heights)
    expect(max - min, `控件高度不一致：${heights.join(', ')}`).toBeLessThanOrEqual(1)
    expect(min, `控件高度不足 44px：${heights.join(', ')}`).toBeGreaterThanOrEqual(44)
  })

  test('数据管理：三颗按钮的点击区 ≥ 44', async ({ page }) => {
    await page.goto('/review')
    for (const name of ['导出全部棋谱', '完整备份', '导入文件']) {
      await expectTouchTarget(page.getByRole('button', { name, exact: true }))
    }
  })
})

/*
 * 按住瞄准。只有真实的触摸序列验得了：长按之后浏览器补不补 `click`、指针捕获到哪个元素、
 * 手指出了棋盘还收不收得到事件，jsdom 里都是假设。
 */
async function touchScreen(page: import('@playwright/test').Page) {
  const cdp = await page.context().newCDPSession(page)
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: { x: number; y: number }) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at === undefined ? [] : [at] })
  return {
    start: (at: { x: number; y: number }) => send('touchStart', at),
    move: (at: { x: number; y: number }) => send('touchMove', at),
    end: () => send('touchEnd'),
  }
}

async function centerOf(page: import('@playwright/test').Page, x: number, y: number) {
  const box = await page.getByTestId(`intersection-${x}-${y}`).boundingBox()
  if (box === null) throw new Error(`交叉点 ${x},${y} 不在页面上`)
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

const BLACK_STONES = '[data-testid^="stone-"][data-player="1"]'

test('按住出十字线与放大镜，挪两格松手，只在新的那一点落一子', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('board')).toBeVisible()
  const finger = await touchScreen(page)

  await finger.start(await centerOf(page, 7, 7))
  await expect(page.getByTestId('aim-cross')).toBeVisible()
  await expect(page.getByTestId('aim-loupe')).toBeVisible()
  await finger.move(await centerOf(page, 8, 7))
  await finger.move(await centerOf(page, 9, 7))
  await finger.end()

  await expect(page.getByTestId('stone-9-7')).toHaveAttribute('data-player', '1')
  await expect(page.getByTestId('aim-loupe')).toHaveCount(0)
  await expect(page.getByTestId('status-pill')).toHaveText('轮到你落子')
  await expect(page.locator(BLACK_STONES)).toHaveCount(1)
  await expect(page.getByTestId('hover-stone')).toHaveCount(0)
})

test('规则浮层开着时按久一点棋盘：只收起浮层，不落子、不瞄准', async ({ page }) => {
  await page.goto('/')
  const help = page.getByRole('button', { name: '规则与快捷键' })
  await help.tap()
  await expect(help).toHaveAttribute('aria-expanded', 'true')
  const finger = await touchScreen(page)

  await finger.start(await centerOf(page, 7, 9))
  await page.waitForTimeout(400)
  await expect(page.getByTestId('aim-loupe')).toHaveCount(0)
  await finger.end()

  await expect(help).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByTestId(/^stone-/)).toHaveCount(0)
  // 浮层收掉之后，按住照常瞄准
  await finger.start(await centerOf(page, 7, 9))
  await expect(page.getByTestId('aim-loupe')).toBeVisible()
  await finger.end()
  await expect(page.getByTestId('stone-7-9')).toBeVisible()
})

test('按住拖出棋盘再松手，什么也不落', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('board')).toBeVisible()
  const board = await page.getByTestId('board').boundingBox()
  if (board === null) throw new Error('没有棋盘')
  const finger = await touchScreen(page)

  await finger.start(await centerOf(page, 7, 7))
  await expect(page.getByTestId('aim-loupe')).toBeVisible()
  await finger.move({ x: board.x + board.width / 2, y: board.y + board.height + 40 })
  await expect(page.getByTestId('aim-loupe')).toHaveCount(0)
  await expect(page.getByTestId('aim-cross')).toHaveCount(0)
  await finger.end()

  await expect(page.getByTestId(/^stone-/)).toHaveCount(0)
  // 取消之后轻点照旧：马上落，不出放大镜
  await page.getByTestId('intersection-7-7').tap()
  await expect(page.getByTestId('stone-7-7')).toHaveAttribute('data-player', '1')
  await expect(page.getByTestId('aim-loupe')).toHaveCount(0)
})

test('放大镜整个在视口里，不盖住触点', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('board')).toBeVisible()
  const finger = await touchScreen(page)

  // 最上一行、左上角、右下角；竖屏量一遍，再转成横屏（棋盘贴着上沿，走「顶上放不下」那一路）
  for (const viewport of [page.viewportSize()!, { width: 844, height: 390 }]) {
    await page.setViewportSize(viewport)
    for (const [x, y] of [
      [7, 0],
      [0, 0],
      [14, 14],
    ] as const) {
      const touch = await centerOf(page, x, y)
      await finger.start(touch)
      const loupe = page.getByTestId('aim-loupe')
      await expect(loupe).toBeVisible()
      const box = (await loupe.boundingBox())!
      const where = `${x},${y}（${viewport.width}×${viewport.height}）`
      expect(box.x, where).toBeGreaterThanOrEqual(0)
      expect(box.y, where).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width, where).toBeLessThanOrEqual(viewport.width)
      expect(box.y + box.height, where).toBeLessThanOrEqual(viewport.height)
      // 圆心到触点要超过半径，再留出指肚的 20px
      const distance = Math.hypot(box.x + box.width / 2 - touch.x, box.y + box.height / 2 - touch.y)
      expect(distance, where).toBeGreaterThan(box.width / 2 + 20)
      // 拖出棋盘收掉，别落子（否则下一处要等 AI）
      await finger.move({ x: -20, y: -20 })
      await finger.end()
      await expect(loupe).toHaveCount(0)
    }
  }
})

test('落子前确认：按住松手只放预览，再按住同一点松手也不落', async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem('gomoku-lab:settings', JSON.stringify({ state: { confirmMove: true } }))
  })
  await page.goto('/')
  await expect(page.getByTestId('board')).toBeVisible()
  const finger = await touchScreen(page)

  for (let i = 0; i < 2; i++) {
    await finger.start(await centerOf(page, 7, 7))
    await expect(page.getByTestId('aim-loupe')).toBeVisible()
    await finger.end()
    await expect(page.getByTestId('pending-stone')).toBeVisible()
    await expect(page.getByTestId('aim-loupe')).toHaveCount(0)
    await expect(page.getByTestId(/^stone-/)).toHaveCount(0)
  }

  // 瞄别处时盘上只有一颗「将要下在这里」的子；拖出去取消，原来那颗预览还在
  await finger.start(await centerOf(page, 4, 7))
  await expect(page.getByTestId('aim-stone')).toBeVisible()
  await expect(page.getByTestId('pending-stone')).toBeHidden()
  await finger.move({ x: -20, y: -20 })
  await finger.end()
  await expect(page.getByTestId('pending-stone')).toBeVisible()

  await page.getByTestId('intersection-7-7').tap()
  await expect(page.getByTestId('stone-7-7')).toHaveAttribute('data-player', '1')
})
