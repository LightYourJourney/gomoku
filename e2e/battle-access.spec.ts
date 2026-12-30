import { expect, test, type Page } from '@playwright/test'

/** 这些约束依赖原生按钮激活、SVG 焦点或实际排版，不能只在 jsdom 里检查属性。 */
async function startLocal(page: Page) {
  await page.goto('/')
  await page.getByRole('radio', { name: '本地双人' }).click()
  await page.getByTestId('intersection-7-7').click()
}

async function enlargeText(page: Page, percent: number) {
  await page.evaluate((scale) => {
    document.documentElement.style.fontSize = scale + '%'
  }, percent)
}

test('键盘：按住回车只悔一手，焦点交接后不连带求提示，松手再按有效', async ({ page }) => {
  await startLocal(page)
  for (const x of [6, 5, 4]) await page.getByTestId(`intersection-${x}-7`).click()

  const undo = page.getByRole('button', { name: '悔棋', exact: true })
  const stones = page.getByTestId(/^stone-/)
  await undo.focus()
  await page.keyboard.down('Enter')
  await expect(stones).toHaveCount(3)
  for (let n = 0; n < 4; n++) await page.keyboard.down('Enter')
  await page.keyboard.up('Enter')
  await expect(stones).toHaveCount(3)

  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await expect(stones).toHaveCount(1)
  await page.keyboard.down('Enter')
  const hint = page.getByRole('button', { name: '求提示', exact: true })
  await expect(hint).toBeFocused()
  // 监听原生 click，不让提示 Worker 的响应时机影响断言。
  await hint.evaluate((button) => button.addEventListener('click', () => button.setAttribute('data-clicked', 'yes')))
  await page.keyboard.down('Enter')
  await page.keyboard.up('Enter')
  expect(await hint.getAttribute('data-clicked')).toBeNull()
  await page.keyboard.press('Enter')
  await expect(hint).toHaveAttribute('data-clicked', 'yes')
})

test('键盘：长按「看看棋盘」不会触发焦点接收者「重新开始」', async ({ page }) => {
  await startLocal(page)
  await page.getByRole('button', { name: '认输', exact: true }).click()
  await page.getByRole('button', { name: '确认认输' }).click()
  await page.getByRole('button', { name: '看看棋盘' }).focus()
  await page.keyboard.down('Enter')
  await expect(page.getByRole('button', { name: '重新开始', exact: true })).toBeFocused()
  await page.keyboard.down('Enter')
  await page.keyboard.up('Enter')
  await expect(page.getByTestId('stone-7-7')).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page.getByTestId(/^stone-/)).toHaveCount(0)
})

for (const width of [768, 900]) {
  test(`横屏 ${width}×500，文字 200%：棋盘有保底尺寸，工具栏能滚到、能操作`, async ({ page, browserName }) => {
    await page.setViewportSize({ width, height: 500 })
    await page.goto('/')
    await enlargeText(page, 200)
    const board = page.getByTestId('board')
    await expect(board).toBeVisible()
    const box = (await board.boundingBox())!
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(320)
    // 与 layout.spec.ts 一致：WebKit 的 SVG 取整会差 2px。
    expect(Math.abs(box.width - box.height)).toBeLessThan(browserName === 'webkit' ? 3 : 1)
    const center = page.getByTestId('battle-center-column')
    expect(await center.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
    await page.getByTestId('intersection-7-7').click()
    await page.getByRole('button', { name: '重新开始', exact: true }).click()
    await expect(page.getByRole('dialog', { name: '重新开始？' })).toBeVisible()
  })
}

for (const [width, height, scale] of [[390, 844, 150], [360, 800, 125]] as const) {
  test(`规则浮层 @${width}，文字 ${scale}%：换行后浮层与「去教学」都在屏内`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.goto('/')
    await enlargeText(page, scale)
    const trigger = page.getByRole('button', { name: '规则与快捷键' })
    await trigger.click()
    const panel = page.locator(`#${await trigger.getAttribute('aria-controls')}`)
    const learn = panel.getByRole('button', { name: '去教学' })
    for (const area of [panel, learn]) {
      const box = (await area.boundingBox())!
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(width)
    }
    await learn.click()
    await expect(page).toHaveURL(/\/learn$/)
  })
}

test('键盘：向上移动焦点，格子不被吸顶栏挡住', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  // 正文挂载之后会接走焦点（`useFocusOnMount`），比棋盘出现晚一拍：先等它拿到，再把焦点交给棋盘
  await expect(page.getByRole('main')).toBeFocused()
  await page.getByRole('gridcell', { name: 'H8 空位' }).focus()
  await page.evaluate(() => window.scrollTo(0, 170))
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowUp')
  const cell = page.getByRole('gridcell', { name: 'H12 空位' })
  await expect(cell).toBeFocused()
  const banner = (await page.getByRole('banner').boundingBox())!
  expect((await cell.boundingBox())!.y).toBeGreaterThanOrEqual(banner.y + banner.height)
  expect((await page.getByTestId('focus-ring').boundingBox())!.y).toBeGreaterThanOrEqual(banner.y + banner.height)
  expect(await cell.evaluate((el) => {
    const rect = el.getBoundingClientRect()
    return document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2) === el
  })).toBe(true)
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('stone-7-3')).toBeVisible()
})

test('重开确认框：390 下文字 200%，按钮和文字都不需要横向滚动', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await startLocal(page)
  await enlargeText(page, 200)
  await page.getByRole('button', { name: '重新开始', exact: true }).click()
  const dialog = page.getByRole('dialog')
  const confirm = dialog.getByRole('button', { name: '确认重新开始' })
  await expect(confirm).toBeVisible()
  expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
  expect(await confirm.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
  await confirm.click()
  await expect(page.getByTestId(/^stone-/)).toHaveCount(0)
})

test('键盘：AI 重试中及再次失败后，焦点由面板接住', async ({ page }) => {
  // 控制 AI 回包时机，确保两次失败之间真的进入了「正在分析」，而非一次同步报错。
  await page.addInitScript(() => {
    class BrokenWorker extends EventTarget {
      postMessage() {
        window.addEventListener('reject-move', () => {
          this.dispatchEvent(new ErrorEvent('error', { message: '引擎不可用' }))
        }, { once: true })
      }
      terminate() {}
    }
    Object.assign(window, { Worker: BrokenWorker })
  })
  await page.goto('/')
  await page.getByRole('radio', { name: '执白' }).click()
  const thinking = page.getByTestId('ai-panel-state')
  await expect(thinking).toContainText('正在分析')
  await page.evaluate(() => window.dispatchEvent(new Event('reject-move')))
  const retry = page.getByRole('button', { name: '重试', exact: true })
  await retry.focus()
  await page.keyboard.press('Enter')
  await expect(thinking).toContainText('正在分析')
  await expect(thinking).toBeFocused()
  await page.evaluate(() => window.dispatchEvent(new Event('reject-move')))
  await expect(retry).toBeVisible()
  await expect(thinking).toBeFocused()
})
