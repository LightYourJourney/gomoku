import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { BLACK, type Point } from '../core/types'
import { __setGameRecordsIndexedDbFactory, indexedDbGameRecords } from '../persist/gameRecords'
import { loadSessionResult } from '../persist/storage'
import { toBackupFile } from '../persist/transfer/format'
import { parseImportText } from '../persist/transfer/validate'
import { bootstrapStore, useGameStore } from './useGameStore'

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

describe('恢复终局时查库', () => {
  const restoreFinished = (difficulty: 'easy' | 'hard') =>
    state().restore({ schemaVersion: 3, ...FINISHED, difficulty })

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
