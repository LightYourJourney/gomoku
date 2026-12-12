import type { Page } from '@playwright/test'

/**
 * 24 手、互不成五的长棋局，轮到黑方（下次打开页面时恢复）。右栏的棋谱把设置顶到折线之下：
 * 空盘时设置就在首屏里，工具栏的「跳到对局设置」按第七轮 F20 是隐藏的——
 * 要量「设置不在视口里时这颗键在」，得先把设置挤出去。
 */
export const LONG_GAME_MOVES: ReadonlyArray<{ x: number; y: number }> = Array.from({ length: 24 }, (_, index) => ({
  x: 1 + (index % 12),
  y: 1 + 2 * Math.floor(index / 12),
}))

export async function seedLongGame(page: Page): Promise<void> {
  await page.addInitScript((moves) => {
    window.localStorage.setItem(
      'gomoku-lab:session',
      JSON.stringify({
        schemaVersion: 3,
        moves,
        firstPlayer: 1,
        mode: 'pve',
        humanColor: 1,
        difficulty: 'easy',
        resignedBy: null,
      }),
    )
  }, LONG_GAME_MOVES)
}
