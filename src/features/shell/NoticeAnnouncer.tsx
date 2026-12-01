import { PROGRESS_PERSIST_FAILED_TEXT } from '../../components/ProgressPersistBanner'
import { useSettingsStore } from '../../store/settingsStore'
import { useGameStore } from '../../store/useGameStore'
import { PREFS_FAILED_TEXT, SESSION_SAVE_FAILED_TEXT, sessionRestoreFailedText, useProgressFailedNotice } from './notices'

/**
 * 全站失败提示的**读屏播报**（偏好、学习进度、对局存档的两条）。由 `App` 渲染在按页面重建的
 * `PageBoundary` 之外。对局存档的两条原先是对战页棋盘列里的 `role="alert"`，每回一次对战页
 * 重念一遍（2026-12-01 第六次审查，裁定 30 挪进顶栏、播报挪到这里）。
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
  const sessionError = useGameStore((state) => state.sessionError)
  const sessionSaveFailed = useGameStore((state) => state.sessionSaveFailed)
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
      {sessionError !== null && (
        <p role="alert" data-testid="session-restore-announcer" className="sr-only">
          {sessionRestoreFailedText(sessionError)}
        </p>
      )}
      {sessionSaveFailed && (
        <p role="alert" data-testid="session-save-announcer" className="sr-only">
          {SESSION_SAVE_FAILED_TEXT}
        </p>
      )}
    </>
  )
}
