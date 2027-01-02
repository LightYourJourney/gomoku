import { expect, test, type Page } from '@playwright/test'

/**
 * 第九轮（手感）里只有真实浏览器能量的那一部分：两颗子之间隔了多久、连成五子之后过多久才出结果。
 *
 * 时刻由页面自己记（`MutationObserver` 在 DOM 变化的那一刻打点），不在测试进程里掐表——
 * 跨进程来回一趟就有几十毫秒，机器一忙还会更久。
 */
declare global {
  interface Window {
    __log: Array<{ what: string; at: number }>
  }
}

const MARKS = {
  stone: '[data-testid^="stone-"]',
  ring: '[data-testid="win-ring"]',
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript((marks) => {
    if (window.sessionStorage.getItem('e2e-fresh') === null) {
      window.localStorage.clear()
      window.sessionStorage.setItem('e2e-fresh', '1')
    }
    window.__log = []
    const count: Record<string, number> = {}
    let label = ''
    let ended = false
    const look = () => {
      for (const [what, selector] of Object.entries(marks)) {
        const now = document.querySelectorAll(selector).length
        if (now > (count[what] ?? 0)) window.__log.push({ what, at: performance.now() })
        count[what] = now
      }
      const open = [...document.querySelectorAll('[role="dialog"]')].some((el) => el.textContent?.includes('本局结束'))
      if (open && !ended) window.__log.push({ what: '结果弹窗', at: performance.now() })
      ended = open
      const pill = document.querySelector('[data-testid="status-pill"]')?.textContent ?? ''
      if (pill !== label) window.__log.push({ what: `状态：${pill}`, at: performance.now() })
      label = pill
    }
    document.addEventListener('DOMContentLoaded', () =>
      new MutationObserver(look).observe(document.body, { childList: true, subtree: true, characterData: true }),
    )
  }, MARKS)
  await page.goto('/')
})

const at = (page: Page, x: number, y: number) => page.getByTestId(`intersection-${x}-${y}`)
const log = (page: Page) => page.evaluate(() => window.__log)
const when = (entries: Array<{ what: string; at: number }>, what: string) => entries.filter((e) => e.what === what).map((e) => e.at)

/** 本地双人，黑棋竖着连成五子，共 9 手。 */
async function blackWins(page: Page): Promise<void> {
  await page.getByRole('radio', { name: '本地双人' }).click()
  for (const [x, y] of [[7, 7], [8, 7], [7, 8], [8, 8], [7, 9], [8, 9], [7, 10], [8, 10], [7, 11]] as const) {
    await at(page, x, y).click()
  }
}

test.describe('AI 等你落定再下', () => {
  for (const level of ['入门', '专家']) {
    test(`${level}：两颗子至少隔 0.4 秒`, async ({ page }) => {
      await page.getByRole('radio', { name: level }).click()
      await at(page, 7, 7).click()
      await expect(page.locator(MARKS.stone)).toHaveCount(2)

      const [mine, reply] = when(await log(page), 'stone')
      expect(reply! - mine!).toBeGreaterThanOrEqual(395)
    })
  }
})

test.describe('先看五子连成，再出结果', () => {
  test('五个圈先出来，0.7 秒后状态条与弹窗才说谁赢了', async ({ page }) => {
    await blackWins(page)
    await expect(page.locator(MARKS.ring)).toHaveCount(5)
    await expect(page.getByRole('dialog', { name: '本局结束' })).toBeVisible()

    const entries = await log(page)
    const five = when(entries, 'stone').at(-1)!
    const result = when(entries, '状态：黑方获胜')[0]!
    expect(when(entries, '状态：连成五子')[0]! - five).toBeLessThan(100)
    expect(result - five).toBeGreaterThanOrEqual(690)
    expect(when(entries, '结果弹窗')[0]! - result).toBeLessThan(100)
    // 五个圈真的是一个接一个，最后一个赶在出结果之前
    const delays = await page
      .locator(MARKS.ring)
      .evaluateAll((rings) => rings.map((ring) => parseFloat(getComputedStyle(ring.parentElement!).animationDelay)))
    expect(delays).toEqual([0.18, 0.27, 0.36, 0.45, 0.54])
  })

  test('认输：马上出结果', async ({ page }) => {
    await page.getByRole('radio', { name: '本地双人' }).click()
    await at(page, 7, 7).click()
    await page.getByRole('button', { name: '认输' }).click()
    await page.evaluate(() => (window.__log = []))
    await page.getByRole('button', { name: '确认认输' }).click()
    await expect(page.getByRole('dialog', { name: '本局结束' })).toBeVisible()

    const entries = await log(page)
    expect(entries.map((e) => e.what)).not.toContain('状态：连成五子')
    expect(when(entries, '结果弹窗')[0]! - when(entries, '状态：白方认输，黑方获胜')[0]!).toBeLessThan(100)
  })

  test('减少动态：五个圈一起出现，结果照样晚 0.7 秒', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await blackWins(page)
    await expect(page.locator(MARKS.ring)).toHaveCount(5)
    for (const ring of await page.locator(MARKS.ring).all()) {
      expect(await ring.evaluate((el) => getComputedStyle(el.parentElement!).animationName)).toBe('none')
    }
    await expect(page.getByRole('dialog', { name: '本局结束' })).toBeVisible()
    const entries = await log(page)
    expect(when(entries, '状态：黑方获胜')[0]! - when(entries, 'stone').at(-1)!).toBeGreaterThanOrEqual(690)
  })
})
