import { expect, test, type Page } from '@playwright/test'

import { LONG_GAME_MOVES, seedLongGame } from './helpers/longGame'

/**
 * UI/UX 第七轮「对战页布局与工具栏」在真实浏览器里才验得了的部分（F2、F6、F8、F9、F15、F18、F20、F21）。
 * 方案与所有者定夺见 `docs/ui-redesign/V7_BATTLE_RECRITIQUE.md`。
 */

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (window.sessionStorage.getItem('e2e-fresh') === null) {
      window.localStorage.clear()
      window.sessionStorage.setItem('e2e-fresh', '1')
    }
  })
})

async function box(page: Page, selector: string) {
  const value = await page.locator(selector).first().boundingBox()
  if (value === null) throw new Error(`${selector} 不可见`)
  return value
}

const TOOLBAR = '[role="group"][aria-label="对局操作"]'

/** 写入一份存档再刷新（字段与 `PersistedSession` 一致）。 */
async function loadSession(page: Page, moves: ReadonlyArray<{ x: number; y: number }>): Promise<void> {
  await page.goto('/')
  await page.evaluate((stored) => {
    window.localStorage.setItem(
      'gomoku-lab:session',
      JSON.stringify({
        schemaVersion: 3,
        moves: stored,
        firstPlayer: 1,
        mode: 'pve',
        humanColor: 1,
        difficulty: 'easy',
        resignedBy: null,
      }),
    )
  }, moves)
  await page.reload()
  await expect(page.getByTestId(/^stone-/)).toHaveCount(moves.length)
}

/** 白方在第 8 行有四连、轮到黑方：黑不堵，AI 这一手就是直接连成五子（落点 K8 / G8，AI 连成五子）。 */
const WHITE_FOUR_MOVES = [
  { x: 0, y: 0 },
  { x: 7, y: 7 },
  { x: 0, y: 2 },
  { x: 8, y: 7 },
  { x: 0, y: 4 },
  { x: 9, y: 7 },
  { x: 0, y: 6 },
  { x: 10, y: 7 },
] as const

/** 认输让这一局以「输给 AI」收场，关掉终局弹窗。 */
async function resignAndClose(page: Page): Promise<void> {
  await page.getByTestId('intersection-7-7').click()
  await expect(page.getByTestId(/^stone-/)).toHaveCount(2)
  await page.getByRole('button', { name: '认输' }).click()
  await page.getByRole('button', { name: '确认认输' }).click()
  await expect(page.getByRole('dialog').getByText(/这局已存入棋谱库/)).toBeVisible()
  await page.getByRole('button', { name: '看看棋盘' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
}

test.describe('跳到棋盘（F18）', () => {
  test('键盘：进页后第一次 Tab 就是「跳到棋盘」：平时不可见、获得焦点才显示，回车把焦点交给棋盘', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    await expect(page.getByRole('main')).toBeFocused()
    const link = page.getByRole('link', { name: '跳到棋盘' })
    // 平时在视口上方之外，而且保持完整尺寸（不是 1×1：探针的命中区判据会把 1×1 当成一颗太小的控件）
    const hidden = (await link.boundingBox())!
    expect(hidden.y + hidden.height).toBeLessThanOrEqual(0)
    expect(hidden.width).toBeGreaterThanOrEqual(60)
    expect(hidden.height).toBeGreaterThanOrEqual(24)
    const boardBefore = await box(page, '[data-testid="board"]')

    await page.keyboard.press('Tab')
    await expect(link).toBeFocused()
    const shown = (await link.boundingBox())!
    expect(shown.width).toBeGreaterThan(60)
    expect(shown.height).toBeGreaterThanOrEqual(24)
    // 落进视口、不改版面（棋盘位置不变）
    expect(shown.x).toBeGreaterThanOrEqual(0)
    expect(shown.y).toBeGreaterThanOrEqual(0)
    const boardWhile = await box(page, '[data-testid="board"]')
    expect(boardWhile).toEqual(boardBefore)
    // 焦点环：与全站其余控件同一枚 :focus-visible 外框
    const outline = await link.evaluate((el) => getComputedStyle(el).outlineStyle)
    expect(outline).toBe('solid')

    await page.keyboard.press('Enter')
    await expect(page.locator(':focus')).toHaveAttribute('role', 'gridcell')
    await expect(page.getByTestId('focus-ring')).toHaveCount(1)
    expect(await box(page, '[data-testid="board"]')).toEqual(boardBefore)
    await expect(page).toHaveURL(/\/$/)
  })

  test('键盘：第二次 Tab 回到原来的次序：状态条的「?」，再往后是棋盘', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/')
    // load 可能早于 React 首次挂载；要测的是从正文出发的 Tab 顺序，不是空文档。
    await expect(page.getByRole('main')).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(page.getByRole('link', { name: '跳到棋盘' })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(page.getByRole('button', { name: '规则与快捷键' })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(page.locator(':focus')).toHaveAttribute('role', 'gridcell')
  })
})

test.describe('状态条的「规则与快捷键」（F8）', () => {
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
    [360, 800],
  ] as const) {
    test(`${width}×${height}：点开不让状态条变高，棋盘纹丝不动，内容齐全`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      // 摆满手数：「N 手」变宽，是状态条最挤的情形。黑白沿行交替、行间隔一行，互不成五，轮到黑方
      await loadSession(page, LONG_GAME_MOVES)
      // 三位数的手数是最宽的情形（360 宽时「?」刚好放下）：直接把文字换成「225 手」量，免得为这一条摆 225 手棋
      await page.getByTestId('match-moves').evaluate((el) => (el.textContent = '225 手'))
      const barBefore = await box(page, '[aria-label="对局状态"]')
      const boardBefore = await box(page, '[data-testid="board"]')
      // 状态条高度预算：药丸 30px 那一行，不能因为多了一个「?」折成两行
      expect(barBefore.height).toBeLessThanOrEqual(34)

      const trigger = page.getByRole('button', { name: '规则与快捷键' })
      await expect(trigger).toBeVisible()
      await trigger.click()
      await expect(trigger).toHaveAttribute('aria-expanded', 'true')
      const panel = page.locator(`#${await trigger.getAttribute('aria-controls')}`)
      await expect(panel).toContainText('黑先，横、竖、斜任一方向连成五子即胜，不设禁手。')
      await expect(panel).toContainText('H 求提示')
      await expect(panel).toContainText('U 悔棋')
      await expect(panel.getByRole('button', { name: '去教学' })).toBeVisible()
      // 浮层整个在视口里
      const shown = (await panel.boundingBox())!
      expect(shown.x).toBeGreaterThanOrEqual(0)
      expect(shown.x + shown.width).toBeLessThanOrEqual(width)
      expect(shown.y + shown.height).toBeLessThanOrEqual(height)

      expect(await box(page, '[aria-label="对局状态"]')).toEqual(barBefore)
      expect(await box(page, '[data-testid="board"]')).toEqual(boardBefore)

      await page.keyboard.press('Escape')
      await expect(panel).toHaveCount(0)
      await expect(trigger).toBeFocused()
    })
  }

  test('「去教学」进教学页', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    await page.getByRole('button', { name: '规则与快捷键' }).click()
    // 首访时右栏「本局」里还有一颗同名的键；这里要的是「?」浮层里那颗
    await page.getByRole('button', { name: '规则与快捷键' }).locator('xpath=following-sibling::div').getByRole('button', { name: '去教学' }).click()
    await expect(page).toHaveURL(/\/learn$/)
  })

  test('点棋盘空位关浮层：浮层关了、那一下不落子；再点一次才落子', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    await page.getByRole('radio', { name: '本地双人' }).click()
    const trigger = page.getByRole('button', { name: '规则与快捷键' })
    await trigger.click()
    await expect(trigger).toHaveAttribute('aria-expanded', 'true')

    const spot = page.getByTestId('intersection-7-7')
    await spot.click()
    await expect(trigger).toHaveAttribute('aria-expanded', 'false')
    await expect(page.getByTestId(/^stone-/)).toHaveCount(0)

    await spot.click()
    await expect(page.getByTestId(/^stone-/)).toHaveCount(1)
  })

  test('点在浮层的文字上不收起；键盘 Tab 出去（浮层里的「去教学」之后）收起', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    const trigger = page.getByRole('button', { name: '规则与快捷键' })
    await trigger.click()
    const panel = page.locator(`#${await trigger.getAttribute('aria-controls')}`)
    await panel.getByText('方向键移动').click()
    await expect(panel).toBeVisible()

    await trigger.focus()
    await page.keyboard.press('Tab')
    await expect(panel.getByRole('button', { name: '去教学' })).toBeFocused()
    await expect(panel).toBeVisible()
    await page.keyboard.press('Tab')
    await expect(panel).toHaveCount(0)
    await expect(trigger).toHaveAttribute('aria-expanded', 'false')
  })

  test('触屏：点击区 ≥44px（键 28px，外扩 8px），点在离中心 21px 处仍落在这颗键上', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
    const page = await context.newPage()
    await page.goto('/')
    expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true)
    const trigger = page.getByRole('button', { name: '规则与快捷键' })
    const rect = (await trigger.boundingBox())!
    const cx = rect.x + rect.width / 2
    const cy = rect.y + rect.height / 2
    // 上沿只量到 −18：键紧贴顶栏（粘性、盖在上面），再往上是顶栏的地盘
    for (const [dx, dy] of [[-21, 0], [21, 0], [0, -18], [0, 21]] as const) {
      const hit = await page.evaluate(
        ([x, y]) => document.elementFromPoint(x, y)?.closest('button')?.getAttribute('aria-label') ?? null,
        [cx + dx, cy + dy] as const,
      )
      expect(hit, `偏移 ${dx},${dy}`).toBe('规则与快捷键')
    }
    await context.close()
  })
})

test.describe('终局状态条不折行（360 宽）', () => {
  test('360×800 本地双人、两位数手数后认输：状态条高度与对局中相同（一行）', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 })
    await page.goto('/')
    await page.getByRole('radio', { name: '本地双人' }).click()
    // 黑、白各六手，隔一格下、互不成五；共 12 手（两位数），轮到黑方
    for (let i = 0; i < 6; i += 1) {
      await page.getByTestId(`intersection-${2 * i}-1`).click()
      await page.getByTestId(`intersection-${2 * i}-3`).click()
    }
    await expect(page.getByTestId('match-moves')).toHaveText('12 手')
    const playing = await box(page, '[aria-label="对局状态"]')

    await page.getByRole('button', { name: '认输' }).click()
    await page.getByRole('button', { name: '确认认输' }).click()
    await expect(page.getByRole('dialog', { name: '本局结束' })).toBeVisible()
    // 弹窗里是同一句话；状态条里的药丸是最长的那一句
    await expect(page.getByRole('region', { name: '对局状态' })).toContainText('认输，')
    const ended = await box(page, '[aria-label="对局状态"]')

    expect(ended.height).toBe(playing.height)
    expect(ended.height).toBeLessThanOrEqual(34)
  })
})

test.describe('快捷键可发现（F9）', () => {
  test('求提示与悔棋只有悬停提示、没有 aria-keyshortcuts；H U 声明在棋盘 grid 上；终局后提示去掉', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    const hint = page.getByRole('button', { name: '求提示' })
    const undo = page.getByRole('button', { name: '悔棋' })
    await expect(hint).toHaveAttribute('title', '求提示（棋盘上按 H）')
    await expect(undo).toHaveAttribute('title', '悔棋（棋盘上按 U）')
    await expect(hint).not.toHaveAttribute('aria-keyshortcuts')
    await expect(undo).not.toHaveAttribute('aria-keyshortcuts')
    await expect(page.getByRole('grid')).toHaveAttribute('aria-keyshortcuts', 'H U')

    // 终局后棋盘不接键：「棋盘上按 U」不成立，title 也撤掉；棋盘也不再是 grid
    await loadSession(page, LONG_GAME_MOVES)
    await page.getByRole('button', { name: '认输' }).click()
    await page.getByRole('button', { name: '确认认输' }).click()
    await expect(page.getByRole('dialog', { name: '本局结束' })).toBeVisible()
    await expect(page.getByRole('grid')).toHaveCount(0)
    await expect(undo).not.toHaveAttribute('title')
  })
})

test.describe('右栏「本局」（F15）', () => {
  test('1440 空盘：右栏上方是「本局」，右栏不出滚动；落子后消失', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    const intro = page.getByTestId('match-intro')
    await expect(intro).toBeVisible()
    await expect(page.getByTestId('match-intro-opponent')).toHaveText('AI · 初级')
    await expect(page.getByTestId('match-intro-color')).toHaveText('你执黑先行')
    await expect(page.getByTestId('match-intro-feel')).toHaveText(await page.getByTestId('difficulty-feel').innerText())
    // 14px
    expect(await page.getByTestId('match-intro-feel').evaluate((el) => getComputedStyle(el).fontSize)).toBe('14px')
    // 首访：规则与「去教学」也在里面
    await expect(intro.getByText(/连成五子即胜/)).toBeVisible()
    await expect(intro.getByRole('button', { name: '去教学' })).toBeVisible()
    const scrolls = await page.locator('aside.rail').last().evaluate((el) => el.scrollHeight > el.clientHeight + 1)
    expect(scrolls).toBe(false)
    // 在「AI 提示」上面
    const introBox = (await intro.boundingBox())!
    const hintBox = (await page.getByRole('heading', { name: 'AI 提示' }).boundingBox())!
    expect(introBox.y + introBox.height).toBeLessThanOrEqual(hintBox.y)

    await page.getByTestId('intersection-7-7').click()
    await expect(page.getByTestId(/^stone-/)).toHaveCount(2)
    await expect(intro).toHaveCount(0)
  })

  test('看过引导之后（刷新）：空盘仍有「本局」，但没有规则与「去教学」', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    await page.getByTestId('intersection-7-7').click()
    await expect(page.getByTestId(/^stone-/)).toHaveCount(2)
    await page.reload()
    await page.getByRole('button', { name: '重新开始' }).click()
    await page.getByRole('button', { name: '确认重新开始' }).click()
    await expect(page.getByTestId(/^stone-/)).toHaveCount(0)

    const intro = page.getByTestId('match-intro')
    await expect(intro).toBeVisible()
    await expect(intro.getByText(/连成五子即胜/)).toHaveCount(0)
    await expect(intro.getByRole('button', { name: '去教学' })).toHaveCount(0)
  })

  test('本地双人：对手写「本地双人」，没有执子与难度说明', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    await page.getByRole('radio', { name: '本地双人' }).click()
    await expect(page.getByTestId('match-intro-opponent')).toHaveText('本地双人')
    await expect(page.getByTestId('match-intro-color')).toHaveCount(0)
    await expect(page.getByTestId('match-intro-feel')).toHaveCount(0)
  })
})

test.describe('终局后工具栏的复盘入口（F2）', () => {
  for (const width of [360, 390, 1440] as const) {
    test(`${width} 宽：输给 AI，关掉弹窗后「求提示」那一格是主按钮「复盘这一局」，工具栏不换行，点它进复盘`, async ({ page }) => {
      await page.setViewportSize({ width, height: width === 1440 ? 900 : 800 })
      await page.goto('/')
      const toolbarBefore = await box(page, TOOLBAR)
      const boardBefore = await box(page, '[data-testid="board"]')
      await resignAndClose(page)

      const bar = page.getByRole('group', { name: '对局操作' })
      const review = bar.getByRole('button', { name: '复盘这一局' })
      await expect(review).toBeEnabled()
      await expect(review).toHaveClass(/bg-accent(\s|$)/)
      await expect(bar.getByRole('button', { name: '求提示' })).toHaveCount(0)
      // 按钮总数不变（悔棋、复盘、重新开始、认输；窄屏再加一颗「设置」）
      const count = await bar.getByRole('button').count()
      expect(count).toBeGreaterThanOrEqual(4)
      expect(count).toBeLessThanOrEqual(5)
      // 同一行：每颗按钮的纵向位置一致，工具栏高度与终局前相同
      const tops = await bar.getByRole('button').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)))
      expect(Math.max(...tops) - Math.min(...tops), `按钮纵向位置 ${tops.join(',')}`).toBeLessThanOrEqual(1)
      const toolbarAfter = await box(page, TOOLBAR)
      expect(toolbarAfter.height).toBe(toolbarBefore.height)
      // 没有横向溢出，也没有被挤出视口
      const barRight = toolbarAfter.x + toolbarAfter.width
      expect(barRight).toBeLessThanOrEqual(width)
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      expect(overflow).toBe(0)
      // 棋盘一像素没动
      expect(await box(page, '[data-testid="board"]')).toEqual(boardBefore)

      await review.click()
      await expect(page).toHaveURL(/\/review\/\d+$/)
    })
  }

  test('双人对局赢了：复盘是常规键，「求提示」不在', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    await page.getByRole('radio', { name: '本地双人' }).click()
    for (let x = 3; x <= 7; x++) {
      await page.getByTestId(`intersection-${x}-7`).click()
      if (x < 7) await page.getByTestId(`intersection-${x}-8`).click()
    }
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByText(/这局已存入棋谱库/)).toBeVisible()
    await page.getByRole('button', { name: '看看棋盘' }).click()

    const review = page.getByRole('group', { name: '对局操作' }).getByRole('button', { name: '复盘这一局' })
    await expect(review).toBeEnabled()
    await expect(review).not.toHaveClass(/bg-accent(\s|$)/)
  })

  test('悔棋回到进行中：那一格变回「求提示」', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    await resignAndClose(page)
    await page.getByRole('button', { name: '悔棋' }).click()

    await expect(page.getByRole('button', { name: '求提示' })).toBeVisible()
    await expect(page.getByRole('group', { name: '对局操作' }).getByRole('button', { name: '复盘这一局' })).toHaveCount(0)
  })
})

test.describe('横屏右列的 AI 那一句（F6）', () => {
  test('844×390：在右列第二行（状态条之下、操作栏之上），棋盘不动', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 })
    await loadSession(page, WHITE_FOUR_MOVES)
    const boardBefore = await box(page, '[data-testid="board"]')
    await page.getByTestId('intersection-14-14').click()
    await expect(page.getByTestId('status-pill')).toHaveText('AI 获胜', { timeout: 20_000 })
    await page.getByRole('button', { name: '看看棋盘' }).click()

    const line = page.getByTestId('landscape-ai-move')
    await expect(line).toBeVisible()
    await expect(line).toHaveText(/^AI 在 [A-O]\d+ 连成五子。$/)
    const lineBox = (await line.boundingBox())!
    const pill = await box(page, '[data-testid="status-pill"]')
    const bar = await box(page, TOOLBAR)
    const board = await box(page, '[data-testid="board"]')
    expect(lineBox.x).toBeGreaterThanOrEqual(board.x + board.width)
    expect(lineBox.y).toBeGreaterThanOrEqual(pill.y + pill.height - 1)
    expect(lineBox.y + lineBox.height).toBeLessThanOrEqual(bar.y + 1)
    expect(lineBox.x + lineBox.width).toBeLessThanOrEqual(844)
    expect(board).toEqual(boardBefore)
  })

  for (const [width, height] of [
    [1440, 900],
    [390, 844],
  ] as const) {
    test(`${width}×${height}：这一句不出现在中列里（只在手机横屏）`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await loadSession(page, WHITE_FOUR_MOVES)
      await page.getByTestId('intersection-14-14').click()
      await expect(page.getByTestId('status-pill')).toHaveText('AI 获胜', { timeout: 20_000 })
      await expect(page.getByTestId('landscape-ai-move')).toBeHidden()
    })
  }
})

test.describe('「跳到对局设置」的显隐（F20）', () => {
  test('390×844：设置区进入视口时隐藏，回到顶部又出现', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/')
    const jump = page.getByRole('button', { name: '跳到对局设置' })
    await expect(jump).toBeVisible()
    // 点它：滚到设置区，键随之消失
    await jump.click()
    await expect(page.locator('#battle-settings')).toBeInViewport({ ratio: 0.5 })
    await expect(jump).toHaveCount(0)

    await page.evaluate(() => window.scrollTo(0, 0))
    await expect(jump).toBeVisible()
  })

  test('1280×560 两栏：棋谱把设置顶到折线之下，键在；滚到右栏底部后键隐藏', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 560 })
    // 空盘时右栏很短、设置在首屏里；摆满一个长棋谱把它顶到折线之下
    await loadSession(page, LONG_GAME_MOVES)
    const jump = page.getByRole('button', { name: '跳到对局设置' })
    await expect(jump).toBeVisible()
    await page.locator('#battle-settings').scrollIntoViewIfNeeded()
    await expect(page.locator('#battle-settings')).toBeInViewport({ ratio: 0.5 })
    await expect(jump).toHaveCount(0)
  })

  test('1024×768 长棋局：设置只露出上面三成多，不算看得见，键仍在', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 })
    await seedLongGame(page)
    await page.goto('/')
    await expect(page.getByRole('button', { name: '跳到对局设置' })).toBeVisible()
  })

  test('1024×768 空盘：右栏很短、设置就在首屏里，键隐藏', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 })
    await page.goto('/')
    await expect(page.locator('#battle-settings')).toBeInViewport({ ratio: 0.5 })
    await expect(page.getByRole('button', { name: '跳到对局设置' })).toHaveCount(0)
  })

  test('1440 三栏：设置在左栏，本来就没有这颗键', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    await expect(page.getByRole('button', { name: '跳到对局设置' })).toHaveCount(0)
  })
})

test.describe('单栏右栏底部不留空白（F21）', () => {
  // 内容比视口短时（高竖屏）`flex-1` 才会把右栏拉长、留出一块空白；普通手机视口里内容本来就比视口长，看不出来
  for (const [width, height] of [
    [390, 1700],
    [768, 2000],
  ] as const) {
    test(`${width}×${height}：右栏高度由内容决定，底部没有多出来的一大块`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.goto('/')
      // 界面可能晚于 `load` 才挂上去：不等的话下面的 `querySelector` 拿到 null，直接抛 TypeError
      // （与 `layout.spec.ts`「1440 与 1439」那条在 WebKit 上量到 0 个侧栏是同一个成因）
      await expect(page.locator('main > aside').first()).toBeAttached()
      const slack = await page.evaluate(() => {
        const aside = document.querySelector('main > aside')!
        const last = aside.lastElementChild!.getBoundingClientRect()
        return aside.getBoundingClientRect().bottom - last.bottom
      })
      // 只剩右栏自己的 `pb-4`（16px）
      expect(slack).toBeLessThanOrEqual(20)
    })
  }

  test('1440：宽布局右栏仍撑满整列', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    const main = await box(page, 'main')
    const aside = await box(page, 'main > aside.rail:last-of-type')
    expect(Math.abs(aside.height - main.height)).toBeLessThanOrEqual(1)
  })
})
