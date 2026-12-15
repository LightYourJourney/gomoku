import type { Page } from '../../lib/routes'
import { lazyPage } from './lazyPage'

/*
 * 按页加载（评估报告 §4.4）：对战页随入口；教学、残局、复盘（含编辑器、数据管理）与分享预览
 * 各自成块。启动时优先下载地址对应的分块（`main.tsx`），视网络情况在空闲时预取其余导航页。
 */
export const LearnScreen = lazyPage(() => import('../learn/LearnScreen').then((m) => m.LearnScreen))
export const PuzzleScreen = lazyPage(() => import('../puzzles/PuzzleScreen').then((m) => m.PuzzleScreen))
export const ReviewScreen = lazyPage(() => import('../review/ReviewScreen').then((m) => m.ReviewScreen))
export const SharePreview = lazyPage(() => import('../sharing/SharePreview').then((m) => m.SharePreview))

const BY_PAGE = { learn: LearnScreen, puzzles: PuzzleScreen, review: ReviewScreen } as const

/** 下好某一页的分块；对战页随入口，无事可做。失败不抛——留给那一页的错误边界去说。 */
export function preloadPage(page: Page | 'share'): Promise<void> {
  const target = page === 'share' ? SharePreview : page === 'battle' ? null : BY_PAGE[page]
  if (target === null) return Promise.resolve()
  return target.preload().then(
    () => undefined,
    () => undefined,
  )
}

/** 分享链接才会用到的预览页不预取。网络信息是可选提示；不支持时仍允许空闲预取。 */
export function schedulePagePrefetch(current: Page): void {
  function prefetch() {
    const { connection } = navigator as Navigator & {
      connection?: { saveData?: boolean; effectiveType?: string }
    }
    if (document.hidden || connection?.saveData) return
    if (['slow-2g', '2g', '3g'].includes(connection?.effectiveType ?? '')) return
    for (const page of ['learn', 'puzzles', 'review'] as const) {
      if (page !== current) void preloadPage(page)
    }
  }

  if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(prefetch)
  else window.setTimeout(prefetch, 0)
}
