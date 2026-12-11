import { expect, test, type Page } from '@playwright/test'

/*
 * 多个标签页同时开着（2026-11-30 全量审查，真实浏览器实测）。
 *
 * 偏好（主题、显示坐标、落子音效）存在同一个 localStorage 键里，`persist` 每次整份写回。
 * 原先 A 页关掉「显示坐标」之后，B 页（内存里还是旧值）切一次主题，就把 A 刚改的那一项
 * 盖了回去；两页之间主题也不实时同步。现在写入只覆盖这次改动的那一项，并监听
 * `storage` 事件跨页同步。jsdom 里 `storage` 事件得手工派发，所以这条必须在真浏览器里走一遍。
 */

async function openDisplayPanel(page: Page): Promise<void> {
  const coords = page.getByRole('switch', { name: '显示坐标' })
  if ((await coords.count()) === 0) await page.getByRole('button', { name: '显示与声音' }).click()
  await expect(coords).toHaveCount(1)
}

const storedPreferences = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('gomoku-lab:settings') ?? '{}').state)

test('两个标签页：一页改的偏好不被另一页盖回去，主题跨页实时同步', async ({ context }) => {
  const a = await context.newPage()
  const b = await context.newPage()
  await a.goto('/')
  await b.goto('/')
  await expect(a.getByTestId('board')).toBeVisible()
  await expect(b.getByTestId('board')).toBeVisible()

  // A 页关掉「显示坐标」。
  await openDisplayPanel(a)
  const coordsA = a.getByRole('switch', { name: '显示坐标' })
  await expect(coordsA).toBeChecked()
  await coordsA.click()
  await expect(coordsA).not.toBeChecked()

  // B 页没有刷新：收到 storage 事件后，它的开关也跟着关了。
  await openDisplayPanel(b)
  await expect(b.getByRole('switch', { name: '显示坐标' })).not.toBeChecked()

  // B 页切主题（system → light → dark，点到偏好是「深色」为止）。
  //
  // 看按钮的名字，不看 <html> 的类：0.10.0 起换主题走 View Transitions，类要晚一两帧才换上。
  // 原先「点一下、立刻读 <html>」会在类还没换上时再点一次，把 dark 点过头成 system——
  // 生产上 10 次红 4 次。按钮的名字来自 store，点完就是新的。
  const themeB = b.getByRole('button', { name: /^主题：/ })
  for (let i = 0; i < 3; i++) {
    const label = (await themeB.getAttribute('aria-label')) ?? ''
    if (label.startsWith('主题：当前深色')) break
    await themeB.click()
    await expect(themeB).not.toHaveAttribute('aria-label', label)
  }
  await expect(themeB).toHaveAttribute('aria-label', /^主题：当前深色/)
  await expect.poll(() => b.evaluate(() => document.documentElement.classList.contains('dark'))).toBe(true)

  // 存储里：主题是 B 改的，坐标仍是 A 关掉的——没有被 B 的整份写入盖回去。
  expect(await storedPreferences(b)).toMatchObject({ theme: 'dark', showCoords: false })

  // A 页没有刷新，主题已经跟着变了。
  await expect.poll(() => a.evaluate(() => document.documentElement.classList.contains('dark'))).toBe(true)

  // A 页刷新后，坐标仍然是关的。
  await a.reload()
  await openDisplayPanel(a)
  await expect(a.getByRole('switch', { name: '显示坐标' })).not.toBeChecked()
})
