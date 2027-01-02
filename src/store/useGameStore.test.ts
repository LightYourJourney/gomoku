import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { BLACK, type Point } from '../core/types'
import { __setGameRecordsIndexedDbFactory, indexedDbGameRecords, type GameRecord } from '../persist/gameRecords'
import { loadSessionResult } from '../persist/storage'
import { toBackupFile } from '../persist/transfer/format'
import { parseImportText } from '../persist/transfer/validate'
import { REPLY_PAUSE_MS } from '../lib/motion'
import { appEngine, appGameRecords, bootstrapStore, forgetDeletedRecord, resumeAfterSharePreview, useGameStore } from './useGameStore'

/**
 * 应用单例的装配：终局入库、恢复时查库、自动存档。`gameStore.test.ts` 用的是注入的假回调，
 * 这几处只有走单例才测得到。用本地双人模式，不依赖 Worker。
 */

/** 黑棋第 9 手横向成五。 */
const WIN: readonly Point[] = [
  { x: 3, y: 7 }, { x: 3, y: 9 }, { x: 4, y: 7 }, { x: 4, y: 9 },
  { x: 5, y: 7 }, { x: 5, y: 9 }, { x: 6, y: 7 }, { x: 6, y: 9 },
  { x: 7, y: 7 },
]

const FINISHED = {
  moves: WIN,
  firstPlayer: BLACK,
  mode: 'pvp' as const,
  humanColor: BLACK,
  difficulty: 'easy' as const,
  resignedBy: null,
}

const state = () => useGameStore.getState()
const records = async () => (await indexedDbGameRecords.list()).records

beforeEach(() => {
  vi.restoreAllMocks()
  // 每条用例一个空库
  indexedDB = new IDBFactory()
  __setGameRecordsIndexedDbFactory(null)
  state().newGame({ mode: 'pvp' })
  localStorage.clear()
})

describe('AI 的应手', () => {
  it('引擎立刻答完，AI 的子也要等你的子落定才落', async () => {
    vi.useFakeTimers()
    try {
      const search = vi.spyOn(appEngine, 'search').mockImplementation(async (request) => ({
        requestId: request.requestId, gameVersion: request.gameVersion, move: { x: 8, y: 8 },
        score: 0, depth: 2, nodes: 10, elapsedMs: 1, confidence: 'complete', reason: 'search', candidates: [], urgency: 'normal',
      }))
      state().newGame({ mode: 'pve', humanColor: BLACK })
      state().playHuman({ x: 7, y: 7 })
      expect(search).toHaveBeenCalledTimes(1)

      await vi.advanceTimersByTimeAsync(REPLY_PAUSE_MS - 1)
      expect(state().game.moves).toHaveLength(1)
      await vi.advanceTimersByTimeAsync(1)
      expect(state().game.moves).toHaveLength(2)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('终局入库的内容匹配', () => {
  it('普通对局下出与库里一模一样的一局：替换旧条，不多一条', async () => {
    await indexedDbGameRecords.put(FINISHED)

    for (const point of WIN) state().playHuman(point)
    await vi.waitFor(() => expect(state().recordSaveState).toBe('saved'))

    expect(await records()).toHaveLength(1)
  })

  it('探索分支下出与来源一模一样的一局：另存一条，来源棋谱还在', async () => {
    const { record: source } = await indexedDbGameRecords.put(FINISHED)

    state().startBranch({ source, cursor: 8, mode: 'pvp', humanColor: BLACK, difficulty: 'easy' })
    state().playHuman(WIN[8]!)
    await vi.waitFor(() => expect(state().recordSaveState).toBe('saved'))

    expect((await records()).map((record) => record.seq)).toContain(source.seq)
    expect(await records()).toHaveLength(2)
  })
})

describe('探索分支的降级与补写', () => {
  const outage = () => vi.spyOn(indexedDB, 'open').mockImplementation(() => {
    throw new Error('棋谱库暂时不可用')
  })

  async function finishBranch(source: GameRecord, last: Point, expected: 'saved' | 'session') {
    state().startBranch({ source, cursor: 8, mode: 'pvp', humanColor: BLACK, difficulty: 'easy' })
    state().playHuman(last)
    await vi.waitFor(() => expect(state().recordSaveState).toBe(expected))
    return state().recordedSeq!
  }

  it('分支重走原局，补写后悔棋再下也只替换分支自己', async () => {
    const { record: source } = await indexedDbGameRecords.put(FINISHED)
    const down = outage()
    const alias = await finishBranch(source, WIN[8]!, 'session')
    down.mockRestore()

    const restored = await records()
    const branch = await indexedDbGameRecords.get(alias)
    expect(branch).not.toBeNull()
    expect(branch?.seq).not.toBe(source.seq)
    expect(restored).toHaveLength(2)

    state().undoMove()
    state().playHuman({ x: 2, y: 7 })
    await vi.waitFor(() => expect(state().recordSaveState).toBe('saved'))
    expect(await indexedDbGameRecords.get(source.seq)).toEqual(source)
    expect(await records()).toHaveLength(2)
    expect((await indexedDbGameRecords.get(alias))?.moves.at(-1)).toEqual({ x: 2, y: 7 })
  })

  it('分支已有库号，降级期间改走原局手顺：补写只替换分支原有的那一条', async () => {
    const { record: source } = await indexedDbGameRecords.put(FINISHED)
    const old = await finishBranch(source, { x: 2, y: 7 }, 'saved')

    const down = outage()
    state().undoMove()
    state().playHuman(WIN[8]!)
    await vi.waitFor(() => expect(state().recordSaveState).toBe('session'))
    down.mockRestore()

    const restored = await records()
    expect(restored).toHaveLength(2)
    expect(restored).toContainEqual(source)
    expect(restored.every((record) => record.seq !== old)).toBe(true)
    expect((await indexedDbGameRecords.get(old))?.seq).toBe(restored[0]!.seq)
  })

  it('分支在内存中悔棋、再终局，同批相同手顺的两个分支也各自独立', async () => {
    const { record: source } = await indexedDbGameRecords.put(FINISHED)
    const down = outage()
    for (let i = 0; i < 2; i++) {
      await finishBranch(source, WIN[8]!, 'session')
      state().undoMove()
      state().playHuman({ x: 2, y: 7 })
      await vi.waitFor(() => expect(state().recordSaveState).toBe('session'))
    }
    down.mockRestore()

    expect(await records()).toHaveLength(3)
    expect(await indexedDbGameRecords.get(source.seq)).toEqual(source)
  })

  it('临时分支之后再下一盘同手顺的普通局，不得在内存里提前合并', async () => {
    const { record: source } = await indexedDbGameRecords.put(FINISHED)
    const down = outage()
    const alternate = { x: 2, y: 7 }
    const branch = await finishBranch(source, alternate, 'session')

    state().newGame({ mode: 'pvp', difficulty: 'easy', humanColor: BLACK })
    for (const point of [...WIN.slice(0, 8), alternate]) state().playHuman(point)
    await vi.waitFor(() => expect(state().recordSaveState).toBe('session'))
    expect(await indexedDbGameRecords.get(branch)).not.toBeNull()
    down.mockRestore()

    expect(await records()).toHaveLength(3)
    expect((await indexedDbGameRecords.get(branch))?.seq).not.toBe(
      (await indexedDbGameRecords.get(state().recordedSeq!))?.seq,
    )
  })

  it('库能读但补写失败：同手顺的临时分支也要列出来', async () => {
    await indexedDbGameRecords.put(FINISHED)
    const down = outage()
    const saved = await indexedDbGameRecords.putReplacing(FINISHED, { replacesSeq: null, allowContentMatch: false })
    down.mockRestore()
    const add = vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementationOnce(() => {
      throw new Error('空间不足')
    })

    const list = await indexedDbGameRecords.list()
    add.mockRestore()
    expect(list.degraded).toBe(true)
    expect(list.records).toContainEqual(saved.record)
    expect(list.records).toHaveLength(2)
    expect(await records()).toHaveLength(2)
  })
})

describe('恢复终局时查库', () => {
  const restoreFinished = (difficulty: 'easy' | 'hard') =>
    state().restore({ schemaVersion: 3, ...FINISHED, difficulty })

  it('恢复后补导入同谱，立刻更新“未保存”且不加入历史替换链', async () => {
    restoreFinished('easy')
    await vi.waitFor(() => expect(state().recordSaveState).toBe('absent'))
    await appGameRecords.importMany([FINISHED])
    await vi.waitFor(() => expect(state().recordSaveState).toBe('saved'))
    expect(state().recordedSeq).toBeNull()
  })

  it('恢复终局后删除：仍有同谱才继续报已存，且不会获得可替换的编号', async () => {
    const first = await indexedDbGameRecords.put(FINISHED)
    const second = await indexedDbGameRecords.put(FINISHED)
    restoreFinished('easy')
    await vi.waitFor(() => expect(state().recordSaveState).toBe('saved'))
    for (const row of [first, second]) {
      await indexedDbGameRecords.delete(row.record.seq)
      forgetDeletedRecord(row.record.seq)
      await vi.waitFor(() => expect(state().recordSaveState).toBe(row === first ? 'saved' : 'absent'))
      expect(state().recordedSeq).toBeNull()
    }
  })

  it('同一恢复局的早期查库结果不能覆盖删除后的新结论', async () => {
    const row = await indexedDbGameRecords.put(FINISHED)
    const old = await indexedDbGameRecords.list()
    let release!: () => void
    const held = new Promise<void>((resolve) => { release = resolve })
    vi.spyOn(indexedDbGameRecords, 'list').mockImplementationOnce(async () => { await held; return old })
    restoreFinished('easy')
    await indexedDbGameRecords.delete(row.record.seq)
    forgetDeletedRecord(row.record.seq)
    release()
    await vi.waitFor(() => expect(state().recordSaveState).toBe('absent'))
    expect(state().recordedSeq).toBeNull()
  })

  it('终局后改过难度再刷新：同一手顺仍算已在库里', async () => {
    await indexedDbGameRecords.put(FINISHED)

    restoreFinished('hard')

    await vi.waitFor(() => expect(state().recordSaveState).toBe('saved'))
  })

  it('存储降级时不下结论（不说「不在棋谱库」）', async () => {
    const list = vi
      .spyOn(indexedDbGameRecords, 'list')
      .mockResolvedValue({ records: [], degraded: true, skipped: 0 })

    restoreFinished('easy')
    await vi.waitFor(() => expect(list).toHaveBeenCalled())
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(state().recordSaveState).toBe('idle')
  })
})

describe('离开分享预览', () => {
  // 分享通道的恢复：不续走 AI、不开库查「在不在棋谱库」（预览阶段不碰本地库）。
  const restoreForPreview = (session: typeof FINISHED) =>
    state().restore({ schemaVersion: 3, ...session }, { resumeAi: false })
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

  it('恢复的是终局：预览期间不查库，离开时补查——在库里就说已存', async () => {
    await indexedDbGameRecords.put(FINISHED)
    const list = vi.spyOn(indexedDbGameRecords, 'list')
    restoreForPreview(FINISHED)
    await settle()
    expect(list).not.toHaveBeenCalled()
    expect(state().recordSaveState).toBe('idle')

    resumeAfterSharePreview()

    await vi.waitFor(() => expect(state().recordSaveState).toBe('saved'))
    // 与刷新后恢复同一口径：知道在库里，但不拿编号，不进替换链。
    expect(state().recordedSeq).toBeNull()
  })

  it('恢复的是终局、库里没有：离开时如实说不在棋谱库', async () => {
    restoreForPreview(FINISHED)

    resumeAfterSharePreview()

    await vi.waitFor(() => expect(state().recordSaveState).toBe('absent'))
  })

  it('恢复的是进行中的对局：不查库，状态保持 idle', async () => {
    const list = vi.spyOn(indexedDbGameRecords, 'list')
    restoreForPreview({ ...FINISHED, moves: WIN.slice(0, 4) })

    resumeAfterSharePreview()
    await settle()

    expect(list).not.toHaveBeenCalled()
    expect(state().recordSaveState).toBe('idle')
    expect(state().game.moves).toHaveLength(4)
  })
})

describe('0 手棋谱开出的分支', () => {
  it('落子后刷新读回同一局与分支来源，完整备份里会话段也在', async () => {
    // 空盘认输是合法的一局，会进棋谱库
    const { record: source } = await indexedDbGameRecords.put({ ...FINISHED, moves: [], resignedBy: BLACK })
    bootstrapStore()
    expect(
      state().startBranch({ source, cursor: 0, mode: 'pvp', humanColor: BLACK, difficulty: 'easy' }),
    ).toEqual({ ok: true })
    state().playHuman({ x: 7, y: 7 })
    state().playHuman({ x: 8, y: 8 })
    const { game, branch } = state()
    expect(branch).toMatchObject({ sourceSeq: source.seq, cursor: 0, sourceMoves: 0 })

    const loaded = loadSessionResult()
    expect(loaded.error).toBeNull()
    expect(loaded.session?.moves).toEqual(game.moves)
    expect(loaded.session?.branch).toEqual(branch)

    const parsed = parseImportText(JSON.stringify(toBackupFile({ games: [], session: loaded.session })))
    if (!parsed.ok || parsed.kind !== 'backup') throw new Error('应解析为备份')
    expect(parsed.session?.branch).toEqual(branch)
  })
})
