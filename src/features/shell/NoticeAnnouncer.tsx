import { PROGRESS_PERSIST_FAILED_TEXT } from '../../components/ProgressPersistBanner'
import { useSettingsStore } from '../../store/settingsStore'
import { PREFS_FAILED_TEXT, useProgressFailedNotice } from './notices'

/**
 * 两条全站失败提示的**读屏播报**。由 `App` 渲染在按页面重建的 `PageBoundary` 之外。
 *
 * 看得见的提示条住在每一页自己的顶栏里（`AppHeader` 的 `HeaderNotices`），换页就重建；
 * live region 若也长在那里，每换一页（复盘页列表 ↔ 棋谱也算）节点重新插入，
 * 读屏就把同一句失败再念一遍（2026-12-01 审查，所有者裁定修）。播报挪到这里，只在
 * 失败出现时念一次。
 *
 * 只在失败时才渲染（不常驻）：对局界面平时只有棋盘播报区一个 live region
 * （`e2e/a11y.spec.ts` 与 `e2e/variations.spec.ts` 守着），常驻的空节点会多出一个。
 */
export function NoticeAnnouncer() {
  const prefsFailed = useSettingsStore((state) => state.persistFailed)
  const progressFailed = useProgressFailedNotice()
  return (
    <>
      {prefsFailed && (
        <p role="status" data-testid="prefs-save-failed-announcer" className="sr-only">
          {PREFS_FAILED_TEXT}
        </p>
      )}
      {progressFailed && (
        <p role="alert" data-testid="progress-persist-announcer" className="sr-only">
          {PROGRESS_PERSIST_FAILED_TEXT}
        </p>
      )}
    </>
  )
}
