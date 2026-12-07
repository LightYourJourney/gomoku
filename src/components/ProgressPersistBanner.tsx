import { cx } from '../lib/cx'
import { Button } from './ui/Button'

export const PROGRESS_PERSIST_FAILED_TEXT = '学习进度未能保存到本机，刷新后可能丢失。'

export interface ProgressPersistBannerProps {
  readonly failed: boolean
  readonly onRetry: (source?: HTMLElement) => void
  /** 重试正在写：提示条留着（卸载会让焦点掉到 body、失败后 alert 再念一遍），按钮说明正在重试。 */
  readonly retrying?: boolean
  /** 宽屏下与别的提示同时出现时，文字只留一行（顶栏不能被撑高）。 */
  readonly clamp?: boolean
}

/**
 * 学习进度落盘失败时的全局提示；成功或重试成功后由调用方卸载。
 *
 * 配色走 `danger-soft` 映射、「重试」走 `ghost` 档（DESIGN_SYSTEM §2.2 / §6.1）——
 * 与其它错误条里的「重试」同一套反馈，不手写一颗没有 hover/active 的裸按钮。
 *
 * 它住在顶栏里（`AppHeader` 的 `HeaderNotices`）：窄屏另起一整行、宽屏落进顶栏那一行的空闲处。
 * 外观与偏好写入失败那条同一串 class（`AppHeader.tsx` 的 `NOTICE_CLASS`；本文件在 `components/`，
 * 不能反向 import，改一处要一起改）。
 */
export function ProgressPersistBanner({ failed, onRetry, retrying = false, clamp = false }: ProgressPersistBannerProps) {
  if (!failed) return null
  return (
    // 不设 `role="alert"`：这条随每页的顶栏重建，换页就会把同一句再念一遍。播报由
    // `App` 里常驻页面之外的 `NoticeAnnouncer` 负责（2026-12-01 审查）。
    <div
      data-testid="progress-persist-error"
      className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-danger-soft px-3 py-2 text-xs text-danger wide-layout:flex-nowrap wide-layout:py-0"
    >
      <span
        title={clamp ? PROGRESS_PERSIST_FAILED_TEXT : undefined}
        className={cx('wide-layout:min-w-0', clamp ? 'wide-layout:line-clamp-1' : 'wide-layout:line-clamp-2')}
      >
        {PROGRESS_PERSIST_FAILED_TEXT}
      </span>
      {/* `aria-disabled` 而不是 `disabled`：原生禁用的那一刻焦点会掉到 body（与「求提示」同一做法）。 */}
      <Button
        variant="ghost"
        size="sm"
        aria-disabled={retrying || undefined}
        onClick={(event) => {
          if (!retrying) onRetry(event.currentTarget)
        }}
        className="shrink-0 aria-disabled:cursor-not-allowed aria-disabled:opacity-40"
      >
        {retrying ? '正在重试…' : '重试'}
      </Button>
    </div>
  )
}
