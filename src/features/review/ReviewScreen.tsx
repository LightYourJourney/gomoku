import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { useStore } from 'zustand'
import { createReplayStore } from '../../store/replayStore'
import { ANALYSIS_BUDGET_MS, createAnalysisStore } from '../../store/analysisStore'
import type { GameRecord, GameRecordsStorage } from '../../persist/gameRecords'
import { DIFFICULTY_LABELS } from '../../ai/difficulty'
import { ENGINE_VERSION } from '../../ai/version'
import { CONFIDENCE_LABELS } from '../../lib/confidence-labels'
import { formatPoint } from '../../lib/coords'
import { buildSummary, verdictLabel } from '../../analysis/analyze'
import { confidenceOf } from '../../ai/types'
import { cx } from '../../lib/cx'
import { Button } from '../../components/ui/Button'
import { Panel } from '../../components/ui/Panel'
import { useFocusHandoff } from '../../components/ui/useFocusHandoff'
import { PageShell } from '../shell/PageShell'
import type { AiEngine } from '../../ai/engine'
import {
  sessionInputOf,
  type BranchConfig,
  type BranchStartInput,
  type BranchStartResult,
} from '../../store/gameStore'
import { forgetDeletedRecord, useGameStore } from '../../store/useGameStore'
import { useLearnStore } from '../../store/learnStore'
import { useNavigationStore } from '../../store/navigationStore'
import { useSettingsStore } from '../../store/settingsStore'
import { mergeProgress, saveProgressStrict } from '../../persist/progress'
import { loadSessionResult, saveSession, SCHEMA_VERSION, type PersistedSession } from '../../persist/storage'
import { indexedDbPositions, type PositionStorage } from '../../persist/positions'
import type { DataManagementServices } from './DataManagementPanel'
import { GameLibrary } from './GameLibrary'
import { PositionEditor } from '../positions/PositionEditor'
import { ReplayBoard } from './ReplayBoard'
import { BranchDialog } from './BranchDialog'
import { LossPips, LossStrip } from './LossStrip'
import { lossLevel } from './lossLevel'
import type { ShareLinkResult } from '../../sharing/link'
import { createGameShare, createReplayPositionShare, shareLink } from '../../sharing/link'

export interface ReviewScreenProps {
  readonly storage: GameRecordsStorage
  readonly engine: AiEngine
  /**
   * 注入 store 实例（测试用）。生产不传，组件自己建——
   * 两个 store 是这一页的会话状态，离开就丢（回放游标不持久化是有意的）。
   */
  readonly stores?: {
    readonly replay: ReturnType<typeof createReplayStore>
    readonly analysis: ReturnType<typeof createAnalysisStore>
  }
  /** 恢复备份里的进行中对局。**由 App 注入**，测试可换成假回调。 */
  readonly onRestoreSession?: (session: PersistedSession) => void
  /** 测试可注入；生产默认用 IndexedDB 局面库。 */
  readonly positions?: PositionStorage
  /** 生产由 App 注入 gameStore.startBranch；测试/未接线时不渲染分支入口。 */
  readonly onStartBranch?: (input: BranchStartInput) => BranchStartResult
  /** 对战页是否有一局已落子、没下完（开始探索会替换它）。由 App 注入，理由同上。 */
  readonly hasGameInProgress?: () => boolean
}

/**
 * 复盘页：棋谱列表 → 逐手回放 → 引擎分析。
 *
 * 两个 store 用 ref 持有：它们是本页面的会话状态，离开页面即丢弃
 * （回放游标不持久化是有意的——它是浏览行为，不是进度）。
 */
export function ReviewScreen({
  storage,
  engine,
  stores,
  onRestoreSession,
  positions,
  onStartBranch,
  hasGameInProgress,
}: ReviewScreenProps) {
  // 惰性单例：useState 的初始化函数只跑一次，且不会在渲染期读 ref。
  const [ownReplay] = useState(createReplayStore)
  const [ownAnalysis] = useState(createAnalysisStore)
  const replay = stores?.replay ?? ownReplay
  const analysis = stores?.analysis ?? ownAnalysis

  // 空状态那颗「开始一局对战」要真的切页面，所以得够得着导航。
  // 与 `PuzzleScreen` 同法：页面自己连 store，不让展示组件去连。
  const sub = useNavigationStore(({ route }) => (route.page === 'review' ? route.sub : null))
  // 动作是稳定引用，不必订阅（与课程、残局页同一写法）。
  const { navigate, enterPage } = useNavigationStore.getState()
  const adoptProgress = useLearnStore((state) => state.adoptProgress)

  // 离开复盘页就停掉分析：结果不再有人看，继续跑没有意义。
  // `stop()` 会取消在飞的那一次搜索（只读 Worker 随即终止重建），之后不再发新的。
  // 回放也一并停。
  useEffect(() => {
    return () => {
      analysis.getState().stop()
      replay.getState().pause()
    }
  }, [analysis, replay])

  // 子页面由地址决定：`/review`（棋谱库）、`/review/<棋谱号>`（回放）、`/review/editor`。
  const seq = sub?.kind === 'record' ? sub.seq : null
  const editorOpen = sub?.kind === 'editor'
  /**
   * 分支弹窗挂在哪一局的哪一手上。记下棋谱号：地址一离开这一局（后退 / 前进、换一局）
   * 就丢掉——回放那时已经重开，弹窗再回来说的手数和背后的棋盘对不上。
   */
  const [branch, setBranch] = useState<{ readonly seq: number; readonly cursor: number } | null>(null)
  const [branchError, setBranchError] = useState<string | null>(null)
  const branchSubmitting = useRef(false)
  const replayRecord = useStore(replay, (state) => state.record)
  // 渲染期间直接复位（React 推荐的写法），不经 effect 多渲染一轮旧弹窗。
  if (branch !== null && branch.seq !== seq) {
    setBranch(null)
    setBranchError(null)
  }
  const branchCursor = branch?.cursor ?? null

  /*
   * 回放跟着地址走。从列表点开时 `openRecord` 已经把那一局装进回放，这里什么都不做；
   * 直达、刷新、后退 / 前进到 `/review/<号>` 时按号从棋谱库读——读回来时地址已经
   * 换了就丢弃，读不到（删了、换了设备）就回到列表。离开回放（含后退）时停分析、关回放。
   */
  useEffect(() => {
    if (seq === null) {
      if (replay.getState().record !== null) {
        analysis.getState().stop()
        replay.getState().close()
      }
      return
    }
    if (replay.getState().record?.seq === seq) return
    analysis.getState().stop()
    replay.getState().close()
    let current = true
    const backToLibrary = () => {
      if (current) navigate({ page: 'review', sub: null }, { replace: true })
    }
    storage.get(seq).then((record) => {
      if (!current) return
      if (record === null) return backToLibrary()
      replay.getState().open(record)
      // 兜底号可能已经补写成正式库号。地址必须同步，否则渲染时的编号校验会一直停在「正在读取」。
      if (record.seq !== seq) {
        navigate({ page: 'review', sub: { kind: 'record', seq: record.seq } }, { replace: true })
      }
    }, backToLibrary)
    return () => {
      current = false
    }
  }, [seq, storage, replay, analysis, navigate])

  /*
   * 数据管理的能力注入。`Date.now` 只传引用、不在这里调用——文件名的时间戳
   * 由导出器在真正需要时取；测试可以换成固定时钟。
   */
  const dataServices: DataManagementServices = {
    now: Date.now,
    // 备份取**此刻真实的**进度（内存优先）：写库失败时库里是旧值，直接读库会少掉刚完成的那一项。
    loadProgress: () => useLearnStore.getState().currentProgress(),
    // 会话与进度、偏好一样取内存里的当前值：自动存档写不进时，存储里的是旧局面。
    loadSession: () => ({ schemaVersion: SCHEMA_VERSION, ...sessionInputOf(useGameStore.getState()) }),
    preferences: () => {
      const settings = useSettingsStore.getState()
      return {
        theme: settings.theme,
        showCoords: settings.showCoords,
        soundEnabled: settings.soundEnabled,
      }
    },
    onMergeProgress: async (incoming) => {
      // 用**内存里的当前进度**合并：用户可能刚完成一节课，写入队列还没落盘；
      // 这时直接读库会读到旧值，合并完反而把刚完成的那一项盖掉。
      // `currentProgress` 先等旧写队列排空，避免严格写入后再被一笔更早的队列写覆盖。
      const before = useLearnStore.getState().progress
      const current = await useLearnStore.getState().currentProgress()
      const merged = mergeProgress(current, incoming)
      // 导入必须知道是否真的落盘；失败时由面板标“失败”，不能显示“合并完成”。
      if (!(await saveProgressStrict(merged))) throw new Error('学习进度写入失败')
      adoptProgress(merged, false, before)
    },
    onRestorePreferences: (preferences) => {
      useSettingsStore.getState().restorePreferences(preferences)
    },
    captureGuard: () => {
      const { route } = useNavigationStore.getState()
      const snapshot = useGameStore.getState()
      const stored = JSON.stringify(loadSessionResult())
      const settings = useSettingsStore.getState()
      return (section) => {
        if (route !== useNavigationStore.getState().route) return false
        if (section === 'preferences') return settings === useSettingsStore.getState()
        const live = useGameStore.getState()
        // 新一局与旧局可以有完全相同的手顺。用不可变对象检查身份，同时保护另一标签的新存档。
        return live.game === snapshot.game && live.mode === snapshot.mode && live.humanColor === snapshot.humanColor &&
          live.difficulty === snapshot.difficulty && live.branch === snapshot.branch &&
          stored === JSON.stringify(loadSessionResult())
      }
    },
    // 离开页面后面板已卸载，通过常驻提示说明旧请求没有接管新局。
    onSessionSkipped: () => useGameStore.getState().setSessionError('页面或对局已变化，已跳过备份中的会话。'),
    onRestoreSession: (session) => {
      const persisted = { ...session, schemaVersion: SCHEMA_VERSION }
      if (!saveSession(persisted)) throw new Error('会话写入失败')
      onRestoreSession?.(persisted)
    },
  }

  function openRecord(record: GameRecord) {
    analysis.getState().stop()
    replay.getState().open(record)
    setBranch(null)
    setBranchError(null)
    navigate({ page: 'review', sub: { kind: 'record', seq: record.seq } })
  }

  function closeRecord() {
    setBranch(null)
    setBranchError(null)
    navigate({ page: 'review', sub: null })
  }

  function share(scope: 'game' | 'current', cursor: number): ShareLinkResult {
    const record = replay.getState().record
    if (record === null) return { ok: false, message: '当前没有可分享的棋谱。' }
    return shareLink(
      scope === 'game' ? createGameShare(record) : createReplayPositionShare(record, cursor),
      // 应用根，不是当前地址：`/review/<号>` 里的棋谱号是本机的，不能带进分享链接。
      { origin: window.location.origin, pathname: import.meta.env.BASE_URL },
    )
  }

  function confirmBranch(config: BranchConfig): void {
    if (onStartBranch === undefined || replayRecord === null || branchCursor === null) return
    if (branchSubmitting.current) return
    branchSubmitting.current = true
    try {
      const result = onStartBranch({
        source: replayRecord,
        cursor: branchCursor,
        ...config,
      })
      if (!result.ok) {
        setBranchError(result.error)
        branchSubmitting.current = false
        return
      }
      analysis.getState().stop()
      replay.getState().pause()
      setBranch(null)
      setBranchError(null)
      enterPage('battle')
      // 成功后保持锁直到本页卸载；连点不能再次接管同一个分支。
    } catch (error) {
      branchSubmitting.current = false
      setBranchError(error instanceof Error ? error.message : String(error))
    }
  }

  if (editorOpen) {
    return (
      <PositionEditor
        engine={engine}
        records={storage}
        positions={positions ?? indexedDbPositions}
        onExit={() => navigate({ page: 'review', sub: null })}
      />
    )
  }

  if (seq !== null && replayRecord?.seq !== seq) {
    // 直达 / 后退到某一局、棋谱还在读：与列表同一个外壳，只放一行状态。
    return (
      <PageShell key="replay-loading">
        <p role="status" className="text-sm text-muted">
          正在读取棋谱…
        </p>
      </PageShell>
    )
  }

  if (seq !== null) {
    return (
      <PageShell
        /*
         * `key` 是必须的：两个分支返回的都是 `<PageShell>`（同类型、同位置），
         * React 会复用同一个实例——于是 `useFocusOnMount` 的 effect 不重跑，
         * 点开一局棋谱之后焦点照样掉回 `<body>`。换 key 把它们变成两棵树。
         * （教学页不需要：`LearnScreen` 进课程时返回的是根类型完全不同的
         * `<LessonView>`，`PageShell` 本来就是新建的。）
         *
         * 代价，如实记：换 key 让 `PageShell` 连同那个 `overflow-y-auto` 的
         * `main` 一起重建，于是从回放返回列表时滚动位置回到顶部（换 key 之前
         * `main` 是复用的，位置会保留）。接受它——列表本来就因为 `GameLibrary`
         * 重挂载而重新读盘，「进入一页从顶部开始」也是常规语义；不为此放弃
         * 焦点修复，也不值得为它给 `PageShell` 加一个只服务本页的 prop。
         */
        key="replay"
        variant="flush"
        toolbar={
          <div className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-2">
            <Button onClick={closeRecord}>← 棋谱列表</Button>
            {/*
              这一页此前**整页没有一级标题**（`FINDINGS.md` 的标题表记着：
              只有 `h2 回放` 与 `h2 引擎分析`）。教学练习页与残局详情页
              在 Phase 04/05 都修过同一个毛病，这里是第三处。
              叫「棋谱回放」而不是「回放」——右栏已经有一个 `Panel title="回放"`
              会渲染成 `h2`，一模一样的两级标题谁也说不清哪个是哪个。
            */}
            <h1 className="truncate font-title text-xl font-semibold text-fg">棋谱回放</h1>
          </div>
        }
      >
        <>
          <ReplayBoard
            store={replay}
            onExit={closeRecord}
            onContinue={
              onStartBranch === undefined
                ? undefined
                : (cursor) => {
                    setBranchError(null)
                    setBranch({ seq, cursor })
                  }
            }
            onShare={share}
            extraPanel={<AnalysisPanel store={analysis} engine={engine} replay={replay} />}
          />
          {branchCursor !== null && replayRecord !== null && (
            <BranchDialog
              key={`${replayRecord.seq}:${branchCursor}`}
              record={replayRecord}
              cursor={branchCursor}
              error={branchError}
              replacesGameInProgress={hasGameInProgress?.() ?? false}
              onCancel={() => {
                setBranch(null)
                setBranchError(null)
              }}
              onConfirm={confirmBranch}
            />
          )}
        </>
      </PageShell>
    )
  }

  return (
    <PageShell key="library">
      <GameLibrary
        storage={storage}
        positions={positions ?? indexedDbPositions}
        onOpen={openRecord}
        onDeleted={forgetDeletedRecord}
        onStartBattle={() => enterPage('battle')}
        services={dataServices}
        onOpenEditor={() => navigate({ page: 'review', sub: { kind: 'editor' } })}
      />
    </PageShell>
  )
}

interface AnalysisPanelProps {
  readonly store: ReturnType<typeof createAnalysisStore>
  readonly engine: AiEngine
  readonly replay: ReturnType<typeof createReplayStore>
}

/**
 * 分析面板。
 *
 * 头部必须注明**引擎版本、档位与预算**——同一局面换个预算结论就可能不同，
 * 不写明出处等于给一个无法解读的分数。结论只呈现分差与推荐着法，
 * 不贴「失误」标签。
 */
function AnalysisPanel({ store, engine, replay }: AnalysisPanelProps) {
  const state = useAnalysis(store)
  // 订阅整个回放状态：游标一动，选中态与「当前手」那行都要跟着变。
  const { record, cursor } = useReplay(replay)
  /*
   * 「开始分析」「重新分析」按下去就被整颗换掉，焦点掉到 `<body>`。
   * 落点是下面那块常驻的分析状态区：进度、结论、错误都在它里面换，
   * 落在这里读屏能接着念进度，Tab 也从这里往下走到结论。
   */
  const handoff = useFocusHandoff()
  const stateRef = useRef<HTMLDivElement>(null)

  if (record === null) return null

  // 分析固定用中级档（裁定 22：初级档不开算杀，抓不到「这手之后对手已有必胜」）。换档位结论就会变，
  // 界面必须把档位与预算一起标出来。预算读 ANALYSIS_BUDGET_MS——标注与实际用的必须是同一个数。
  const difficulty = 'medium' as const
  const budgetMs = ANALYSIS_BUDGET_MS

  function start(event: MouseEvent<HTMLButtonElement>) {
    handoff(event.currentTarget, () => stateRef.current)
    const current = replay.getState().record
    if (current === null) return
    store.getState().start({ record: current, engine, difficulty, budgetMs })
  }

  /*
   * **结论属于哪一局**。
   *
   * `stop()` 会把 `target` 置空却**不动 `verdicts` 与 `total`**，于是换到另一局
   * 之后，面板会拿上一局的结论与计数继续渲染（`AnalysisPanel` 原先只判
   * `record === null`，不判这一层）。`target` 里带着 `seq`，比一下就知道——
   * 不相等就按「还没分析过」渲染。零新状态、零 store 改动。
   */
  const belongsToThisGame = state.target !== null && state.target.seq === record.seq
  const verdicts = belongsToThisGame ? [...state.verdicts.values()] : []
  const total = belongsToThisGame ? state.total : 0

  // 榜单必须走 buildSummary：它保证「loss 为 0 的手（含与引擎一致）不进榜」。
  // 曾经这里自己 sort + slice，于是 analyze.ts 里那条过滤落在死代码上，
  // 界面照样把「与引擎一致」排进前三行。
  const topLosses = buildSummary(verdicts).topLosses

  /*
   * 「当前选中」**不新增状态**：它就是游标所指的那一手。
   * 手动走步走到同一手，高亮也一样亮——不可能出现「棋盘在第 5 手、
   * 面板说选中第 7 手」。cursor = 0（空盘）时没有当前手，`-1` 不匹配任何下标。
   */
  const selectedMoveIndex = cursor - 1
  const currentVerdict = belongsToThisGame ? state.verdicts.get(selectedMoveIndex) : undefined

  /*
   * 完成 / 失败时念给读屏听的那一句。只由**结果**决定（跑完的手数、亏损最大的一手、错误原因），
   * 不含游标与进度：它在运行中为空、跑完才写入，拖动回放滑块也不改写它——
   * 否则每跑一手、每动一步都会把整段重念一遍。
   */
  const announcement = (() => {
    if (state.running) return ''
    if (state.error !== null) return `这次分析没跑完：${state.error}`
    if (!belongsToThisGame || verdicts.length === 0) return ''
    const worst = topLosses[0]
    const head = `分析完成，已完成 ${verdicts.length} / ${total} 手。`
    if (worst === undefined) return `${head}这一局没有算出亏损的手。`
    return `${head}亏损最大的是第 ${worst.moveIndex + 1} 手：实际 ${formatPoint(worst.move)}，引擎推荐 ${formatPoint(worst.engineMove)}，${verdictLabel(worst)}。`
  })()

  return (
    <Panel title="引擎分析" bodyClassName="space-y-3">
      {/* 结论的出处必须写在最前面：换档位或预算，同一手的结论就可能不同 */}
      <p data-testid="analysis-source" className="text-xs text-faint">
        {DIFFICULTY_LABELS[difficulty]} · {budgetMs}ms · 引擎 {ENGINE_VERSION}
      </p>
      {/*
        任务书 §八 的「技术与来源信息」里点名要有**「分数的含义和局限」**。
        没有这句，「分差约 3 子」会被当成精确值——而它只是棋型评分的粗略换算
        （`analyze.ts` 的 `verdictLabel` 注释写了同一件事，但那是代码注释，
        用户看不到）。分差比的是「两种走法之后」的两个评分；它们不在同一把尺子上
        （一边是必防捷径、或预算内没搜满）时不相减——那样的手写「未算分差」。
      */}
      <p data-testid="analysis-caveat" className="text-xs text-faint">
        分差按棋型评分粗算，不是精确子数；两种走法之后的评分没法用同一把尺子比时，不算分差。
      </p>
      <div ref={stateRef} tabIndex={-1} data-testid="analysis-state" className="space-y-3 outline-none">
        {state.error !== null && state.running === false ? (
          /*
           * 分析失败要**说出来**。原先 `error` 只是躺在 store 里没人渲染，
           * 失败之后界面静默退回「开始分析」按钮——与「从没分析过」长得一模一样。
           * 这是错误态，用 `danger`（§2.2：`warn` 不用在错误上）。
           */
          <>
            <p data-testid="analysis-error" className="text-xs text-danger">
              这次分析没跑完：{state.error}
            </p>
            <Button block variant="primary" onClick={start}>
              重新分析
            </Button>
          </>
        ) : record.moves.length === 0 ? (
          /*
           * 一步都没走就认输：没有可分析的手，不摆那颗「开始分析」。
           * `start` 对这种局面会立刻收尾（`running` 置回 false、`verdicts`
           * 仍为空），面板又渲染回这颗按钮——按下去与没按过长得一模一样，
           * 正是任务书 §二 说的「只有外观、没有实际效果的按钮」。
           */
          <p data-testid="analysis-empty" className="text-xs text-faint">
            这一局没有落子，没有可分析的手。
          </p>
        ) : !state.running && verdicts.length === 0 ? (
          <>
            <p className="text-xs text-faint">
              逐手跑一遍引擎，找出与引擎首选差得最多的几手。分析只读，不会改动棋谱。
            </p>
            <Button block variant="primary" onClick={start}>
              开始分析
            </Button>
          </>
        ) : state.running ? (
          <p className="text-xs text-muted">
            分析中…{' '}
            <span data-testid="analysis-progress">
              {verdicts.length} / {total}
            </span>
          </p>
        ) : (
          <div className="space-y-2">
            <p data-testid="analysis-progress" className="text-xs text-faint">
              已完成 {verdicts.length} / {total} 手
            </p>

            <LossStrip verdicts={verdicts} total={record.moves.length} cursor={cursor} />

            {cursor > 0 && (
              <p data-testid="analysis-current" className="text-xs text-muted">
                当前第 {cursor} 手：
                {/*
                  取不到结论 ≠ 结论是「没亏损」。
                  `verdicts` 里**装着** loss 为 0 的手（`buildVerdict` 总会产出一条，
                  而「与引擎一致」正是 `verdictLabel` 的一个分支），所以取不到只有
                  两种可能：这一手被跳过了（引擎对某个局面答「无棋可走」，
                  `analysisStore` 不编结论，见那边的注释），或者分析没跑到它。
                  两种都该如实说——原先这里一律说成「与引擎一致，没有亏损」，
                  store 拒绝编造，界面替它编了。
                */}
                {currentVerdict === undefined ? '没有分析结果。' : verdictLabel(currentVerdict)}
              </p>
            )}

            {/*
              空榜要说出来。同视界口径下它比以前常见（不可比的手不进榜，捷径量纲造出来的
              假亏损也没了）；跑完了却一片空白，看起来像分析坏了。
            */}
            {topLosses.length === 0 && (
              <p data-testid="analysis-no-loss" className="text-xs text-faint">
                这一局没有算出亏损的手。
              </p>
            )}

            {topLosses.map((verdict) => {
              const selected = verdict.moveIndex === selectedMoveIndex
              // 榜单里的手都有亏损，档位一定取得到；取不到就不画，不编一个
              const level = lossLevel(verdict)
              return (
                <button
                  key={verdict.moveIndex}
                  type="button"
                  data-testid={`verdict-${verdict.moveIndex}`}
                  data-selected={selected}
                  /*
                   * 跳转就是这一行。`moveIndex` 是**零基**的着法序号，
                   * 而 `goTo` 的游标语义是「已看到第几手」——第 17 手之后
                   * 即 cursor = 17 = moveIndex + 1，两者恰好对齐，不需要补丁。
                   */
                  onClick={() => replay.getState().goTo(verdict.moveIndex + 1)}
                  /*
                   * 选中**只改边框，不改底色**。
                   *
                   * 第一版写的是 `border-accent bg-accent-soft`——探针当场报了 16 处
                   * 对比度违规：卡片里那两行是 `text-faint`，铺上 `accent-soft` 之后
                   * 浅色掉到 4.49:1（判据要 4.5）、深色只有 3.91:1。
                   * **换底色却不换文字色**，正是下面否决「给当前手换 tone」的同一条理由，
                   * 结果在另一处又踩了一次。边框变强调色已经够「适度突出」，
                   * 而它一个像素的对比度都不动。
                   */
                  className={cx(
                    'w-full rounded-lg border p-2 text-left transition',
                    selected ? 'border-accent' : 'border-border hover:border-border-strong',
                  )}
                >
                  <div className="flex items-baseline justify-between text-xs">
                    <span className={selected ? 'text-accent' : 'text-muted'}>
                      第 {verdict.moveIndex + 1} 手
                    </span>
                    <span className="inline-flex items-baseline gap-2 text-fg">
                      {level !== null && <LossPips level={level} />}
                      {verdictLabel(verdict)}
                    </span>
                  </div>
                  {/* §3.1：等宽数字（`tabular-nums`）只挂在坐标上，「实际」「引擎推荐」是中文，不挂 */}
                  <div className="mt-1 text-xs text-faint">
                    实际 <span className="tabular-nums">{formatPoint(verdict.move)}</span> · 引擎推荐{' '}
                    <span className="tabular-nums">{formatPoint(verdict.engineMove)}</span>
                  </div>
                  <div className="mt-1 text-xs text-faint">
                    深度 {verdict.engineDepth} · 节点 {verdict.engineNodes} ·{' '}
                    {CONFIDENCE_LABELS[confidenceOf(verdict.reason, verdict.engineDepth)]}
                  </div>
                </button>
              )
            })}
          </div>
        )}
      </div>
      {/*
        常驻的播报节点（不是跑完才挂载：`role="status"` 随内容一起挂载时部分读屏不播报）。
        焦点在上面的分析状态区里，只会读到「分析中…」；结论靠这里念出来。
        分析状态区本身不做成 live region——它里面有每手一变的进度计数与整张榜单。
      */}
      <div role="status" aria-live="polite" data-testid="analysis-announcement" className="sr-only">
        {announcement}
      </div>
    </Panel>
  )
}

function useAnalysis(store: ReturnType<typeof createAnalysisStore>) {
  return useStore(store)
}

function useReplay(store: ReturnType<typeof createReplayStore>) {
  return useStore(store)
}
