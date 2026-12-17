import { useLayoutEffect, useRef, useState } from 'react'
import type { PersistedSession } from '../../persist/storage'
import {
  positionContentKey,
  positionFromSaved,
  type PositionStorage,
  type SavedPosition,
} from '../../persist/positions'
import type { LearningProgress } from '../../persist/progress'
import type {
  GameRecord,
  GameRecordsStorage,
} from '../../persist/gameRecords'
import { recordContentKey } from '../../persist/recordIdentity'
import {
  MAX_IMPORT_BYTES,
  parseImportText,
  type BackupGameError,
  type BackupPositionError,
  type ImportIssue,
} from '../../persist/transfer/validate'
import {
  GAME_FORMAT_VERSION,
  exportFilename,
  gameContentKey,
  toBackupFile,
  type BackupFile,
  toGamePayload,
  type BackupPosition,
  type BackupPreferences,
  type BackupProgress,
  type BackupSession,
  type GamePayload,
} from '../../persist/transfer/format'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { Panel } from '../../components/ui/Panel'
import { Switch } from '../../components/ui/Switch'
import { cx } from '../../lib/cx'
import { downloadJsonText, toJsonText } from './download'
import { restoreImport, type RestoreOutcome, type SectionOutcome } from '../../persist/transfer/restore'

/**
 * 数据管理依赖的宿主能力。
 *
 * 页面容器注入，组件本身不直接连 IndexedDB / localStorage / Zustand——
 * 这一层在测试里可以替换成假实现，也避免把「导入」写成一条无法单测的
 * 浏览器脚本。
 */
export interface DataManagementServices {
  readonly now: () => number
  readonly loadProgress: () => Promise<LearningProgress>
  readonly loadSession: () => PersistedSession | null
  readonly preferences: () => BackupPreferences
  readonly onMergeProgress: (progress: BackupProgress) => Promise<void>
  readonly captureGuard?: () => (section: 'session' | 'preferences') => boolean
  readonly onSessionSkipped?: () => void
  readonly onRestorePreferences: (preferences: BackupPreferences) => void
  readonly onRestoreSession: (session: BackupSession) => void
}

export interface DataManagementPanelProps {
  readonly storage: GameRecordsStorage
  readonly positions: PositionStorage
  readonly services: DataManagementServices
  /** 导入成功后让棋谱列表重新读盘。 */
  readonly onImported: () => void
  /** 底层存储降级时，导出仍可用，但要说清楚数据来自本次会话。 */
  readonly degraded: boolean
}

type Preview =
  | {
      readonly kind: 'game'
      readonly game: GamePayload
      readonly duplicate: boolean
      readonly warnings: readonly ImportIssue[]
    }
  | {
      readonly kind: 'backup'
      readonly formatVersion: number
      readonly games: readonly GamePayload[]
      readonly gameErrors: readonly BackupGameError[]
      readonly progress: BackupProgress | null
      readonly preferences: BackupPreferences | null
      readonly session: BackupSession | null
      readonly positions: readonly BackupPosition[]
      readonly positionErrors: readonly BackupPositionError[]
      readonly duplicates: number
      readonly positionDuplicates: number
      readonly warnings: readonly ImportIssue[]
    }

function issueSummary(issues: readonly ImportIssue[]): string {
  return issues
    .slice(0, 3)
    .map((issue) => `${issue.path}：${issue.message}`)
    .join('；')
}

function sectionLabel(section: SectionOutcome, verb: '合并' | '恢复'): string {
  switch (section) {
    case 'merged':
      return `${verb}完成`
    case 'restored':
      return '已恢复'
    case 'stale':
      return '页面或本地内容已变化，已跳过'
    case 'skipped':
      return '未选择'
    case 'failed':
      return '失败'
    case 'absent':
      return '文件中没有'
  }
}

function backupPositionOf(record: SavedPosition): BackupPosition {
  const position = positionFromSaved(record)
  return {
    title: record.title === '' ? null : record.title,
    cells: [...position.board],
    nextPlayer: position.nextPlayer,
    provenance: record.provenance,
  }
}

export function DataManagementPanel({
  storage,
  positions,
  services,
  onImported,
  degraded,
}: DataManagementPanelProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const previewSeqRef = useRef(0)
  useLayoutEffect(() => () => { previewSeqRef.current += 1 }, [])
  const [pending, setPending] = useState<Preview | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /*
   * 导出说明与导入结果**互斥**：它们在同一个 `role="status"` 里，而该角色隐含
   * `aria-atomic=true`——两条同时存在时读屏会把旧的那条整段重念一遍
   * （实测「已导出 1 条。已导入 1 条…」）。新事件开始时清掉旧事件，
   * 播报区只保留最后一条。
   */
  const [exportNotice, setExportNoticeText] = useState<string | null>(null)
  // 导出说明是不是一条**警告**（库读不出来、文件不完整）。普通说明是 muted。
  const [exportWarn, setExportWarn] = useState(false)
  const setExportNotice = (text: string | null, warn = false): void => {
    setExportNoticeText(text)
    setExportWarn(text !== null && warn)
  }
  /*
   * 每报一次错换一个 key：同一句错误连报两次（同一个超大文件连选两次）时，
   * `role="alert"` 的文本没变、节点也没换，读屏不会再念——换 key 让它重新挂载。
   */
  const [errorSeq, setErrorSeq] = useState(0)
  const [outcome, setOutcome] = useState<RestoreOutcome | 'duplicate' | null>(null)
  const [withProgress, setWithProgress] = useState(true)
  const [withPreferences, setWithPreferences] = useState(false)
  const [withSession, setWithSession] = useState(false)
  const [withPositions, setWithPositions] = useState(true)

  function fail(message: string): void {
    setError(message)
    setErrorSeq((seq) => seq + 1)
    setOutcome(null)
    setExportNotice(null)
  }

  async function existingKeys(): Promise<Set<string>> {
    const { records } = await storage.list()
    return new Set(records.map((record) => recordContentKey(record)))
  }

  async function openPreview(file: File): Promise<void> {
    const seq = ++previewSeqRef.current
    // 新的文件选择接管预览。即使它解析失败，也不能留下旧请求的「处理中」弹窗。
    setPending(null)
    setBusy(false)
    setError(null)
    setOutcome(null)
    setExportNotice(null)

    if (file.size > MAX_IMPORT_BYTES) {
      fail(`文件超过 ${MAX_IMPORT_BYTES} 字节，拒绝读取`)
      return
    }

    let parsed: ReturnType<typeof parseImportText>
    try {
      const text = await file.text()
      if (seq !== previewSeqRef.current) return
      parsed = parseImportText(text)
    } catch (err) {
      if (seq !== previewSeqRef.current) return
      fail(err instanceof Error ? err.message : String(err))
      return
    }
    if (!parsed.ok) {
      fail(issueSummary(parsed.errors))
      return
    }

    setBusy(true)
    try {
      const keys = await existingKeys()
      if (seq !== previewSeqRef.current) return
      if (parsed.kind === 'game') {
        setPending({
          kind: 'game',
          game: parsed.game,
          duplicate: keys.has(gameContentKey(parsed.game)),
          warnings: parsed.warnings,
        })
      } else {
        let duplicates = 0
        for (const game of parsed.games) {
          const key = gameContentKey(game)
          if (keys.has(key)) duplicates += 1
          else keys.add(key)
        }
        // 局面与棋谱同一口径：库里已有的、文件内彼此重复的都算重复。
        const positionKeys = new Set((await positions.list()).records.map(positionContentKey))
        if (seq !== previewSeqRef.current) return
        let positionDuplicates = 0
        for (const position of parsed.positions) {
          const key = positionContentKey(position)
          if (positionKeys.has(key)) positionDuplicates += 1
          else positionKeys.add(key)
        }
        setPending({
          kind: 'backup',
          formatVersion: parsed.formatVersion,
          games: parsed.games,
          gameErrors: parsed.gameErrors,
          progress: parsed.progress,
          preferences: parsed.preferences,
          session: parsed.session,
          positions: parsed.positions,
          positionErrors: parsed.positionErrors,
          duplicates,
          positionDuplicates,
          warnings: parsed.warnings,
        })
        setWithProgress(parsed.progress !== null)
        setWithPreferences(false)
        setWithSession(false)
        setWithPositions(parsed.positions.length > 0)
      }
    } catch (err) {
      if (seq !== previewSeqRef.current) return
      fail(err instanceof Error ? err.message : String(err))
    } finally {
      if (seq === previewSeqRef.current) setBusy(false)
    }
  }

  async function confirmImport(): Promise<void> {
    if (pending === null || busy) return
    if (pending.kind === 'game' && pending.duplicate) {
      // 「跳过」不是写入授权，预览后其他标签页可能已删掉这一条。
      setPending(null)
      setOutcome('duplicate')
      return
    }
    const request = ++previewSeqRef.current
    const current = services.captureGuard?.()
    setBusy(true)
    setError(null)

    // 恢复策略（不做半恢复、各段独立成败、局面逐条去重）住在 `restoreImport` 里，这里只把预览与开关交给它。
    const result = await restoreImport(
      pending.kind === 'game'
        ? { kind: 'game', game: pending.game }
        : {
            kind: 'backup',
            games: pending.games,
            invalid: pending.gameErrors.length,
            progress: pending.progress,
            preferences: pending.preferences,
            session: pending.session,
            positions: pending.positions,
            positionsInvalid: pending.positionErrors.length,
            include: {
              progress: withProgress,
              preferences: withPreferences,
              session: withSession,
              positions: withPositions,
            },
          },
      {
        records: storage,
        positions,
        canRestore: (section) => {
          const valid = request === previewSeqRef.current && (current?.(section) ?? true)
          if (!valid && section === 'session') services.onSessionSkipped?.()
          return valid
        },
        mergeProgress: (progress) => services.onMergeProgress(progress),
        restorePreferences: (preferences) => services.onRestorePreferences(preferences),
        restoreSession: (session) => services.onRestoreSession(session),
        now: services.now,
      },
    )

    if (request !== previewSeqRef.current) return
    setPending(null)
    if (!result.ok) {
      fail(result.error)
      setBusy(false)
      return
    }
    // 导入结果是播报区里最新的一条；导出说明若还留着，会一起被整段重念。
    setExportNotice(null)
    setOutcome(result.outcome)
    setBusy(false)
    onImported()
  }

  function exportableGames(
    records: readonly GameRecord[],
    skipped: number,
  ): { games: GamePayload[]; dropped: number } {
    const games: GamePayload[] = []
    let dropped = skipped
    for (const record of records) {
      try {
        games.push(toGamePayload(record))
      } catch {
        dropped += 1
      }
    }
    return { games, dropped }
  }

  /**
   * 导出前自检：**本程序导不回来的文件不下载。**
   *
   * 导入有上限（局数、总手数、局面数、文件大小……），导出原先不查——大库用户拿到
   * 的是一份「成功」却恢复不了的备份，而他可能正拿它当清数据前的保险。
   * 直接拿导入解析器量**将要下载的那份文本**：口径与导入逐字一致，不必在两处各抄一遍上限。
   * 解析器有「接近 10 MiB 不卡死」的用例钉着，导出本来就要整份序列化，多一次解析是同量级开销。
   */
  function downloadIfRestorable(filename: string, file: BackupFile): boolean {
    const text = toJsonText(file)
    const check = parseImportText(text)
    if (!check.ok) {
      fail(
        `这份文件超出了导入上限，本程序导不回来，所以没有下载：${check.errors
          .map((issue) => issue.message)
          .join('；')}。请先删掉一部分棋谱或局面再导出。`,
      )
      return false
    }
    /*
     * 整体 ok 还不够：可选段（进度 / 偏好 / 会话）校验不过时解析器只是「跳过、记一条告警」，
     * 单局 / 单个局面坏了也只是不导入那一条。导出的东西每一条都必须原样导得回来——
     * 少一段、少一局都是这份备份在悄悄缩水（分支来源键超长那次就是会话段被跳过）。
     */
    const lost: string[] = []
    if (check.kind === 'backup') {
      if (check.games.length !== file.games.length) lost.push(`${file.games.length - check.games.length} 局棋谱`)
      if (check.positions.length !== (file.positions?.length ?? 0)) lost.push('部分局面')
      if (file.progress !== undefined && check.progress === null) lost.push('学习进度段')
      if (file.preferences !== undefined && check.preferences === null) lost.push('显示偏好段')
      if (file.session !== undefined && file.session !== null && check.session === null) lost.push('进行中的对局（会话段）')
    }
    if (lost.length > 0) {
      fail(`这份文件导回来会丢掉${lost.join('、')}，所以没有下载。这是本程序的缺陷，请反馈。`)
      return false
    }
    downloadJsonText(filename, text)
    return true
  }

  async function exportGames(): Promise<void> {
    setError(null)
    setExportNotice(null)
    setOutcome(null)
    try {
      const { records, skipped, degraded: recordsDegraded, libraryUnreadable = false } = await storage.list()
      /*
       * 降级**不拒绝导出**：列表里已经是能拿到的全部记录（库读不出来时是内存里那几条，
       * 补写失败时是库里的加上内存里的）。拒绝只会让用户拿不到这些数据，而它们恰恰
       * 是关掉页面就没了的那部分；配额满时更糟——正需要先导出去腾空间。
       *
       * 但「库读不出来」要单独说清（2026-11-30）：这时列表里**没有**库里原有的棋谱。
       * 一条都没有时不能说「库是空的」（那是假话，库只是读不到）；有几条时导出它们，
       * 并用警告写明这份文件不含库里原有的。
       */
      const { games, dropped } = exportableGames(records, skipped)
      if (games.length === 0) {
        fail(
          libraryUnreadable
            ? '现在读不到棋谱库（存储暂时不可用），没有可导出的内容。库里原有的棋谱不受影响，请稍后重试'
            : dropped > 0
              ? `没有可导出的完整棋谱；已跳过 ${dropped} 条损坏/未结束记录`
              : '棋谱库是空的，没有可导出的棋谱',
        )
        return
      }
      if (!downloadIfRestorable(exportFilename('games', services.now), toBackupFile({ games }))) return
      const skippedNote = dropped > 0 ? `，跳过 ${dropped} 条损坏/未结束记录` : ''
      if (libraryUnreadable) {
        setExportNotice(
          `已导出 ${games.length} 条${skippedNote}。只含本次会话里的记录：库里原有的棋谱现在读不到，不在这份文件里。`,
          true,
        )
        return
      }
      setExportNotice(
        `已导出 ${games.length} 条${recordsDegraded ? '（含只在本次会话里的记录，请尽快另存）' : ''}${skippedNote}。`,
      )
    } catch (err) {
      fail(err instanceof Error ? err.message : String(err))
    }
  }

  async function exportBackup(): Promise<void> {
    setError(null)
    setExportNotice(null)
    setOutcome(null)
    try {
      const {
        records,
        skipped,
        degraded: recordsDegraded,
        libraryUnreadable: recordsUnreadable = false,
      } = await storage.list()
      const progress = await services.loadProgress()
      const session = services.loadSession()
      const positionList = await positions.list()
      /*
       * 同上面导出的口径：降级不拒绝，导出手上有的全部，并在说明里逐个点明哪一段
       * 只含本次会话里的内容。备份里各段的形状不变，导入侧照常处理。
       *
       * 库读不出来时（所有者裁定，2026-11-30）：照常导出——里面还有进度、偏好、当前对局
       * 与本次会话里的记录——但用**警告**写明它不含库里原有的棋谱 / 局面，别拿它当完整备份。
       * 文件本身分不出「空」与「读不出来」，所以这句话不能省。
       */
      const { games, dropped } = exportableGames(records, skipped)
      const backup = toBackupFile({
        games,
        progress,
        preferences: services.preferences(),
        session,
        positions: positionList.records.map(backupPositionOf),
      })
      if (!downloadIfRestorable(exportFilename('backup', services.now), backup)) return
      const positionsUnreadable = positionList.libraryUnreadable ?? false
      const skippedPositions = positionList.skipped ?? 0
      const missingPositions = skippedPositions > 0 ? `；跳过 ${skippedPositions} 个损坏局面，请勿清除本地数据` : ''
      const summary = `已导出 ${games.length} 条棋谱、${positionList.records.length} 个局面${missingPositions}${dropped > 0 ? `；跳过 ${dropped} 条损坏/未结束记录` : ''}`
      const unreadable = [recordsUnreadable ? '棋谱库' : null, positionsUnreadable ? '局面库' : null].filter(
        (name): name is string => name !== null,
      )
      if (unreadable.length > 0) {
        const missing = [recordsUnreadable ? '棋谱' : null, positionsUnreadable ? '局面' : null]
          .filter((name): name is string => name !== null)
          .join('与')
        setExportNotice(
          `${summary}。现在读不到${unreadable.join('与')}：这份备份不含库里原有的${missing}，不要拿它当完整备份，请稍后再备份一次。`,
          true,
        )
        return
      }
      // 只在那一段真有记录时才说「含会话记录」：0 个局面却说「局面含……」是自相矛盾。
      const sessionNotes = [
        recordsDegraded && games.length > 0 ? '棋谱含只在本次会话里的记录' : null,
        positionList.degraded && positionList.records.length > 0 ? '局面含只在本次会话里的记录' : null,
      ].filter((note): note is string => note !== null)
      setExportNotice(
        `${summary}${sessionNotes.length > 0 ? `（${sessionNotes.join('；')}，请尽快另存）` : ''}。`,
        skippedPositions > 0,
      )
    } catch (err) {
      fail(err instanceof Error ? err.message : String(err))
    }
  }

  const invalidSection = (code: 'bad_progress' | 'bad_preferences' | 'bad_session'): boolean =>
    pending?.kind === 'backup' && pending.warnings.some((warning) => warning.code === code)
  const previewImportable =
    pending === null
      ? 0
      : pending.kind === 'game'
        ? pending.duplicate
          ? 0
          : 1
        : pending.games.length - pending.duplicates
  const canImport =
    pending !== null &&
    (pending.kind === 'game' ||
      previewImportable > 0 ||
      (pending.kind === 'backup' &&
        ((withProgress && pending.progress !== null) ||
          (withPreferences && pending.preferences !== null) ||
          (withSession && pending.session !== null) ||
          (withPositions && pending.positions.length > 0))))

  return (
    // `flex gap` 而不是 `space-y`：末尾的播报区常驻，空着时靠 `empty:absolute` 退出排版；
    // `space-y` 按选择器给「非末位」加边距，空节点也会让面板底部多出一截空白。
    <Panel title="数据管理" bodyClassName="flex flex-col gap-3">
      <p className="text-xs text-faint">
        数据只保存在本机浏览器。换设备或清缓存前，先导出完整备份；导入只做合并，
        不会删除现有棋谱。
      </p>
      <p data-testid="backup-scope" className="text-xs text-faint">
        完整备份包含棋谱、学习进度、显示偏好、上次会话和自定义局面。
      </p>

      <div className="flex flex-wrap gap-2">
        <Button onClick={() => void exportGames()}>
          导出全部棋谱
        </Button>
        <Button onClick={() => void exportBackup()}>
          完整备份
        </Button>
        <Button variant="primary" onClick={() => inputRef.current?.click()}>
          导入文件
        </Button>
        <input
          ref={inputRef}
          type="file"
          accept=".json,application/json"
          data-testid="import-file"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file !== undefined) void openPreview(file)
          }}
        />
      </div>

      {degraded && (
        <p data-testid="data-degraded" className="text-xs text-warn">
          存储暂时不可用：有些数据只在本次会话里。导出会包含它们，请尽快另存。
        </p>
      )}

      {error !== null && (
        <p key={errorSeq} role="alert" data-testid="import-error" className="text-xs text-danger">
          {error}
        </p>
      )}

      {/*
        导出说明与导入结果共用一个**常驻**播报区，只换里面的内容：
        `role="status"` 随内容一起挂载时部分读屏不播报（`FeedbackBanner` 的约定）。
      */}
      <div role="status" data-testid="data-status" className="flex flex-col gap-3 empty:absolute">
        {exportNotice !== null && (
          <p data-testid="export-notice" className={cx('text-xs', exportWarn ? 'text-warn' : 'text-muted')}>
            {exportNotice}
          </p>
        )}

        {outcome === 'duplicate' && (
          <p data-testid="import-result" className="text-xs text-muted">已导入 0 条，跳过重复 1 条。</p>
        )}
        {outcome !== null && outcome !== 'duplicate' && (
          <div
            data-testid="import-result"
            className="rounded-lg bg-surface-2 px-3 py-2 text-xs text-muted"
          >
            <p className="font-medium text-fg">
              已导入 {outcome.imported} 条，跳过重复 {outcome.duplicates} 条
              {outcome.invalid > 0 ? `，无效 ${outcome.invalid} 条` : ''}。
            </p>
            {outcome.progress !== 'absent' && (
              <p>学习/残局进度：{sectionLabel(outcome.progress, '合并')}</p>
            )}
            {outcome.preferences !== 'absent' && (
              <p>显示偏好：{outcome.preferences === 'restored' ? '已恢复' : sectionLabel(outcome.preferences, '恢复')}</p>
            )}
            {outcome.session !== 'absent' && (
              <p>当前对局会话：{outcome.session === 'restored' ? '已恢复' : sectionLabel(outcome.session, '恢复')}</p>
            )}
            {(outcome.positionsImported > 0 ||
              outcome.positionsDuplicates > 0 ||
              outcome.positionsFailed > 0 ||
              outcome.positionsInvalid > 0) && (
              <p>
                自定义局面：导入 {outcome.positionsImported} 个，跳过重复 {outcome.positionsDuplicates} 个
                {outcome.positionsInvalid > 0 ? `，无效 ${outcome.positionsInvalid} 个` : ''}
                {outcome.positionsFailed > 0 ? `，失败 ${outcome.positionsFailed} 个` : ''}
                {outcome.positionsMemory > 0 ? `，其中 ${outcome.positionsMemory} 个仅本次会话可用` : ''}
              </p>
            )}
            {outcome.storage === 'memory' && (
              <p className="mt-1 text-warn">
                这次只写进了内存兜底：本次会话可用，刷新后可能丢失。
              </p>
            )}
            {outcome.storage === 'failed' && (
              <p className="mt-1 text-danger">
                没有写入任何棋谱：浏览器存储不可用或事务失败；旧数据未变。
              </p>
            )}
          </div>
        )}
      </div>

      <Modal
        open={pending !== null}
        title="导入预览"
        onClose={() => {
          if (!busy) setPending(null)
        }}
        footer={
          <>
            <Button block disabled={busy} onClick={() => setPending(null)}>
              取消
            </Button>
            <Button
              block
              variant="primary"
              disabled={busy || !canImport}
              onClick={() => void confirmImport()}
            >
              {busy ? '处理中…' : pending?.kind === 'game' && pending.duplicate ? '跳过重复' : '确认导入'}
            </Button>
          </>
        }
      >
        {pending !== null && (
          <div className="space-y-3 text-sm">
            <p className="text-xs text-faint">
              本阶段只提供<strong>合并</strong>，不提供替换；导入不会删除任何现有棋谱。
            </p>

            {pending.kind === 'game' ? (
              <div data-testid="import-preview">
                <p className="text-xs text-faint">
                  格式：gomoku-lab.game v{GAME_FORMAT_VERSION}
                </p>
                <p>
                  单盘棋谱 · {pending.game.moves.length} 手 ·{' '}
                  {pending.game.mode === 'pve' ? '人机' : '双人'} ·{' '}
                  {pending.game.ending.type === 'resign' ? '认输' : pending.game.ending.type === 'draw' ? '和棋' : '五连'}
                </p>
                {pending.duplicate && (
                  <p className="mt-1 text-warn">这条棋谱已经在库里，导入时会跳过。</p>
                )}
              </div>
            ) : (
              <div data-testid="import-preview" className="space-y-1">
                <p>备份格式版本：{pending.formatVersion}</p>
                <p>
                  棋谱 {pending.games.length + pending.gameErrors.length} 条：可导入{' '}
                  {pending.games.length - pending.duplicates} 条，重复 {pending.duplicates} 条，
                  无效 {pending.gameErrors.length} 条。
                </p>
                <p>
                  自定义局面 {pending.positions.length + pending.positionErrors.length} 个：可导入{' '}
                  {pending.positions.length - pending.positionDuplicates} 个，重复 {pending.positionDuplicates}{' '}
                  个，无效 {pending.positionErrors.length} 个。
                </p>
                {pending.positionErrors.slice(0, 3).map((entry) => (
                  <p key={entry.index} className="text-warn">
                    第 {entry.index + 1} 个局面：{issueSummary(entry.errors)}
                  </p>
                ))}
                {pending.gameErrors.slice(0, 3).map((entry) => (
                  <p key={entry.index} className="text-warn">
                    第 {entry.index + 1} 条：{issueSummary(entry.errors)}
                  </p>
                ))}
              </div>
            )}

            {pending.kind === 'backup' && (
              <div className="space-y-2 border-t border-border pt-2">
                <p className="text-xs text-muted">
                  将写入：棋谱库；进度 / 偏好 / 会话按下列选择处理。
                </p>
                <p className="text-xs font-medium text-muted">可选的恢复内容</p>
                {pending.progress !== null ? (
                  <Switch
                    disabled={busy}
                    checked={withProgress}
                    onChange={setWithProgress}
                    label="合并学习与残局进度"
                    description="只添加完成项，不删除本地记录"
                  />
                ) : invalidSection('bad_progress') ? (
                  <p className="text-xs text-danger">学习进度段无效，已跳过。</p>
                ) : (
                  <p className="text-xs text-faint">文件中没有学习进度。</p>
                )}
                {pending.preferences !== null ? (
                  <Switch
                    disabled={busy}
                    checked={withPreferences}
                    onChange={setWithPreferences}
                    label="恢复显示偏好"
                    description="主题、坐标与音效；默认不改本地设置"
                  />
                ) : invalidSection('bad_preferences') ? (
                  <p className="text-xs text-danger">显示偏好段无效，已跳过。</p>
                ) : (
                  <p className="text-xs text-faint">文件中没有显示偏好。</p>
                )}
                {pending.session !== null ? (
                  <Switch
                    disabled={busy}
                    checked={withSession}
                    onChange={setWithSession}
                    label="恢复上次对局会话"
                    description="会替换当前保存的对局（可能已结束）；默认关闭"
                  />
                ) : invalidSection('bad_session') ? (
                  <p className="text-xs text-danger">对局会话段无效，已跳过。</p>
                ) : (
                  <p className="text-xs text-faint">文件中没有对局会话。</p>
                )}
                {pending.positions.length > 0 ? (
                  <Switch
                    disabled={busy}
                    checked={withPositions}
                    onChange={setWithPositions}
                    label="导入自定义局面"
                    description="按盘面/下一手/已知手顺去重，不删除现有局面"
                  />
                ) : pending.positionErrors.length > 0 ? (
                  <p className="text-xs text-danger">自定义局面全部无效，已跳过。</p>
                ) : (
                  <p className="text-xs text-faint">文件中没有自定义局面。</p>
                )}
              </div>
            )}

            {pending.warnings.length > 0 && (
              <p className="text-xs text-faint">
                有 {pending.warnings.length} 条警告（未知字段或无效可选段），已忽略；不会按猜测解释。
              </p>
            )}
          </div>
        )}
      </Modal>
    </Panel>
  )
}
