import { expect, test, type Page } from '@playwright/test'

/**
 * UI/UX 第七轮「学习闭环与面板」在真实浏览器里才验得了的部分（F1、F3、F14、F17）。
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

/**
 * 写入一份存档再刷新。字段必须与 `src/persist/storage.ts` 的 `PersistedSession` 一致，
 * 少一个字段存档会被安全丢弃，用例会立刻红。
 */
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

/**
 * 黑方（玩家）与白方（AI）交替；白方在第 8 行上已有四连（H8 I8 J8 K8，两端空），轮到黑方。
 * 黑方只要不堵，AI 这一手就是直接连成五子。黑子散在 A 列，互不相连。
 */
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

test.describe('提示摘要写明攻 / 守（F1）', () => {
  test('手机竖屏：摘要里进攻写「成」（accent 色）、防守写「堵」（warn 色）', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    // 双方活三，黑先能做成活四。search-3 证明能赢后只给已证胜手，不能要求混入一个防守候选。
    await loadSession(page, [
      { x: 7, y: 7 },
      { x: 3, y: 3 },
      { x: 8, y: 7 },
      { x: 3, y: 4 },
      { x: 9, y: 7 },
      { x: 3, y: 5 },
    ])
    await expect(page.getByTestId('status-pill')).toHaveText('轮到你落子')
    await page.getByRole('button', { name: '求提示' }).click()

    const summary = page.getByTestId('hint-summary')
    await expect(summary).toBeVisible({ timeout: 20_000 })
    await expect(summary).toHaveText(/1[A-O]\d+成活四/)
    await expect(summary.locator('span.text-accent')).toHaveText('成')
    await expect(summary.locator('span.text-warn')).toHaveCount(0)

    // 白 D8–G8 的四左端被黑堵，黑只可在 H8 防止白当即成五。
    await loadSession(page, [
      { x: 2, y: 7 }, { x: 3, y: 7 },
      { x: 3, y: 10 }, { x: 4, y: 7 },
      { x: 4, y: 10 }, { x: 5, y: 7 },
      { x: 5, y: 10 }, { x: 6, y: 7 },
    ])
    await page.getByRole('button', { name: '求提示' }).click()
    await expect(summary).toHaveText('1H8堵五', { timeout: 20_000 })
    await expect(summary.locator('span.text-warn')).toHaveText('堵')
    await expect(summary.locator('span.text-accent')).toHaveCount(0)
  })
})

test.describe('认输后 AI 面板仍留着最后一手的解释（F3）', () => {
  test('认输、关掉弹窗之后，AI 引擎面板还在说那一手', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    await page.getByTestId('intersection-7-7').click()
    const sentence = page.getByTestId('ai-player-view')
    await expect(sentence).toBeVisible({ timeout: 20_000 })
    const before = await page.getByTestId('ai-move').textContent()

    await page.getByRole('button', { name: '认输' }).click()
    await page.getByRole('button', { name: '确认认输' }).click()
    await expect(page.getByRole('dialog')).toContainText('你认输了')
    await page.getByRole('button', { name: '看看棋盘' }).click()
    await expect(page.getByRole('dialog')).toBeHidden()

    await expect(sentence).toBeVisible()
    await expect(page.getByTestId('ai-move')).toHaveText(before ?? '')
    await expect(page.getByText('当前局面还没有 AI 的分析。')).toHaveCount(0)
  })
})

test.describe('AI 直接连成五子（F14、F17）', () => {
  test('默认层只说「AI 在 X 连成五子。」，不接路线与防守那一串', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await loadSession(page, WHITE_FOUR_MOVES)
    await page.getByTestId('intersection-14-14').click()
    await expect(page.getByTestId('status-pill')).toHaveText('AI 获胜', { timeout: 20_000 })

    const sentence = page.getByTestId('ai-player-view')
    await expect(sentence).toHaveText(/^AI 在 [A-O]\d+ 连成五子。$/)
    const panel = page.getByRole('heading', { name: 'AI 引擎' }).locator('xpath=ancestor::section[1]')
    await expect(panel).not.toContainText('下一手')
    await expect(panel).not.toContainText('本能')
    await expect(panel).not.toContainText('落点')
  })

  test('终局弹窗在棋谱入库之后说一句悔棋会换掉这局的结果', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await loadSession(page, WHITE_FOUR_MOVES)
    await page.getByTestId('intersection-14-14').click()

    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible({ timeout: 20_000 })
    await expect(dialog).toContainText(/已存入棋谱库|已存入本次会话/, { timeout: 10_000 })
    await expect(dialog).toContainText('想重下哪一步可以悔棋，再下完时棋谱库里这一局会换成新的结果。')
  })
})
