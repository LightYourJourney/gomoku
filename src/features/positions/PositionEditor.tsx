import { useEffect, useRef, useState } from 'react'
import { useStore } from 'zustand'
import type { AiEngine } from '../../ai/engine'
import { ENGINE_VERSION } from '../../ai/version'
import { AVAILABLE_DIFFICULTIES, DIFFICULTY_LABELS, DIFFICULTY_PARAMS, isDifficulty } from '../../ai/difficulty'
import type { GameRecord, GameRecordsStorage } from '../../persist/gameRecords'
import type { PositionStorage, SavedPosition } from '../../persist/positions'
import { inputFromPosition, positionFromSaved } from '../../persist/positions'
import { analyzePosition, positionFromReplay, type EditTool } from '../../core/position'
import { CONFIDENCE_LABELS, FALLBACK_WARNING } from '../../lib/confidence-labels'
import { formatPoint } from '../../lib/coords'
import { cx } from '../../lib/cx'
import { createEditorStore } from '../../store/editorStore'
import { useSettingsStore } from '../../store/settingsStore'
import { useFocusHandoff } from '../../components/ui/useFocusHandoff'
import { Board } from '../../components/board/Board'
import { BoardStage } from '../../components/board/BoardStage'
import { Button } from '../../components/ui/Button'
import { Panel } from '../../components/ui/Panel'
import { PageShell, SIDE_PANEL_CLASS } from '../shell/PageShell'
import { downloadJson } from '../review/download'
import { resultLabel, timeLabel } from '../review/recordLabels'
import { exportFilename } from '../../persist/transfer/format'
import { parsePositionText, toPositionFile } from '../../persist/transfer/position'
import { MAX_IMPORT_BYTES } from '../../persist/transfer/validate'
import { ShareLinkDialog } from '../sharing/ShareLinkDialog'
import { formatLocalMinute } from '../../lib/time-format'
import type { ShareLinkResult } from '../../sharing/link'
import { createPositionShare, shareLink } from '../../sharing/link'

export interface PositionEditorProps {
  readonly engine: AiEngine
  readonly records: GameRecordsStorage
  readonly positions: PositionStorage
  readonly onExit: () => void
  readonly now?: () => number
}

const TOOLS: readonly { value: EditTool; label: string }[] = [
  { value: 'black', label: '黑棋' },
  { value: 'white', label: '白棋' },
  { value: 'erase', label: '擦除' },
]

function recordLabel(record: GameRecord): string {
  return `${resultLabel(record)} · ${timeLabel(record)} · ${record.moves.length} 手`
}

/** 旧 v1 局面没有时间；不要用 1970 年假装知道。 */
function savedAtLabel(record: SavedPosition): string {
  if (record.updatedAt === null) return '时间未知（旧记录）'
  return formatLocalMinute(record.updatedAt) ?? '时间未知（无效时间）'
}

export function PositionEditor({
  engine,
  records,
  positions,
  onExit,
  now = Date.now,
}: PositionEditorProps) {
  const [editor] = useState(() => createEditorStore(engine))
  const state = useStore(editor)
  const showCoords = useSettingsStore((settings) => settings.showCoords)

  const [recordsList, setRecordsList] = useState<readonly GameRecord[]>([])
  const [saved, setSaved] = useState<readonly SavedPosition[]>([])
  const [positionsDegraded, setPositionsDegraded] = useState(false)
  const [savedId, setSavedId] = useState<number | null>(null)
  /*
    下拉框里**选中但还没打开**的那一条（option 的 value）；null 表示跟着 `savedId` 走。
    下拉框只记录所选，点「打开」才覆盖盘面：`onChange` 直接载入的话，键盘方向键
    会逐条触发 change、把当前盘面一条条盖掉，而编辑器的撤销撤不回「打开」。
    凡是改 `savedId` 的路径都把它清回 null，下拉框于是重新显示当前打开的那一条。
  */
  const [picked, setPicked] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [saving, setSaving] = useState(false)
  const [deletingId, setDeletingId] = useState<number | null>(null)
  const [shareOpen, setShareOpen] = useState(false)
  const [title, setTitle] = useState('未命名局面')
  const [recordSeq, setRecordSeq] = useState('')
  const [ply, setPly] = useState('0')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const listReqId = useRef(0)
  const importSeqRef = useRef(0)
  const saveBlocked = saving || (savedId !== null && deletingId === savedId)
  const deleteBlocked = saving || deletingId !== null
  /*
    「当前打开的是哪一条」换过几次（打开、载入棋谱、导入文件、删除）。保存在飞时换了，
    保存回来就不能再把选择与标题写回保存前那一条：棋盘已经是别的局面，下一次保存会盖到旧那条上。
  */
  const selectionEpoch = useRef(0)
  /*
    删除确认块里的「确认删除」「取消」按下去会被卸载（删成功时整块都没了），
    焦点没人接就掉到 `<body>`。取消 → 回到「删除」那颗；删成功 → 下拉框（常驻，下一步多半是另选一条）。
  */
  const deleteButtonRef = useRef<HTMLButtonElement>(null)
  const savedSelectRef = useRef<HTMLSelectElement>(null)
  const undoRef = useRef<HTMLButtonElement>(null)
  const redoRef = useRef<HTMLButtonElement>(null)
  // 撤销/重做走到头时按钮被禁用：按下的那一刻就失效，焦点没人接会掉到 body。
  const handoff = useFocusHandoff()

  // 离开编辑器时放弃在飞的分析：它在只读 Worker 上，留着会挡住之后的提示。
  useEffect(() => () => editor.getState().abandonAnalysis(), [editor])

  async function refreshSaved(): Promise<readonly SavedPosition[]> {
    const reqId = ++listReqId.current
    const list = await positions.list()
    if (reqId === listReqId.current) {
      setSaved(list.records)
      setPositionsDegraded(list.degraded)
    }
    return list.records
  }

  useEffect(() => {
    let alive = true
    const reqId = ++listReqId.current
    void records.list().then((result) => {
      if (alive) setRecordsList(result.records)
    })
    void positions.list().then((result) => {
      if (alive && reqId === listReqId.current) {
        setSaved(result.records)
        setPositionsDegraded(result.degraded)
      }
    })
    return () => {
      alive = false
    }
  }, [records, positions])

  const report = analyzePosition(state.position, state.provenance?.firstPlayer)
  const selectedSaved = saved.find((entry) => entry.id === savedId) ?? null
  const pickedValue = picked ?? (savedId === null ? '' : String(savedId))
  const pickedRecord = saved.find((entry) => String(entry.id) === pickedValue)
  const analysis = state.analysis
  const shownDifficulty = analysis.difficulty ?? state.difficulty
  const candidates = analysis.status === 'done' ? (analysis.response?.candidates ?? []) : []
  const marks = candidates.map((candidate, index) => ({
    point: candidate.move,
    label: String(index + 1),
  }))
  // 失败不在这里念：下面那条错误本身是 `alert`。
  const announcement = (() => {
    if (analysis.status !== 'done' || analysis.response === null) return ''
    const first = candidates[0]?.move ?? analysis.response.move
    const head = first === null ? '没有可下的点' : `首选点 ${formatPoint(first)}`
    return `分析完成：${head}，结论 ${CONFIDENCE_LABELS[analysis.response.confidence]}。`
  })()

  function flash(message: string): void {
    setNotice(message)
    setError(null)
  }

  function fail(message: string): void {
    setError(message)
    setNotice(null)
  }

  function loadSaved(record: SavedPosition): void {
    editor.getState().load(positionFromSaved(record), record.provenance)
    selectionEpoch.current += 1
    setSavedId(record.id)
    setPicked(null)
    setTitle(record.title)
    setConfirmDelete(false)
    flash(`已打开「${record.title}」`)
  }

  function loadRecordPly(): void {
    const record = recordsList.find((entry) => String(entry.seq) === recordSeq)
    if (record === undefined) {
      fail('先选择一局棋谱')
      return
    }
    const n = Number(ply)
    if (ply.trim() === '' || !Number.isInteger(n) || n < 0 || n > record.moves.length) {
      fail(`手数必须在 0–${record.moves.length} 之间`)
      return
    }
    const loaded = positionFromReplay(record.moves, record.firstPlayer, n)
    editor.getState().load(loaded.position, loaded.provenance)
    selectionEpoch.current += 1
    setSavedId(null)
    setPicked(null)
    setConfirmDelete(false)
    setTitle(`棋谱 #${record.seq} 第 ${n} 手`)
    flash(`已载入棋谱 #${record.seq} 第 ${n} 手`)
  }

  /** `targetId` 为 null 是新建（首次保存与「另存为新局面」），否则覆盖那一条。 */
  async function save(targetId: number | null): Promise<void> {
    if (saveBlocked) return
    setSaving(true)
    const epoch = selectionEpoch.current
    const typed = title
    const clean = title.trim() === '' ? '未命名局面' : title.trim()
    const input = inputFromPosition(state.position, clean, state.provenance)
    const stamp = now()
    let result
    try {
      result = await positions.save(input, targetId, () => stamp)
    } catch (err) {
      if (selectionEpoch.current === epoch) setConfirmDelete(false)
      fail(`保存失败：${err instanceof Error ? err.message : String(err)}`)
      setSaving(false)
      return
    }
    const stillOpen = (): boolean => selectionEpoch.current === epoch
    /*
      新建时撞上同一盘面（内容键相同）：存储层什么都不写、原样还回已有的那条——
      认法是它的名称或保存时间不是这次传进去的。这时不能说「已保存」，也不拿它的名称改写名称框。
      覆盖时撞上别的记录走的是上面的报错，不到这里。
    */
    const duplicate =
      targetId === null && (result.record.updatedAt !== stamp || result.record.title !== input.title)
    if (stillOpen()) {
      setSavedId(result.record.id)
      setPicked(null)
      setConfirmDelete(false)
      // 保存在飞时用户又改了名称：留着刚输入的，不拿保存结果冲掉。
      if (!duplicate) setTitle((current) => (current === typed ? result.record.title : current))
    }
    try {
      const refreshed = await refreshSaved()
      /*
       * 刚才那条可能已经补写回库、换了号（库不可用期间保存的只进了内存兜底，号是兜底号；
       * 这次列表顺带把它补写进库，拿到库里的新号）。按内容键把选择改到列表里那条上——
       * 内容键在补写前后不变，且在库里唯一。不改的话「最近保存」与删除区块按号找不到它。
       */
      const canonical = refreshed.find((entry) => entry.contentKey === result.record.contentKey)
      if (canonical !== undefined && stillOpen()) setSavedId(canonical.id)
    } catch {
      // 保存已经成功；列表刷新失败不该把结果改写成“保存失败”。
    }
    if (duplicate) {
      const kept = `同一盘面已存为「${result.record.title}」，没有重复保存`
      flash(result.persisted ? kept : `${kept}；它只在内存兜底里，刷新后可能丢失`)
    } else {
      flash(
        result.persisted
          ? `已保存「${result.record.title}」`
          : '只写进了内存兜底：本次会话可用，刷新后可能丢失',
      )
    }
    setSaving(false)
  }

  async function deleteSaved(): Promise<void> {
    if (savedId === null || deleteBlocked) return
    if (!confirmDelete) {
      setConfirmDelete(true)
      return
    }
    const targetId = savedId
    const target = selectedSaved
    // 删除在飞时可能打开了别的局面：回来后只刷新列表，不清掉新打开的那条（2026-12-01 第六次审查）。
    const epoch = selectionEpoch.current
    const name = target?.title ?? '局面'
    setDeletingId(targetId)
    try {
      let result
      try {
        result = await positions.delete(targetId)
      } catch (err) {
        if (selectionEpoch.current === epoch) setConfirmDelete(false)
        fail(`删除「${name}」失败：${err instanceof Error ? err.message : String(err)}`)
        return
      }
      if (!result.deleted) {
        // 不能把当前选择清掉：记录可能仍在库里，刷新列表会把它藏起来。
        if (selectionEpoch.current === epoch) setConfirmDelete(false)
        fail(`删除「${name}」失败：局面库不可用，记录可能仍在`)
        return
      }
      try {
        await refreshSaved()
      } catch {
        // 删除已成功；列表刷新失败不改写删除结果。
      }
      const stillOpen = selectionEpoch.current === epoch
      if (stillOpen) {
        selectionEpoch.current += 1
        setSavedId(null)
        setPicked(null)
        setConfirmDelete(false)
        // 下拉框常驻，此刻就在 DOM 里，可以直接聚焦
        savedSelectRef.current?.focus()
      }
      if (result.persisted) {
        flash(`已删除「${name}」`)
      } else {
        flash(`只删了本次会话的「${name}」：刷新后可能仍在`)
      }
    } finally {
      setDeletingId(null)
    }
  }

  function sharePosition(): ShareLinkResult {
    return shareLink(
      createPositionShare(
        state.position,
        title.trim() || '未命名局面',
        state.provenance,
      ),
      // 应用根，不是当前地址（`/review/editor`）：分享链接只认 `#share=`。
      { origin: window.location.origin, pathname: import.meta.env.BASE_URL },
    )
  }

  function exportPosition(): void {
    try {
      downloadJson(
        exportFilename('position', now),
        toPositionFile(state.position, title.trim() || null, state.provenance),
      )
      flash('局面文件已导出')
    } catch (err) {
      fail(err instanceof Error ? err.message : String(err))
    }
  }

  async function importPosition(file: File): Promise<void> {
    if (file.size > MAX_IMPORT_BYTES) {
      fail(`文件超过 ${MAX_IMPORT_BYTES} 字节，拒绝读取`)
      return
    }
    const importSeq = ++importSeqRef.current
    const startEpoch = selectionEpoch.current
    try {
      const text = await file.text()
      if (importSeq !== importSeqRef.current || selectionEpoch.current !== startEpoch) return
      const parsed = parsePositionText(text)
      if (!parsed.ok) {
        fail(parsed.errors.map((issue) => `${issue.path}：${issue.message}`).join('；'))
        return
      }
      editor.getState().load(parsed.position, parsed.provenance)
      selectionEpoch.current += 1
      setSavedId(null)
      setPicked(null)
      setConfirmDelete(false)
      setTitle(parsed.title ?? '导入的局面')
      flash('局面文件已导入')
    } catch (err) {
      if (importSeq !== importSeqRef.current || selectionEpoch.current !== startEpoch) return
      fail(err instanceof Error ? err.message : String(err))
    }
  }

  const nextPlayerLabel = state.position.nextPlayer === 1 ? '黑棋' : '白棋'

  return (
    <PageShell
      key="position-editor"
      variant="flush"
      toolbar={
        <div className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-2">
          <Button onClick={onExit}>← 棋谱列表</Button>
          <h1 className="truncate text-xl font-semibold text-fg">局面研究</h1>
        </div>
      }
    >
      <BoardStage>
        <Board
          board={state.position.board}
          lastMove={null}
          winLine={report.wins[0]?.points ?? null}
          nextPlayer={state.position.nextPlayer}
          showCoords={showCoords}
          interactive
          editMode
          onPlay={() => {}}
          onEdit={(point) => editor.getState().edit(point)}
          marks={marks}
        />
      </BoardStage>

      <aside className={cx('order-2 space-y-3 px-3 pb-4 wide-layout:order-2', SIDE_PANEL_CLASS)}>
        <Panel title="编辑工具" bodyClassName="space-y-3">
          <div role="group" aria-label="编辑工具" className="flex flex-wrap gap-2">
            {TOOLS.map((tool) => (
              <Button
                key={tool.value}
                size="sm"
                variant={state.tool === tool.value ? 'primary' : 'secondary'}
                aria-pressed={state.tool === tool.value}
                aria-label={`工具：${tool.label}`}
                onClick={() => editor.getState().setTool(tool.value)}
              >
                {tool.label}
              </Button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs text-faint">下一手</span>
            <div role="group" aria-label="下一手颜色" className="flex gap-2">
              <Button
                size="sm"
                variant={state.position.nextPlayer === 1 ? 'primary' : 'secondary'}
                aria-pressed={state.position.nextPlayer === 1}
                aria-label="下一手：黑棋"
                onClick={() => editor.getState().setNextPlayer(1)}
              >
                黑棋
              </Button>
              <Button
                size="sm"
                variant={state.position.nextPlayer === 2 ? 'primary' : 'secondary'}
                aria-pressed={state.position.nextPlayer === 2}
                aria-label="下一手：白棋"
                onClick={() => editor.getState().setNextPlayer(2)}
              >
                白棋
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              ref={undoRef}
              size="sm"
              disabled={state.history.length === 0}
              onClick={(event) => {
                handoff(event.currentTarget, () => redoRef.current)
                editor.getState().undo()
              }}
            >
              撤销
            </Button>
            <Button
              ref={redoRef}
              size="sm"
              disabled={state.future.length === 0}
              onClick={(event) => {
                handoff(event.currentTarget, () => undoRef.current)
                editor.getState().redo()
              }}
            >
              重做
            </Button>
            {/* 清空可撤销；danger 留给不可撤销的“删除已保存局面”。 */}
            <Button size="sm" variant="secondary" onClick={() => editor.getState().clear()}>
              清空
            </Button>
          </div>

          <p className="text-xs text-faint">
            当前工具：{TOOLS.find((tool) => tool.value === state.tool)?.label}； 下一手：
            {nextPlayerLabel}。点击或回车可编辑任意交叉点。
          </p>
        </Panel>

        <Panel title="局面信息" bodyClassName="space-y-2">
          <div className="flex justify-between text-xs">
            <span className="text-faint">棋子</span>
            <span className="font-mono tabular-nums">
              黑 {report.black} / 白 {report.white}
            </span>
          </div>
          <p data-testid="position-kind" className="text-xs">
            {state.provenance === null ? (
              <span className="text-warn">自由摆盘</span>
            ) : (
              <span className="text-muted">来自棋谱第 {state.provenance.ply} 手（已知手顺）</span>
            )}
          </p>
          {report.issues.length === 0 ? (
            <p className="text-xs text-faint">
              静态检查通过。它不证明存在合法历史；自由摆盘仍可保存研究。
            </p>
          ) : (
            // role 挂外层：写在 `ul` 上会盖掉列表语义，`li` 就没了父列表。
            <div role="alert" data-testid="position-issues">
              <ul className="space-y-1 text-xs text-warn">
                {report.issues.map((issue) => (
                  <li key={issue}>{issue}</li>
                ))}
              </ul>
            </div>
          )}
        </Panel>

        <Panel title="AI 分析" bodyClassName="space-y-2">
          {/*
            常驻的播报节点，只换内容（随内容一起挂载时部分读屏不播报）。
            放在最前面：它是绝对定位的，在末尾会让上一块多出一份 `space-y` 间距。
          */}
          <div role="status" data-testid="position-analysis-announcement" className="sr-only">
            {announcement}
          </div>
          <label className="block text-xs text-faint">
            分析档位
            <select
              aria-label="分析档位"
              value={state.difficulty}
              disabled={analysis.status === 'running'}
              onChange={(event) => {
                if (isDifficulty(event.target.value)) {
                  editor.getState().setDifficulty(event.target.value)
                }
              }}
              className="mt-1 w-full rounded-lg border border-border bg-surface-2 px-2 py-1 text-xs text-fg disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {AVAILABLE_DIFFICULTIES.map((difficulty) => (
                <option key={difficulty} value={difficulty}>
                  {DIFFICULTY_LABELS[difficulty]}
                </option>
              ))}
            </select>
          </label>
          <Button
            block
            variant="primary"
            disabled={!report.searchable}
            aria-disabled={analysis.status === 'running' || undefined}
            className="aria-disabled:cursor-not-allowed aria-disabled:opacity-40"
            onClick={() => {
              if (analysis.status !== 'running') editor.getState().analyze()
            }}
          >
            {analysis.status === 'running' ? '分析中…' : '分析当前局面'}
          </Button>
          {!report.searchable && (
            <p className="text-xs text-faint">当前局面不满足搜索条件，先处理上方提示。</p>
          )}
          {analysis.status === 'done' && analysis.response !== null && (
            <div data-testid="position-analysis" className="space-y-1 text-xs">
              {/* AGENTS：分析结论必须注明引擎——引擎版本留在明面；预算按 EDITOR_DESIGN 收在「技术细节」。 */}
              <p className="text-faint">
                引擎 {ENGINE_VERSION}：{DIFFICULTY_LABELS[shownDifficulty]} · 深度 {analysis.response.depth} 层 ·
                节点 {analysis.response.nodes} · {analysis.response.elapsedMs} ms · 结论{' '}
                {CONFIDENCE_LABELS[analysis.response.confidence]}
              </p>
              <details className="text-faint">
                <summary className="cursor-pointer">技术细节</summary>
                <p data-testid="position-analysis-budget" className="mt-1">
                  时间预算：{DIFFICULTY_PARAMS[shownDifficulty].budgetMs}ms
                </p>
              </details>
              <ul className="space-y-1">
                {candidates.map((candidate, index) => (
                  <li key={`${candidate.move.x}-${candidate.move.y}`}>
                    {index + 1}. {formatPoint(candidate.move)} · 评分 {candidate.score}
                  </li>
                ))}
              </ul>
              {analysis.response.confidence === 'fallback' && (
                <p className="text-warn">{FALLBACK_WARNING}</p>
              )}
            </div>
          )}
          {analysis.status === 'error' && analysis.error !== null && (
            <p role="alert" data-testid="position-analysis-error" className="text-xs text-warn">
              {analysis.error}
            </p>
          )}
        </Panel>

        <Panel title="保存与研究" bodyClassName="space-y-3">
          <label className="block text-xs text-faint">
            局面名称
            <input
              value={title}
              maxLength={80}
              onChange={(event) => setTitle(event.target.value)}
              className="mt-1 w-full rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm text-fg"
            />
          </label>
          <div className="flex flex-wrap gap-2">
            {/*
              「保存中」用 `aria-disabled` 而不是原生 `disabled`（与对战页「求提示」同一做法）：
              原生禁用的那一刻焦点掉到 `<body>`；改用焦点交接又会每次都把焦点拽到别处、
              保存完也不回来（触屏上还可能弹出软键盘）。`aria-disabled` 让读屏照样说「不可用」、
              焦点留在按钮上；连点由 `save()` 开头的 `saving` 判断挡掉。
            */}
            <Button
              size="sm"
              variant="primary"
              aria-disabled={saveBlocked || undefined}
              className="aria-disabled:cursor-not-allowed aria-disabled:opacity-40"
              onClick={() => void save(savedId)}
            >
              {saving ? '保存中…' : '保存局面'}
            </Button>
            {savedId !== null && (
              <Button
                size="sm"
                aria-disabled={saveBlocked || undefined}
                className="aria-disabled:cursor-not-allowed aria-disabled:opacity-40"
                onClick={() => void save(null)}
              >
                另存为新局面
              </Button>
            )}
            <Button size="sm" onClick={exportPosition}>
              导出局面文件
            </Button>
            <Button size="sm" onClick={() => fileRef.current?.click()}>
              导入局面文件
            </Button>
            <Button size="sm" onClick={() => setShareOpen(true)}>
              分享局面
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              data-testid="position-file"
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                if (file !== undefined) void importPosition(file)
              }}
            />
          </div>

          <div className="flex items-end gap-2">
            {/* 按钮放在 label 外面：放进去的话「打开」会并进下拉框的可访问名称 */}
            <label className="block min-w-0 flex-1 text-xs text-faint">
              打开已保存局面
              <select
                ref={savedSelectRef}
                value={pickedValue}
                onChange={(event) => setPicked(event.target.value)}
                className="mt-1 w-full rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm text-fg"
              >
                <option value="">选择…</option>
                {saved.map((record) => (
                  <option key={record.id} value={record.id}>
                    {record.title}
                  </option>
                ))}
              </select>
            </label>
            <Button
              size="sm"
              disabled={pickedRecord === undefined}
              onClick={() => {
                if (pickedRecord !== undefined) loadSaved(pickedRecord)
              }}
            >
              打开
            </Button>
          </div>

          {/* 只在下拉显示的就是当前打开的那条时给删除：选了别的还没「打开」时，这颗按钮删的仍是旧的那条，容易被当成删新选的。 */}
          {selectedSaved !== null && pickedValue === String(selectedSaved.id) && (
            <div className="space-y-2">
              <p data-testid="position-saved-at" className="text-xs text-faint">
                最近保存：{savedAtLabel(selectedSaved)}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  ref={deleteButtonRef}
                  size="sm"
                  variant={confirmDelete ? 'danger' : 'secondary'}
                  aria-disabled={deleteBlocked || undefined}
                  className="aria-disabled:cursor-not-allowed aria-disabled:opacity-40"
                  onClick={() => void deleteSaved()}
                >
                  {confirmDelete ? '确认删除' : '删除已保存局面'}
                </Button>
                {confirmDelete && (
                  <Button
                    size="sm"
                    onClick={() => {
                      setConfirmDelete(false)
                      deleteButtonRef.current?.focus()
                    }}
                  >
                    取消
                  </Button>
                )}
              </div>
              {confirmDelete && (
                <p className="text-xs text-warn">
                  删除的是已保存记录；当前棋盘仍保留，可重新保存。
                </p>
              )}
            </div>
          )}

          <div className="border-t border-border pt-2">
            <p className="text-xs font-medium text-muted">从合法棋谱载入某一手</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <select
                aria-label="棋谱"
                value={recordSeq}
                onChange={(event) => {
                  setRecordSeq(event.target.value)
                  const record = recordsList.find(
                    (entry) => String(entry.seq) === event.target.value,
                  )
                  setPly(record === undefined ? '0' : String(record.moves.length))
                }}
                className="min-w-0 flex-1 rounded-lg border border-border bg-surface-2 px-2 py-1 text-xs text-fg"
              >
                <option value="">选择棋谱…</option>
                {recordsList.map((record) => (
                  <option key={record.seq} value={record.seq}>
                    {recordLabel(record)}
                  </option>
                ))}
              </select>
              <input
                aria-label="载入手数"
                type="number"
                min={0}
                max={999}
                value={ply}
                onChange={(event) => setPly(event.target.value)}
                className="w-20 rounded-lg border border-border bg-surface-2 px-2 py-1 text-xs text-fg"
              />
              <Button size="sm" onClick={loadRecordPly}>
                载入
              </Button>
            </div>
          </div>

          {positionsDegraded && (
            <p data-testid="position-degraded" className="text-xs text-warn">
              存储暂时不可用：有些局面只在本次会话可用，刷新后可能丢失。
            </p>
          )}
          {error !== null && (
            <p role="alert" data-testid="position-error" className="text-xs text-danger">
              {error}
            </p>
          )}
          <div role="status" className="empty:absolute">
            {notice !== null && (
              <p data-testid="position-notice" className="text-xs text-muted">
                {notice}
              </p>
            )}
          </div>
        </Panel>
      </aside>

      {shareOpen && (
        <ShareLinkDialog
          open={shareOpen}
          title="分享局面"
          onClose={() => setShareOpen(false)}
          options={[
            {
              id: 'position',
              label: '分享当前局面',
              description:
                state.provenance === null
                  ? '自由摆盘；接收者可保存为自定义局面'
                  : `来自棋谱第 ${state.provenance.ply} 手；接收者可保存为自定义局面`,
              generate: sharePosition,
            },
          ]}
        />
      )}
    </PageShell>
  )
}
