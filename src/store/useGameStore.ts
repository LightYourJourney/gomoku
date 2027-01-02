import { createBrowserAiEngine } from '../ai/browserEngine'
import type { GameState } from '../core/game'
import type { Difficulty } from '../ai/types'
import type { GameMode, Player } from '../core/types'
import { REPLY_PAUSE_MS } from '../lib/motion'
import { indexedDbGameRecords, resolveRecordSeq, saveGameReplacing, type GameRecordsStorage } from '../persist/gameRecords'
import { recordContentKey } from '../persist/recordIdentity'
import { loadSessionResult, saveSession } from '../persist/storage'
import { createGameStore, sessionInputOf, type BranchOrigin } from './gameStore'

/**
 * 应用唯一的 AI 引擎实例。
 *
 * 导出它，供复盘页的分析管线与局面编辑器复用**同一个引擎**——落子走落子 Worker，
 * 提示与两种分析走只读 Worker（见 `ai/lanes.ts`），两个 Worker 都在首次请求时
 * 才创建。所有请求靠 `nextRequestId()` 的全局唯一号区分（见 `requestCounter.ts`）。
 */
export const appEngine = createBrowserAiEngine()

export const useGameStore = createGameStore(appEngine, {
  replyPauseMs: REPLY_PAUSE_MS,
  // 终局自动入库。返回 promise 让 store 能把「存上了 / 没存上」如实反映到界面。
  // 替换语义（同一局只留一条，写新与删旧在同一个事务里）在 saveGameReplacing 里。
  onGameEnd: async (input) => {
    const { record, persisted } = await saveGameReplacing(input, input.replacesSeq, {
      independent: input.branchSourceSeq !== null,
      // 入库时间：这局下完的时间。时钟在这里注入，store 与存储层都不读时钟。
      now: Date.now,
    })
    /*
     * 没真正落库（隐私模式退了内存兜底）**不再抛错**：这一局在本次会话里确实存下了，
     * 界面据 `persisted` 说「已存入本次会话」（刷新就没了，列表页的降级横幅里有说明），
     * 比「没能保存这局」更准。
     * 更关键的是号要交出去——「终局 → 悔棋 → 再终局」靠它找旧条替换（`recordNotifier`）。
     */
    return { seq: record.seq, persisted }
  },
  // 恢复一局已结束的存档时回答「这局在不在库里」；存储降级时返回 null，不猜。
  findSavedGame: async (input) => {
    const { records, degraded } = await indexedDbGameRecords.list()
    if (degraded) return null
    // 这一处比对不看难度：终局后改难度照样会自动存档，刷新后拿新难度查就对不上，
    // 界面会谎称「这局不在棋谱库」。代价是同手顺的另一档也算已存。入库去重仍按含难度的身份。
    const key = recordContentKey(input)
    return records.some(
      (record) => recordContentKey({ ...record, difficulty: input.difficulty }) === key,
    )
  },
})

// 分享保存和备份导入走同一入口，事务结束即重查，不必等其他备份分段写完。
export const appGameRecords: GameRecordsStorage = {
  ...indexedDbGameRecords,
  async importMany(records) {
    const result = await indexedDbGameRecords.importMany(records)
    if (result.imported > 0) useGameStore.getState().refreshRestoredRecord()
    return result
  },
}

/**
 * 离开分享预览时把对局接回来：续走 AI，并补上分享通道的恢复（`restore` 的 `resumeAi: false`）
 * 为了不在预览里开库而跳过的那次「这局在不在棋谱库」的查询。少了后一步，恢复出的终局在
 * 这次会话里一直是 `idle`——终局弹窗既不说已存入、也不说不在库里。两步各自幂等。
 */
export function resumeAfterSharePreview(): void {
  const state = useGameStore.getState()
  state.requestAiMove()
  state.refreshRestoredRecord()
}

/** 列表已移除这局，不再显示「已存入」或复盘入口。删除异步返回时也可能已开新局或正在重新入库。 */
export function forgetDeletedRecord(seq: number): void {
  const { recordedSeq, recordSaveState } = useGameStore.getState()
  if (recordedSeq === null) return useGameStore.getState().refreshRestoredRecord()
  if (recordSaveState !== 'saved' && recordSaveState !== 'session') return
  if (resolveRecordSeq(recordedSeq) !== resolveRecordSeq(seq)) return
  useGameStore.setState({ recordedSeq: null, recordSaveState: 'idle' })
}

/**
 * 上一次真正落盘的存档载荷。
 *
 * `subscribe` 没有 selector，任何 state 变化（`aiThinking`、`aiHint`、
 * `recordSaveState`、`aiInfo`…）都会把回调跑一遍。落子一手会连着触发好几次，
 * 每次都 `JSON.stringify` 整条手顺并**同步**写 localStorage。
 *
 * 存档里只有这五项，所以只在它们**真的**变了的时候才写——`game` 是不可变的，
 * 引用比较就够。这既省掉了多余序列化，也省掉了 localStorage 的同步写。
 */
type SessionSnapshot = {
  game: GameState
  mode: GameMode
  humanColor: Player
  difficulty: Difficulty
  branch: BranchOrigin | null
}

let lastSaved: SessionSnapshot | null = null

function snapshotOf(state: SessionSnapshot): SessionSnapshot {
  return {
    game: state.game,
    mode: state.mode,
    humanColor: state.humanColor,
    difficulty: state.difficulty,
    branch: state.branch,
  }
}

function persistSession(state: SessionSnapshot): void {
  const { game, mode, humanColor, difficulty, branch } = state

  if (
    lastSaved !== null &&
    lastSaved.game === game &&
    lastSaved.mode === mode &&
    lastSaved.humanColor === humanColor &&
    lastSaved.difficulty === difficulty &&
    lastSaved.branch === branch
  ) {
    return
  }
  lastSaved = snapshotOf(state)

  // 写失败必须能被看见：存储满/被禁用时不提示，用户会以为刷新后还在。
  const saved = saveSession(sessionInputOf(state))
  useGameStore.getState().setSessionSaveFailed(!saved)
}

/**
 * 应用启动时调用一次。
 *
 * 恢复上次对局要赶在 React 挂载之前：刷新时如果正轮到 AI，恢复动作会立刻发起新的
 * 搜索，界面一挂载就能显示「AI 思考中」，而不是先闪一下空盘再补上。
 *
 * `resumeAi: false` 是分享预览通道：恢复局面（返回应用后状态一致），但不让
 * 打开链接这个动作替用户落子。离开分享页时 `App` 再显式续走。
 */
export function bootstrapStore(options: { readonly resumeAi?: boolean } = {}): void {
  const loaded = loadSessionResult()
  useGameStore.getState().restore(loaded.session, { resumeAi: options.resumeAi })
  if (loaded.error !== null) useGameStore.getState().setSessionError(loaded.error)

  // 先把“已经落盘/恢复”的快照记下来：此后只有存档字段真的变化才写。
  // 否则启动后的第一次无关状态变化（例如进入分享页的 suspendAi）也会写一次
  // localStorage，违背“预览阶段不调用写入 API”。
  lastSaved = snapshotOf(useGameStore.getState())

  useGameStore.subscribe(persistSession)
}
