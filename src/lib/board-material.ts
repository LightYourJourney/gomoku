/**
 * 棋盘材质。只换棋盘那一组颜色（`index.css` 里的 `--c-board-*` / `--c-grid` / `--c-coord` 等），
 * 页面的深浅主题照旧。`auto` 是跟随主题：浅色榧木、深色是灯下的榧木（一组更暗的榧木色，不单独列成材质）——也就是没有这项偏好时的样子。
 */
export const BOARD_MATERIALS = ['auto', 'kaya', 'walnut', 'slate'] as const

export type BoardMaterial = (typeof BOARD_MATERIALS)[number]

export const BOARD_MATERIAL_LABELS: Record<BoardMaterial, string> = {
  auto: '跟随主题',
  kaya: '榧木',
  walnut: '胡桃',
  slate: '青石',
}

export function isBoardMaterial(value: unknown): value is BoardMaterial {
  return (BOARD_MATERIALS as readonly unknown[]).includes(value)
}

/**
 * 材质只体现在 <html> 的 `data-board` 上；`auto` 时不带这个属性，棋盘颜色就由主题决定。
 * 与 `applyTheme` 一样会写 DOM，不是纯函数。
 */
export function applyBoardMaterial(
  material: BoardMaterial,
  root: HTMLElement = document.documentElement,
): void {
  if (material === 'auto') delete root.dataset.board
  else root.dataset.board = material
}
