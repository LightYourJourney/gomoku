import { expect, test, type Page } from '@playwright/test'

import { seedLongGame } from './helpers/longGame'

/**
 * UI/UX 第六轮（对战页评审整改）在真实浏览器里才验得了的部分。
 * 方案、所有者定夺与逐条做法见 `docs/ui-redesign/V6_BATTLE_CRITIQUE.md`。
 */

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (window.sessionStorage.getItem('e2e-fresh') === null) {
      window.localStorage.clear()
      window.sessionStorage.setItem('e2e-fresh', '1')
    }
  })
})

/** 真实的指针点击（走 pointerdown），不用 `locator.click({ force })`。 */
async function mouseClick(page: Page, testId: string): Promise<void> {
  const box = await page.getByTestId(testId).boundingBox()
  if (box === null) throw new Error(`${testId} 不可见`)
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
}

async function box(page: Page, selector: string) {
  const value = await page.locator(selector).first().boundingBox()
  if (value === null) throw new Error(`${selector} 不可见`)
  return value
}

test.describe('焦点环与快捷键（F1、F23）', () => {
  test('鼠标落子之后焦点环不出现，按方向键之后才出现', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    await mouseClick(page, 'intersection-7-7')
    await expect(page.getByTestId(/^stone-/)).toHaveCount(2)
    // 先等焦点确实回到棋盘格子上：落子后焦点由棋盘 effect 搬回，搬回之前环本来也不在，
    // 不等的话「环为 0」可能在焦点还没回来时就过了，抓不到「搬回来之后环又出现」的缺陷。
    await expect(page.locator(':focus')).toHaveAttribute('role', 'gridcell')
    await expect(page.getByTestId('focus-ring')).toHaveCount(0)

    await page.keyboard.press('ArrowRight')
    await expect(page.getByTestId('focus-ring')).toHaveCount(1)
  })

  test('Tab 进棋盘时焦点环照常出现', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    // 从页面顶端一路 Tab，直到焦点进了棋盘（棋盘只有一个 Tab 停靠点）
    for (let i = 0; i < 30; i++) {
      await page.keyboard.press('Tab')
      if (await page.evaluate(() => document.activeElement?.getAttribute('role') === 'gridcell')) break
    }
    await expect(page.getByTestId('focus-ring')).toHaveCount(1)
  })

  test('焦点在棋盘上时，H 求提示、U 悔棋', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    await expect(page.getByRole('grid')).toHaveAccessibleName(/按 H 求提示、U 悔棋/)

    await mouseClick(page, 'intersection-7-7')
    await expect(page.getByTestId(/^stone-/)).toHaveCount(2)
    await expect(page.getByTestId('status-pill')).toHaveText('轮到你落子')
    await page.locator('[role="gridcell"][tabindex="0"]').focus()

    await page.keyboard.press('h')
    await expect(page.getByTestId(/^board-mark-/)).toHaveCount(3)

    await page.keyboard.press('u')
    await expect(page.getByTestId(/^stone-/)).toHaveCount(0)
  })

  test('焦点不在棋盘上时按 H 不求提示', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    await mouseClick(page, 'intersection-7-7')
    await expect(page.getByTestId(/^stone-/)).toHaveCount(2)
    await expect(page.getByTestId('status-pill')).toHaveText('轮到你落子')

    await page.getByRole('button', { name: '重新开始' }).focus()
    await page.keyboard.press('h')
    // 给它一点时间：真触发了的话提示 800ms 内就会出来
    await page.waitForTimeout(1200)
    await expect(page.getByTestId(/^board-mark-/)).toHaveCount(0)
  })
})

test.describe('空盘与新手引导（F14、F24、F25）', () => {
  test('空盘时认输不可按，引擎与棋谱两块面板不出现；落子之后都回来', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    await expect(page.getByRole('button', { name: '认输' })).toBeDisabled()
    await expect(page.getByRole('heading', { name: 'AI 引擎' })).toHaveCount(0)
    await expect(page.getByRole('heading', { name: '棋谱' })).toHaveCount(0)
    await expect(page.getByRole('heading', { name: '对局概要' })).toHaveCount(0)

    await page.getByTestId('intersection-7-7').click()
    await expect(page.getByTestId(/^stone-/)).toHaveCount(2)
    await expect(page.getByRole('button', { name: '认输' })).toBeEnabled()
    await expect(page.getByRole('heading', { name: 'AI 引擎' })).toBeVisible()
    await expect(page.getByRole('heading', { name: '棋谱' })).toBeVisible()
  })

  test('第一次打开时有规则与「去教学」，点了进教学页', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    await expect(page.getByText(/连成五子即胜/)).toBeVisible()
    await page.getByRole('button', { name: '去教学' }).click()
    await expect(page).toHaveURL(/\/learn$/)
  })

  test('下过一手之后，刷新、重开都不再出现引导', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    await page.getByTestId('intersection-7-7').click()
    await expect(page.getByTestId(/^stone-/)).toHaveCount(2)
    await expect(page.getByText(/连成五子即胜/)).toHaveCount(0)

    await page.reload()
    await page.getByRole('button', { name: '重新开始' }).click()
    await page.getByRole('button', { name: '确认重新开始' }).click()
    await expect(page.getByTestId(/^stone-/)).toHaveCount(0)
    await expect(page.getByText(/连成五子即胜/)).toHaveCount(0)
  })
})

test.describe('终局去复盘（F3）', () => {
  test('输给 AI：「复盘这一局」是主按钮，点了进这一局的复盘', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    await page.getByTestId('intersection-7-7').click()
    await expect(page.getByTestId(/^stone-/)).toHaveCount(2)
    await page.getByRole('button', { name: '认输' }).click()
    await page.getByRole('button', { name: '确认认输' }).click()

    const dialog = page.getByRole('dialog')
    await expect(dialog.getByText(/这局已存入棋谱库/)).toBeVisible()
    const review = dialog.getByRole('button', { name: '复盘这一局' })
    await expect(review).toHaveClass(/bg-accent(\s|$)/)
    await expect(dialog.getByRole('button', { name: '再来一局' })).not.toHaveClass(/bg-accent(\s|$)/)

    await review.click()
    await expect(page).toHaveURL(/\/review\/\d+$/)
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })

  test('双人对局：「再来一局」仍是主按钮，复盘是常规键', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    await page.getByRole('radio', { name: '本地双人' }).click()
    for (let x = 3; x <= 7; x++) {
      await page.getByTestId(`intersection-${x}-7`).click()
      if (x < 7) await page.getByTestId(`intersection-${x}-8`).click()
    }
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('黑方获胜')
    await expect(dialog.getByText(/这局已存入棋谱库/)).toBeVisible()
    await expect(dialog.getByRole('button', { name: '再来一局' })).toHaveClass(/bg-accent(\s|$)/)
    await expect(dialog.getByRole('button', { name: '复盘这一局' })).not.toHaveClass(/bg-accent(\s|$)/)
  })
})

test.describe('提示说人话（F2、F7、F8）', () => {
  test('候选不再显示原始分数；第一个标「引擎选择」', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    await page.getByTestId('intersection-7-7').click()
    await expect(page.getByTestId('status-pill')).toHaveText('轮到你落子')
    await page.getByRole('button', { name: '求提示' }).click()

    const rows = page.getByTestId(/^hint-candidate-/)
    await expect(rows).toHaveCount(3)
    await expect(rows.first()).toContainText('引擎选择')
    for (const text of await rows.allInnerTexts()) expect(text).not.toMatch(/\d{4,}/)
    // 宽布局右栏就在旁边，不出摘要
    await expect(page.getByTestId('hint-summary')).toBeHidden()
  })

  test('手机竖屏：求提示后工具栏下方有一行摘要', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/')
    await page.getByTestId('intersection-7-7').click()
    await expect(page.getByTestId('status-pill')).toHaveText('轮到你落子')
    await page.getByRole('button', { name: '求提示' }).click()

    const summary = page.getByTestId('hint-summary')
    await expect(summary).toBeVisible()
    const bar = await box(page, '[role="group"][aria-label="对局操作"]')
    const line = await box(page, '[data-testid="hint-summary"]')
    expect(line.y).toBeGreaterThanOrEqual(bar.y + bar.height - 1)
    expect(line.y + line.height).toBeLessThanOrEqual(844)
  })

  test('手机横屏：摘要落在右列，状态条与操作栏之间，操作栏仍贴底', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 })
    await page.goto('/')
    const bar = await box(page, '[role="group"][aria-label="对局操作"]')
    const board = await box(page, '[role="grid"]')
    // 没有摘要时操作栏也贴着棋盘底边（不被自动排进中间那一行）
    expect(Math.abs(bar.y + bar.height - (board.y + board.height))).toBeLessThanOrEqual(24)

    await page.getByTestId('intersection-7-7').click()
    await expect(page.getByTestId('status-pill')).toHaveText('轮到你落子')
    await page.getByRole('button', { name: '求提示' }).click()
    await expect(page.getByTestId('hint-summary')).toBeVisible()

    const line = await box(page, '[data-testid="hint-summary"]')
    const pill = await box(page, '[data-testid="status-pill"]')
    const barAfter = await box(page, '[role="group"][aria-label="对局操作"]')
    expect(line.x).toBeGreaterThanOrEqual(board.x + board.width)
    expect(line.y).toBeGreaterThanOrEqual(pill.y + pill.height)
    expect(line.y + line.height).toBeLessThanOrEqual(barAfter.y + 1)
    expect(Math.abs(barAfter.y - bar.y)).toBeLessThanOrEqual(1)
  })
})

test.describe('外围小件（F10、F21、F22）', () => {
  // 第七轮 F5 改了：深色下黑点不再靠一圈亮描边（读起来像空心圈），而是实心中灰盘——新断言在 `refresh7-visual.spec.ts`。
  // 这里只留「两种主题下黑点都没有内描边」，防止描边被加回来。
  test('黑子小圆点在深色与浅色下都没有内描边', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.goto('/')
    const dot = page.locator('.stone-dot-black').first()
    await expect(dot).toBeVisible()
    // 深色的类是挂载之后的 effect 才换上的：不等它，这一读量到的可能还是浅色，「深色下没有内描边」那一半就空转了
    await expect(page.locator('html')).toHaveClass(/dark/)
    expect(await dot.evaluate((el) => getComputedStyle(el).boxShadow)).not.toContain('inset')

    await page.emulateMedia({ colorScheme: 'light' })
    await expect.poll(() => dot.evaluate((el) => getComputedStyle(el).boxShadow)).not.toContain('inset')
  })

  test('顶栏主题键的图标与名字跟着当前偏好走', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    const toggle = page.getByRole('button', { name: /^主题：当前/ })
    const seen = new Set<string>()
    for (let i = 0; i < 3; i++) {
      const icon = await toggle.locator('svg').getAttribute('data-theme-icon')
      const label = (await toggle.getAttribute('aria-label')) ?? ''
      seen.add(icon ?? '')
      expect(label).toMatch(/^主题：当前(浅色|深色|跟随系统)，点按切换到(浅色|深色|跟随系统)$/)
      await toggle.click()
      await expect(toggle).not.toHaveAttribute('aria-label', label)
    }
    expect([...seen].sort()).toEqual(['half', 'moon', 'sun'])
  })

  test('「跳到对局设置」在 1024 宽显示文字，390 宽只有图标', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 })
    // 第七轮 F20：设置已在视口里时这颗键隐藏——先摆一局长棋把设置顶到折线之下
    await seedLongGame(page)
    await page.goto('/')
    const settings = page.getByRole('button', { name: '跳到对局设置' })
    await expect(settings.getByText('设置', { exact: true })).toBeVisible()

    await page.setViewportSize({ width: 390, height: 844 })
    await expect(settings.getByText('设置', { exact: true })).toBeHidden()
  })
})

test.describe('窄屏的行号（F16）', () => {
  test('390 宽：边线上有子时两位数行号不被盖住，也不出棋盘', async ({ page, browserName }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    // 落子动效会把棋子从 1.14 倍缩回原大，量的时候它还没落定，框会偏大——关掉动效量静止的棋子
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/')
    await page.getByRole('radio', { name: '本地双人' }).click()
    // 黑落 A14（左边线），白落 O14（右边线）
    await page.getByTestId('intersection-0-1').click()
    await page.getByTestId('intersection-14-1').click()
    await expect(page.getByTestId(/^stone-/)).toHaveCount(2)

    const measured = await page.locator('[data-testid="board"]').evaluate((svg) => {
      const rect = (el: Element) => el.getBoundingClientRect()
      const label = (side: string) =>
        [...svg.querySelectorAll(`.board-coord-row-${side}`)].find((el) => el.textContent === '14')!
      const stones = [...svg.querySelectorAll('[data-testid^="stone-"]')].map(rect)
      const left = stones.reduce((a, b) => (a.left < b.left ? a : b))
      const right = stones.reduce((a, b) => (a.right > b.right ? a : b))
      return {
        board: rect(svg),
        leftLabel: rect(label('left')),
        rightLabel: rect(label('right')),
        leftStone: left,
        rightStone: right,
      }
    })
    /*
     * Firefox 在这种零点几像素的 SVG 字号下排出来的数字比 Chrome / WebKit 宽 35–45%（列标「A」也一样：
     * 0.54 格对 0.38 格），换「大字号再缩放」也一样宽——是它取到的字形不同，不是这一档的取值问题。
     * 那里行号仍会压住边线棋子约 3–4px，登记在 KNOWN_ISSUES L-15；这条只在 Chromium / WebKit 上判位置，
     * Firefox 上照样跑完上面的落子与量测（不会因为元素缺失而漏掉回归）。
     */
    test.info().annotations.push({ type: 'firefox', description: 'Firefox 的字形更宽，行号位置不判（KNOWN_ISSUES L-15）' })
    if (browserName === 'firefox') return
    // 文字框带字形两侧的留白，比墨迹宽；允许框与棋子框交叠 1px 以内（墨迹不碰，V6 方案里有截图核对）
    expect(measured.leftLabel.right).toBeLessThanOrEqual(measured.leftStone.left + 1)
    expect(measured.rightLabel.left).toBeGreaterThanOrEqual(measured.rightStone.right - 1)
    expect(measured.leftLabel.left).toBeGreaterThanOrEqual(measured.board.left - 0.5)
    expect(measured.rightLabel.right).toBeLessThanOrEqual(measured.board.right + 0.5)
  })

  test('360 宽：缩小后的行号不小于 8.5px（这一档登记过的例外下限）', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 })
    await page.goto('/')
    const px = await page.locator('[data-testid="board"]').evaluate((svg) => {
      const label = svg.querySelector('.board-coord-row-left')!
      const units = Number.parseFloat(getComputedStyle(label).fontSize)
      return units * (svg.getBoundingClientRect().width / 16)
    })
    expect(px).toBeGreaterThanOrEqual(8.5)
  })

  // 第七轮 F4 改了：≥480 的各档行号现在也往外挪（原先 `transform: none`），不再「回到原位」。
  // 位置与间隙的量测在 `refresh7-visual.spec.ts`；这里只钉「字号仍跟着分档、不再是最小那档的 0.44」。
  test('大棋盘上行号的字号跟着分档，往外挪的方向与所在一侧一致', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    // 界面可能晚于 `load` 才挂上去：不等棋盘出来，下面的 `querySelector` 拿到 null、`getComputedStyle` 直接抛错
    await expect(page.getByTestId('board')).toBeVisible()
    const style = await page.evaluate(() => {
      const read = (side: string) => {
        const s = getComputedStyle(document.querySelector(`.board-coord-row-${side}`)!)
        return { transform: s.transform, size: Number.parseFloat(s.fontSize) }
      }
      return { left: read('left'), right: read('right') }
    })
    expect(style.left.size).toBeLessThan(0.44)
    // matrix(a, b, c, d, tx, ty)：左侧向左（tx < 0）、右侧向右（tx > 0）
    const tx = (transform: string): number => Number(transform.match(/matrix\(([^)]+)\)/)![1]!.split(',')[4])
    expect(tx(style.left.transform)).toBeLessThan(0)
    expect(tx(style.right.transform)).toBeGreaterThan(0)
  })
})
