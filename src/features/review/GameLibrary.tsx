import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { DIFFICULTY_LABELS } from '../../ai/difficulty'
import { MiniBoard } from '../../components/board/MiniBoard'
import { replay } from '../../core/game'
import type { GameRecord, GameRecordList, GameRecordsStorage } from '../../persist/gameRecords'
import { PageHeader } from '../../components/ui/PageHeader'
import { Panel } from '../../components/ui/Panel'
import { Button } from '../../components/ui/Button'
import { preventRepeatedEnter } from '../../components/ui/preventRepeatedEnter'
import { DataManagementPanel, type DataManagementServices } from './DataManagementPanel'
import { exportFilename, toGameFile } from '../../persist/transfer/format'
import { downloadJson } from './download'
import { resultLabel, timeLabel } from './recordLabels'
import { indexedDbPositions, type PositionStorage } from '../../persist/positions'

export interface GameLibraryProps {
  readonly storage: GameRecordsStorage
  readonly onOpen: (record: GameRecord) => void
  readonly onDeleted?: (seq: number) => void
  /** 空状态那颗主操作。**必须真的切到对战页**——不渲染只会摆样子的按钮。 */
  readonly onStartBattle: () => void
  /** 生产环境注入；测试不传时不渲染数据面板与单盘导出。 */
  readonly services?: DataManagementServices
  readonly positions?: PositionStorage
  /** 打开局面编辑器；测试/未接线时不渲染入口。 */
  readonly onOpenEditor?: () => void
}

/**
 * 一行说明：怎么打的、多少手。
 *
 * **人机局补上难度档**（F-UI-22）：棋谱里最能解释「这局为什么长这样」的就是它，
 * 而它本来就在 `record.difficulty` 里躺着。双人局不标——那里没有 AI 难度，
 * 硬写一个「入门」是在编。
 */
function metaLabel(record: GameRecord): string {
  const mode = record.mode === 'pve' ? '人机' : '双人'
  const difficulty = record.mode === 'pve' ? ` · ${DIFFICULTY_LABELS[record.difficulty]}` : ''
  return `${mode}${difficulty} · ${record.moves.length} 手`
}

/**
 * 这一局在按钮可访问名里的称呼：结果 + 时间 + 列表里第几条，都是界面上看得到、数得出的。
 * 原先用的是内部的 `seq`（「删除棋谱 17」），读屏念出一个屏幕上找不到的编号；
 * 只用「结果 + 时间」又会重名——阶段 D 之前的旧记录全是「时间未知」，同一分钟同结果的两局也一样，
 * 读屏用户分不出要删哪一局。所以补上序号。
 */
function recordName(record: GameRecord, index: number): string {
  return `：${resultLabel(record)}，${timeLabel(record)}（第 ${index + 1} 条）`
}

/**
 * 这一局的终局缩略图。一行一张，手顺只在记录变了的时候重放一次
 * （225 手以内，连胜负判定在内是微秒级的事）。
 */
function RecordThumb({ record }: { readonly record: GameRecord }) {
  const final = useMemo(() => replay(record.moves, record.firstPlayer), [record.moves, record.firstPlayer])
  return <MiniBoard board={final.board} winLine={final.winLine} className="h-12 w-12 sm:h-14 sm:w-14" />
}

/** 一批显示多少局。5,000 局全量渲染是 3 万个元素、首屏 433 ms（评估报告 §4.6）；分批够用，不上虚拟列表。 */
const PAGE_SIZE = 50

/** 被跳过的棋谱条数说明——空库与列表上方说的是同一句话。 */
function skippedNote(count: number): string {
  return `另有 ${count} 条棋谱读不出来，多半是更早的版本留下的。`
}

/**
 * 空状态的图形标识。
 *
 * 画四条线加两颗子，一眼是五子棋。**不用 emoji**（`AGENTS.md` 明令禁止拿它
 * 充当最终视觉），也**不放"示例棋谱"**——任务书 §二 说了本阶段不做示例数据，
 * 一个装饰图形不会被人当成真实对局。
 */
function LibraryGlyph() {
  return (
    <svg
      viewBox="0 0 48 48"
      aria-hidden="true"
      className="mx-auto h-12 w-12"
      data-testid="library-glyph"
    >
      {/*
        网格线用 `--c-grid`——`Board.tsx` 的 `board-grid` 本身用的就是它。
        原先写的是 `--c-border-strong`，那个令牌在 `DESIGN.md` §2.2 里的
        用途是「控件的 hover 描边、开关的关闭态」，禁用途一栏明写「**常态**」；
        §7 说得更硬：「常态不许用」。画在这里的就是常态的棋盘线。
      */}
      <g stroke="var(--c-grid)" strokeWidth="1.5">
        {[8, 18, 28, 38].map((at) => (
          <line key={`v${at}`} x1={at} y1={8} x2={at} y2={38} />
        ))}
        {[8, 18, 28, 38].map((at) => (
          <line key={`h${at}`} x1={8} y1={at} x2={38} y2={at} />
        ))}
      </g>
      <circle cx="18" cy="18" r="4.6" fill="var(--c-fg)" />
      <circle cx="28" cy="28" r="4.6" fill="var(--c-surface)" stroke="var(--c-fg)" strokeWidth="1.5" />
    </svg>
  )
}

/**
 * 棋谱列表。
 *
 * 读取失败**不再伪装成空库**。`list()` 从不上抛，所以「没下过棋」与
 * 「棋谱读不出来」在返回值上长得一样——现在靠两个信号分开：
 * `degraded`（存储不可用，数据来自内存兜底）与 `skipped`（读到了但没通过校验）。
 * 两个都**只说事实、不猜原因**。
 */
/** 数据管理面板的锚点。标题行的「备份与导入」滚到这里。 */
const DATA_MANAGEMENT_ID = 'library-data-management'

export function GameLibrary({
  storage,
  positions,
  onOpen,
  onDeleted,
  onStartBattle,
  services,
  onOpenEditor,
}: GameLibraryProps) {
  const [result, setResult] = useState<GameRecordList | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [exportError, setExportError] = useState<string | null>(null)
  const [shown, setShown] = useState(PAGE_SIZE)
  /** 正在等「确认删除」的那一局。 */
  const [confirming, setConfirming] = useState<number | null>(null)
  const [deleteNote, setDeleteNote] = useState<{ readonly ok: boolean; readonly text: string } | null>(null)

  useEffect(() => {
    let alive = true
    void storage.list().then((list) => {
      if (alive) setResult(list)
    })
    return () => {
      alive = false
    }
  }, [storage, reloadKey])

  /*
   * 删除流程里按钮是**整颗换掉**的（「删除」→「确认删除 / 取消」→ 行消失），
   * 被卸载的节点带走焦点，焦点掉到 `<body>`。所以每一步都指定下一个落点：
   * 写进 `pendingFocus`，等这次状态变化渲染完再 `focus()`——元素那时才在 DOM 里。
   */
  const idBase = useId()
  const focusId = (kind: 'record' | 'delete' | 'confirm', seq: number): string => `${idBase}-${kind}-${seq}`
  const startBattleId = `${idBase}-start`
  // 「不能撤销」那句警告：焦点直接送到「确认删除」，不挂到按钮的描述上读屏就念不到它
  const deleteWarningId = `${idBase}-delete-warning`
  const pendingFocus = useRef<string | null>(null)
  // 在目标挂载的同一次提交中、绘制前接回焦点，避免异步 effect 留出焦点落在 body 的一帧。
  useLayoutEffect(() => {
    const id = pendingFocus.current
    if (id === null) return
    const target = document.getElementById(id)
    if (target === null) return
    pendingFocus.current = null
    target.focus()
    // 「不能撤销」的警告在按钮下面另起一行：删最后一行时 `focus()` 只把按钮滚进来，
    // 警告留在视口下沿之外（390×844 实测只露上沿）。把它也滚进来。jsdom 没有 scrollIntoView。
    if (id.startsWith(`${idBase}-confirm-`)) {
      document.getElementById(deleteWarningId)?.scrollIntoView?.({ block: 'nearest' })
    }
  })

  async function deleteRecord(seq: number): Promise<void> {
    setConfirming(null)
    // 删掉之后焦点去这一行的下一行；它是最后一行就去上一行；删光了去空状态的主操作。
    const records = result?.records ?? []
    const index = records.findIndex((record) => record.seq === seq)
    const neighbour = records[index + 1] ?? records[index - 1]
    try {
      const { persisted } = await storage.delete(seq)
      onDeleted?.(seq)
      /*
       * 没写进库（降级到内存）时内存里那条**也已经删了**，所以列表照样移除：
       * 留着它的话再点那一行，打开的是一局已经不存在的棋。
       */
      setResult((current) =>
        current === null ? current : { ...current, records: current.records.filter((record) => record.seq !== seq) },
      )
      pendingFocus.current = neighbour === undefined ? startBattleId : focusId('record', neighbour.seq)
      setDeleteNote(
        persisted
          ? { ok: true, text: '已删除这局棋谱。' }
          : { ok: false, text: '棋谱库现在不可用，只删了本次会话里的这一局——刷新后它可能仍在。' },
      )
    } catch (err) {
      pendingFocus.current = focusId('delete', seq)
      setDeleteNote({ ok: false, text: `删除失败：${err instanceof Error ? err.message : String(err)}` })
    }
  }

  function exportRecord(record: GameRecord): void {
    if (services === undefined) return
    try {
      downloadJson(exportFilename('game', services.now), toGameFile(record))
      setExportError(null)
    } catch (err) {
      setExportError(err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <>
      <PageHeader
        title="复盘"
        description="保存下来的对局可以逐手回放，也可以让引擎帮你找亏损的手"
        // 页面级的另一个入口，挂在标题行右端。原先它单独占一行右对齐，上下都不挨着谁。
        action={
          <div className="flex flex-wrap justify-end gap-2">
            {/*
              数据管理排到了列表后面，棋谱多的时候在好几屏之外——这里留一个直达的入口，
              不然「备份在哪」得把页面滚到底才知道。
            */}
            {services !== undefined && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  const target = document.getElementById(DATA_MANAGEMENT_ID)
                  target?.scrollIntoView({ block: 'start' })
                  target?.focus({ preventScroll: true })
                }}
              >
                备份与导入
              </Button>
            )}
            {onOpenEditor !== undefined && (
              <Button onClick={onOpenEditor}>
                局面研究
              </Button>
            )}
          </div>
        }
      />

      {/*
        成功的提示进**常驻**播报区、只换内容：`role="status"` 随内容一起挂载时
        部分读屏不播报（`FeedbackBanner` 的约定）。空着时没有高度——边距挂在里面那行上。
        失败仍是 `alert`：它本来就要打断，插入即播报。
      */}
      <div role="status">
        {deleteNote?.ok === true && <p className="mb-3 text-xs text-muted">{deleteNote.text}</p>}
      </div>
      {deleteNote?.ok === false && (
        <p role="alert" className="mb-3 text-xs text-danger">
          {deleteNote.text}
        </p>
      )}

      {exportError !== null && (
        <p role="alert" data-testid="export-error" className="mb-3 text-xs text-danger">
          导出失败：{exportError}
        </p>
      )}

      {result === null ? (
        <p className="py-8 text-center text-sm text-faint">正在读取棋谱…</p>
      ) : result.records.length === 0 ? (
        <Panel padding="roomy" bodyClassName="text-center">
          <LibraryGlyph />
          {/* 库整个读不出来时不能说「还没有」：库里可能有很多局，只是现在读不到。 */}
          {result.libraryUnreadable === true ? (
            <>
              <p className="mt-3 text-sm font-medium text-fg">现在读不到棋谱库</p>
              <p className="mx-auto mt-2 max-w-xs text-xs text-faint">
                库里原有的对局暂时读不出来，稍后刷新再试。
              </p>
            </>
          ) : (
            <>
              <p className="mt-3 text-sm font-medium text-fg">还没有保存的对局</p>
              <p className="mx-auto mt-2 max-w-xs text-xs text-faint">
                对局结束后会自动存进这里，之后可以逐手回放，也可以让引擎逐手分析、找出亏损最大的几手。
              </p>
            </>
          )}
          <Button id={startBattleId} variant="primary" className="mt-4" onClick={onStartBattle}>
            开始一局对战
          </Button>
          {result.degraded && (
            <p data-testid="library-degraded" className="mt-3 text-xs text-warn">
              存储暂时不可用：新下的对局关掉页面就没了。
            </p>
          )}
          {result.skipped > 0 && (
            <p data-testid="library-skipped" className="mt-3 text-xs text-faint">
              {skippedNote(result.skipped)}
            </p>
          )}
        </Panel>
      ) : (
        <>
          {(result.degraded || result.skipped > 0) && (
            /*
             * 颜色挂在各自的 span 上，不挂在父 `<p>`：这两句不是一个等级。
             * 「存不了数据」是警告（与空库分支同色），「有 N 条读不出来」
             * 是对更早数据的说明。原先父级统一 `text-faint`，于是同一句
             * 降级警告在空库时是 `warn`、有棋谱时降成了三级信息。
             */
            <p className="mb-3 text-xs">
              {result.degraded && (
                <span data-testid="library-degraded" className="text-warn">
                  {result.libraryUnreadable === true
                    ? '现在读不到棋谱库：下面只有本次会话里的对局，库里原有的没列出来；这几局关掉页面就没了。'
                    : '存储暂时不可用：下面有些对局还没写进浏览器，关掉页面就没了。'}
                </span>
              )}
              {result.degraded && result.skipped > 0 && ' '}
              {result.skipped > 0 && (
                <span data-testid="library-skipped" className="text-faint">
                  {skippedNote(result.skipped)}
                </span>
              )}
            </p>
          )}
          {/*
            一张卡、一局一行。原先每局各一张描边的卡，右边立着两颗与卡等高（66px）的竖条按钮；
            现在「导出」「删除」是行尾两颗正常高度（36px）的键，与行内文字的中线对齐。
            不用 `sm`（24px）：两颗相邻的小键在触屏上太容易点错，而其中一颗是删除。
          */}
          <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface shadow-panel">
            {result.records.slice(0, shown).map((record, index) => (
              <li key={record.seq} className="flex flex-wrap items-center gap-2 pr-3">
                <button
                  type="button"
                  id={focusId('record', record.seq)}
                  data-testid={`record-${record.seq}`}
                  onClick={() => onOpen(record)}
                  // 这一行会接过焦点（删掉上一局、最后一批显示完）：回车还按着时不该顺手把它打开
                  onKeyDown={preventRepeatedEnter}
                  // 焦点环往里收：外面那张卡是 `overflow-hidden`，画在按钮外面的环会被裁掉
                  className="flex min-w-0 flex-[1_1_14rem] items-center gap-3 px-3 py-2 text-left transition hover:bg-surface-2 active:brightness-95 focus-visible:-outline-offset-2 sm:px-4"
                >
                  <RecordThumb record={record} />
                  <span className="min-w-0 flex-1">
                    {/*
                      结果与「怎么打的」各自不折行；一行放不下时后者整块落到下一行。
                      加了缩略盘以后窄屏上留给文字的只有 140px 上下，原先的排法（后者不让缩）
                      会把「白方胜」三个字挤成两行。
                    */}
                    <span className="flex flex-wrap items-baseline justify-between gap-x-2">
                      <span className="text-sm font-medium whitespace-nowrap text-fg">{resultLabel(record)}</span>
                      <span className="text-xs whitespace-nowrap text-faint">{metaLabel(record)}</span>
                    </span>
                    <span className="mt-1 block text-xs text-faint">{timeLabel(record)}</span>
                  </span>
                </button>
                {/* 文字与缩略盘预留 14rem；挤不下时整组操作换行，不让「导出」盖住手数。 */}
                <div className="ml-auto flex flex-wrap justify-end gap-2 py-2">
                  {services !== undefined && (
                    <Button
                      aria-label={`导出棋谱${recordName(record, index)}`}
                      onClick={() => exportRecord(record)}
                    >
                      导出
                    </Button>
                  )}
                  {/* 删除不可撤销：与局面库同一套二次确认，危险色只给「确认删除」那一下。 */}
                  {confirming === record.seq ? (
                    <>
                      <Button
                        id={focusId('confirm', record.seq)}
                        variant="danger"
                        aria-label={`确认删除棋谱${recordName(record, index)}`}
                        aria-describedby={deleteWarningId}
                        onKeyDown={preventRepeatedEnter}
                        onClick={() => void deleteRecord(record.seq)}
                      >
                        确认删除
                      </Button>
                      <Button
                        onClick={() => {
                          pendingFocus.current = focusId('delete', record.seq)
                          setConfirming(null)
                        }}
                      >
                        取消
                      </Button>
                    </>
                  ) : (
                    <Button
                      id={focusId('delete', record.seq)}
                      aria-label={`删除棋谱${recordName(record, index)}`}
                      onClick={() => {
                        pendingFocus.current = focusId('confirm', record.seq)
                        setDeleteNote(null)
                        setConfirming(record.seq)
                      }}
                    >
                      删除
                    </Button>
                  )}
                </div>
                {/*
                  「不能撤销」的警告长在正在确认的这一行里（`basis-full` 另起一行）。
                  它原先渲染在整张列表上方：删第 20 条时离这一行约 1000px、在视口外，
                  明眼用户看不到。焦点直接送到「确认删除」，`aria-describedby`
                  把这句挂到按钮上，读屏照样念得到。
                */}
                {confirming === record.seq && (
                  <p id={deleteWarningId} className="basis-full px-4 pb-3 text-xs text-warn">
                    删除的是本机保存的这一局，删除后不能撤销。
                  </p>
                )}
              </li>
            ))}
          </ul>
          {result.records.length > shown && (
            <div className="mt-3 text-center">
              <Button
                onClick={() => {
                  // 最后一批显示完这颗按钮就卸载了：焦点交给新露出来的第一局，不让它掉到 body。
                  // 后面还有下一批时按钮留在原地，焦点也留着——想一路点到底的人不用每次再 Tab 过五十行。
                  const next = result.records[shown]
                  if (next !== undefined && result.records.length <= shown + PAGE_SIZE) {
                    pendingFocus.current = focusId('record', next.seq)
                  }
                  setShown((count) => count + PAGE_SIZE)
                }}
              >
                再显示 {Math.min(PAGE_SIZE, result.records.length - shown)} 局（共 {result.records.length} 局）
              </Button>
            </div>
          )}
        </>
      )}

      {/*
        数据管理排在棋谱**后面**（第二轮改版）。这一页是来看棋谱的，备份与导入是偶尔才用的事；
        原先它压在列表上面，一进来先看到的是一块说明文字和三颗按钮。
      */}
      {services !== undefined && (
        // `tabIndex={-1}`：标题行的「备份与导入」把焦点送到这里，键盘与读屏用户跟着一起到
        <div id={DATA_MANAGEMENT_ID} tabIndex={-1} className="mt-6 scroll-mt-20 outline-none">
          <DataManagementPanel
            storage={storage}
            positions={positions ?? indexedDbPositions}
            services={services}
            degraded={result?.degraded ?? false}
            onImported={() => setReloadKey((key) => key + 1)}
          />
        </div>
      )}
    </>
  )
}
