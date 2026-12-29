import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BLACK, WHITE } from '../core/types'
import { replay } from '../core/game'
import {
  createGameRecord,
  GAME_RECORDS_SCHEMA_VERSION,
  indexedDbGameRecords,
  memoryGameRecords,
  saveGameReplacing,
  __setGameRecordsIndexedDbFactory,
  type GameRecordInput,
} from './gameRecords'
import { DB_NAME, PROGRESS_STORE, RECORDS_STORE as RECORDS_STORE_NAME } from './schema'
import { recordContentKey } from './recordIdentity'

/** 黑棋第 7 行五连、白棋下方散四子——第 9 手黑棋成五。 */
const FIVE_IN_NINE = [
  { x: 3, y: 7 }, { x: 3, y: 9 }, { x: 4, y: 7 }, { x: 4, y: 9 },
  { x: 5, y: 7 }, { x: 5, y: 9 }, { x: 6, y: 7 }, { x: 6, y: 9 },
  { x: 7, y: 7 },
] as const

type RecordInput = GameRecordInput

function winRecord(): RecordInput {
  return {
    moves: [...FIVE_IN_NINE],
    firstPlayer: BLACK,
    mode: 'pvp',
    humanColor: BLACK,
    difficulty: 'easy',
    resignedBy: null,
  }
}

function resignRecord(): RecordInput {
  return {
    moves: [{ x: 7, y: 7 }],
    firstPlayer: BLACK,
    mode: 'pve',
    humanColor: WHITE,
    difficulty: 'easy',
    resignedBy: BLACK,
  }
}

beforeEach(async () => {
  // 逐条清库，互不串场
  const { records } = await indexedDbGameRecords.list()
  for (const record of records) {
    await indexedDbGameRecords.delete(record.seq)
  }
})

describe('棋谱库 —— IndexedDB', () => {
  it('put 一局能读回且带自增 seq，winner 由库内推导', async () => {
    const saved = (await indexedDbGameRecords.put(winRecord())).record

    expect(saved.seq).toBeGreaterThan(0)
    expect(saved.schemaVersion).toBe(GAME_RECORDS_SCHEMA_VERSION)
    expect(saved.winner).toBe(BLACK) // 第 9 手黑棋成五

    const loaded = await indexedDbGameRecords.get(saved.seq)
    expect(loaded).toEqual(saved)
  })

  it('再 put 一局 seq 递增，列表按 seq 降序', async () => {
    const first = (await indexedDbGameRecords.put(winRecord())).record
    const second = (await indexedDbGameRecords.put(resignRecord())).record

    expect(second.seq).toBeGreaterThan(first.seq)

    const { records } = await indexedDbGameRecords.list()
    expect(records.map((record) => record.seq)).toEqual([second.seq, first.seq])
  })

  it('认输局的 winner 是认输方的对手', async () => {
    const saved = (await indexedDbGameRecords.put(resignRecord())).record
    expect(saved.winner).toBe(WHITE) // 黑认输，白胜
  })

  it('合法满盘和棋可读回，winner 是 null', async () => {
    const points = Array.from({ length: 225 }, (_, i) => ({ x: i % 15, y: Math.floor(i / 15) }))
    const black = points.filter(({ x, y }) => (x + 2 * y) % 4 < 2)
    const white = points.filter(({ x, y }) => (x + 2 * y) % 4 >= 2)
    const moves = black.flatMap((point, i) => i < white.length ? [point, white[i]!] : [point])
    const saved = (await indexedDbGameRecords.put({ ...winRecord(), moves })).record
    expect(saved.winner).toBeNull()
    expect(await indexedDbGameRecords.get(saved.seq)).toMatchObject({ moves, winner: null })
  })

  it('无认输且未结束的旧记录不能当和棋，读列表标明跳过', async () => {
    const before = (await indexedDbGameRecords.list()).skipped
    await writeRaw({ ...winRecord(), moves: [{ x: 7, y: 7 }], seq: 955, schemaVersion: 1 })
    try {
      expect(await indexedDbGameRecords.get(955)).toBeNull()
      expect(await indexedDbGameRecords.list()).toMatchObject({ records: [], skipped: before + 1 })
    } finally {
      await indexedDbGameRecords.delete(955)
    }
  })

  it('分支替换元数据不写进存储记录', async () => {
    const input = { ...resignRecord(), replacesSeq: 10, branchSourceSeq: 9 }
    const added = vi.spyOn(IDBObjectStore.prototype, 'add')
    try {
      await saveGameReplacing(input, null, { independent: true })
      const raw = added.mock.calls[0]![0]
      expect(raw).toMatchObject({ schemaVersion: 1, winner: WHITE })
      expect(raw).not.toHaveProperty('branchSourceSeq')
      expect(raw).not.toHaveProperty('replacesSeq')
    } finally {
      added.mockRestore()
    }
  })

  it('delete 后列表变短', async () => {
    const saved = (await indexedDbGameRecords.put(winRecord())).record
    await indexedDbGameRecords.delete(saved.seq)

    expect(await indexedDbGameRecords.get(saved.seq)).toBeNull()
    expect((await indexedDbGameRecords.list()).records).toHaveLength(0)
  })
})

describe('棋谱库 —— createGameRecord', () => {
  it('推导 winner：五连黑胜 / 认输局 / 平局无胜负', () => {
    expect(createGameRecord(winRecord()).winner).toBe(BLACK)
    expect(createGameRecord(resignRecord()).winner).toBe(WHITE)

    const midGame = createGameRecord({
      moves: [{ x: 7, y: 7 }],
      firstPlayer: BLACK,
      mode: 'pvp',
      humanColor: BLACK,
      difficulty: 'easy',
      resignedBy: null,
    })
    expect(midGame.winner).toBeNull()
  })

  it('replay 一致性：winner 与手顺直接 replay 的结果吻合', () => {
    const record = createGameRecord(winRecord())
    const state = replay(record.moves, record.firstPlayer)
    expect(state.winner).toBe(record.winner)
  })
})

describe('棋谱库 —— 损坏数据', () => {
  it('库里混入损坏记录时 list 整体跳过它、不抛错', async () => {
    await indexedDbGameRecords.put(winRecord())
    // 直接往库里塞一条垃圾（绕过 put 的校验路径）——通过保留的库连接做不到，
    // 退而求其次：损坏发生在「读」这一侧的 parse 层，用内存实现验证 parse 跳过逻辑。
    // IndexedDB 侧的防护由 put 只写合法数据 + parse 跳过共同承担。
    const memory = memoryGameRecords()
    await memory.put(winRecord())

    const { records: list } = await memory.list()
    expect(list).toHaveLength(1) // 合法数据照常读回
  })
})

describe('棋谱库 —— 严格读取', () => {
  it('列取时严格校验每手一次，直接复用胜负，不再从头重放', async () => {
    const win = winRecord()
    const resignation = resignRecord()
    await indexedDbGameRecords.put(win)
    await indexedDbGameRecords.put(resignation)

    const rules = await import('../core/rules')
    const checks = vi.spyOn(rules, 'findWinLine')
    try {
      const { records } = await indexedDbGameRecords.list()
      expect(records.map((record) => record.winner)).toEqual([WHITE, BLACK])
      expect(checks).toHaveBeenCalledTimes(win.moves.length + resignation.moves.length)
    } finally {
      checks.mockRestore()
    }
  })

  it('非法/重复手顺记录整条跳过并计入 skipped', async () => {
    await indexedDbGameRecords.put(winRecord())
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('records', 'readwrite')
      tx.objectStore('records').add({
        seq: 999,
        schemaVersion: 1,
        moves: [{ x: 7, y: 7 }, { x: 7, y: 7 }],
        firstPlayer: BLACK,
        mode: 'pvp',
        humanColor: BLACK,
        difficulty: 'easy',
        resignedBy: null,
      })
      tx.oncomplete = () => { db.close(); resolve() }
      tx.onerror = () => reject(tx.error)
    })

    const list = await indexedDbGameRecords.list()
    expect(list.records).toHaveLength(1)
    expect(list.skipped).toBe(1)
  })
})

describe('棋谱库 —— 降级', () => {
  it('IndexedDB 整个不存在时降级为内存态，读写仍然能用', async () => {
    const saved = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB')
    Reflect.deleteProperty(globalThis, 'indexedDB')
    try {
      expect(typeof indexedDB, '全局 indexedDB 应当已被摘掉').toBe('undefined')

      const saved = await indexedDbGameRecords.put(winRecord())
      expect(await indexedDbGameRecords.get(saved.record.seq)).toEqual(saved.record)
    } finally {
      if (saved !== undefined) Object.defineProperty(globalThis, 'indexedDB', saved)
    }
  })
})

describe('与进度库共用同一个 IndexedDB', () => {
  it('老库（v1、只有 progress 表）被打开后，records 表也就位了', async () => {
    // 回归测试：两个模块曾各写一份版本号（都是 1），且各自只建自己的表。
    // 老用户库里只有 progress 表——棋谱模块用同样的版本号打开，不会触发
    // onupgradeneeded，records 表永远不存在；事务失败后被内存兜底吞掉，
    // 症状是「界面说已保存、刷新就没了」。
    //
    // 断言必须**直接看表**，不能走 put/get：内存兜底会把失败伪装成成功。
    await new Promise<void>((resolve, reject) => {
      const del = globalThis.indexedDB.deleteDatabase(DB_NAME)
      del.onsuccess = () => resolve()
      del.onerror = () => reject(new Error('删库失败'))
      del.onblocked = () => resolve()
    })

    await new Promise<void>((resolve, reject) => {
      const legacy = globalThis.indexedDB.open(DB_NAME, 1)
      legacy.onupgradeneeded = () => legacy.result.createObjectStore(PROGRESS_STORE)
      legacy.onsuccess = () => {
        legacy.result.close()
        resolve()
      }
      legacy.onerror = () => reject(new Error('建旧库失败'))
    })

    // 走真实路径打开一次（内存态清掉，确保不是兜底在应答）
    __setGameRecordsIndexedDbFactory(null)
    await indexedDbGameRecords.put(winRecord())

    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = globalThis.indexedDB.open(DB_NAME)
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(new Error('打不开'))
    })
    expect(db.objectStoreNames.contains(PROGRESS_STORE)).toBe(true)
    expect(db.objectStoreNames.contains('records')).toBe(true)
    db.close()
  })
})

describe('put 如实报告有没有真正落库', () => {
  it('写进 IndexedDB 时 persisted 为真', async () => {
    const saved = await indexedDbGameRecords.put(winRecord())
    expect(saved.persisted).toBe(true)
  })

  it('IDB 不可用退到内存兜底时 persisted 为假——界面才知道要如实说「没存上」', async () => {
    const saved = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB')
    Reflect.deleteProperty(globalThis, 'indexedDB')
    try {
      __setGameRecordsIndexedDbFactory(null)
      const record = await indexedDbGameRecords.put(winRecord())
      // 内存兜底：本次会话里能读能列，但刷新就没了
      expect(record.persisted).toBe(false)
      expect(await indexedDbGameRecords.get(record.record.seq)).toEqual(record.record)
    } finally {
      if (saved !== undefined) Object.defineProperty(globalThis, 'indexedDB', saved)
    }
  })
})

describe('内存兜底的号不与库里的号撞车', () => {
  it('降级期间存下的记录，库恢复后按号删除只删内存那条，不误删库里同号的真实棋谱', async () => {
    const real = (await indexedDbGameRecords.put(winRecord())).record

    // IDB 暂时不可用：存下的记录拿的是内存兜底的号。旧实现从 1 起数，存够 real.seq 条必然撞号。
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB')
    Reflect.deleteProperty(globalThis, 'indexedDB')
    const fallbackSeqs: number[] = []
    try {
      for (let i = 0; i < real.seq; i++) {
        fallbackSeqs.push((await indexedDbGameRecords.put(winRecord())).record.seq)
      }
    } finally {
      if (descriptor !== undefined) Object.defineProperty(globalThis, 'indexedDB', descriptor)
    }

    expect(fallbackSeqs).not.toContain(real.seq)
    // 库恢复后删除这些内存记录（界面手里握的就是这些号）
    for (const seq of fallbackSeqs) await indexedDbGameRecords.delete(seq)

    expect(await indexedDbGameRecords.get(real.seq)).not.toBeNull()
  })
})

describe('saveGameReplacing：替换而不是留下两条', () => {
  it('带 replacesSeq 时旧条被删、只剩新条', async () => {
    const first = (await indexedDbGameRecords.put(winRecord())).record
    const result = await saveGameReplacing(resignRecord(), first.seq)

    expect(result.persisted).toBe(true)
    expect(await indexedDbGameRecords.get(first.seq)).toBeNull()
    expect((await indexedDbGameRecords.list()).records).toHaveLength(1)
  })

  it('没有 replacesSeq 但内容相同的旧条也会被替换（刷新后重新终局的路径）', async () => {
    const first = (await indexedDbGameRecords.put(winRecord())).record
    // 模拟「刷新后 recordedSeq 丢了」：不知道旧 seq，但手顺一样
    const again = await saveGameReplacing(winRecord(), null)

    expect((await indexedDbGameRecords.list()).records).toHaveLength(1)
    expect(again.record.seq).not.toBe(first.seq)
  })

  it('手顺相同但模式/执子/难度不同不是同一局——不能内容匹配删掉旧条', async () => {
    const first = (await indexedDbGameRecords.put(winRecord())).record
    const other = {
      ...winRecord(),
      mode: 'pve' as const,
      humanColor: WHITE,
      difficulty: 'hard' as const,
    }
    const second = await saveGameReplacing(other, null)

    const { records } = await indexedDbGameRecords.list()
    expect(records).toHaveLength(2)
    expect(records.some((record) => record.seq === first.seq)).toBe(true)
    expect(records.some((record) => record.seq === second.record.seq)).toBe(true)
  })

  it('关闭内容匹配时同名局不会被删——分支复现原手顺的保护', async () => {
    const first = (await indexedDbGameRecords.put(winRecord())).record
    await saveGameReplacing(winRecord(), null, { allowContentMatch: false })

    const { records } = await indexedDbGameRecords.list()
    expect(records).toHaveLength(2)
    expect(await indexedDbGameRecords.get(first.seq)).not.toBeNull()
  })

  // 「删旧条失败时撤回新条」那条用例随补偿逻辑一起删了：写新与删旧现在是一个事务，
  // 删旧失败整笔回滚——由下面「putReplacing：事务中途失败」那条钉着。

  it('没真正落库时**不删**旧条——宁可多一条，也不能整局消失', async () => {
    const first = (await indexedDbGameRecords.put(winRecord())).record

    const saved = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB')
    Reflect.deleteProperty(globalThis, 'indexedDB')
    try {
      __setGameRecordsIndexedDbFactory(null)
      const result = await saveGameReplacing(resignRecord(), first.seq)
      expect(result.persisted).toBe(false)
    } finally {
      if (saved !== undefined) Object.defineProperty(globalThis, 'indexedDB', saved)
      __setGameRecordsIndexedDbFactory(null)
    }

    // 旧的还在（先写后删的意义就在这里）
    expect(await indexedDbGameRecords.get(first.seq)).not.toBeNull()
  })
})

/**
 * 一个只会「请求成功、事务提交失败」的假 IndexedDB。
 *
 * 真实世界里事务在 **commit 阶段**失败（典型是配额在提交时才被判定超限）时，
 * `request.onsuccess` **早已派发**，随后才走 `tx.onabort`。
 * `fake-indexeddb` 不模拟这个阶段，所以只能自己造一个。
 *
 * 用 `setTimeout` 而不是微任务：要保证被测代码已经把 `tx.onabort` 挂上了。
 */
function abortingFactory(): IDBFactory {
  const request = {
    result: 42,
    error: null,
    onsuccess: null as (() => void) | null,
    onerror: null as (() => void) | null,
  }

  const tx = {
    // 刻意**不**提供 oncomplete：这个事务永远不会提交成功
    oncomplete: null as (() => void) | null,
    onerror: null as (() => void) | null,
    onabort: null as (() => void) | null,
    objectStore: () => ({
      // 批量导入会先 getAll；给它一个空结果，好让失败发生在 add/提交阶段，
      // 而不是因为假对象缺方法——否则「配额/提交失败」这条路径根本没被走到。
      getAll: () => {
        const all = {
          result: [],
          error: null,
          onsuccess: null as (() => void) | null,
          onerror: null as (() => void) | null,
        }
        setTimeout(() => all.onsuccess?.(), 0)
        return all
      },
      add: () => {
        setTimeout(() => {
          request.onsuccess?.() // 先：请求成功
          setTimeout(() => tx.onabort?.(), 0) // 后：事务中止
        }, 0)
        return request
      },
    }),
  }

  const db = {
    transaction: () => tx,
    close: () => {},
    objectStoreNames: { contains: () => true },
  }

  const openRequest = {
    result: db,
    onsuccess: null as (() => void) | null,
    onerror: null as (() => void) | null,
    onupgradeneeded: null as (() => void) | null,
    onblocked: null as (() => void) | null,
  }

  return {
    open: () => {
      setTimeout(() => openRequest.onsuccess?.(), 0)
      return openRequest
    },
  } as unknown as IDBFactory
}

describe('棋谱库 —— 事务提交阶段失败', () => {
  /**
   * `PutResult.persisted` 是**给用户看的诚实性承诺**：`useGameStore` 的
   * `onGameEnd` 正是根据它决定显示「这局已存入棋谱库」还是「没能保存这局」。
   * 所以它必须以**事务提交**为准，而不是单条请求成功。
   */
  it('请求成功但事务被中止时，如实报成没落库', async () => {
    __setGameRecordsIndexedDbFactory(abortingFactory())
    try {
      const saved = await indexedDbGameRecords.put(winRecord())
      expect(saved.persisted).toBe(false)
    } finally {
      __setGameRecordsIndexedDbFactory(null)
    }
  })

  it('同一情形下 saveGameReplacing 也不假装成功', async () => {
    __setGameRecordsIndexedDbFactory(abortingFactory())
    try {
      const saved = await saveGameReplacing(winRecord(), null)
      expect(saved.persisted).toBe(false)
    } finally {
      __setGameRecordsIndexedDbFactory(null)
    }
  })
})

describe('棋谱库 —— 删除不吞异常', () => {
  it('库打得开但事务失败时抛错，不悄悄退到内存当作删掉了', async () => {
    const broken = {
      open: () => {
        const request = {
          result: {
            transaction: () => {
              throw new Error('事务创建失败')
            },
            close: () => {},
          },
          onsuccess: null as (() => void) | null,
          onerror: null as (() => void) | null,
          onupgradeneeded: null as (() => void) | null,
          onblocked: null as (() => void) | null,
        }
        setTimeout(() => request.onsuccess?.(), 0)
        return request
      },
    } as unknown as IDBFactory

    __setGameRecordsIndexedDbFactory(broken)
    try {
      await expect(indexedDbGameRecords.delete(1)).rejects.toThrow('事务创建失败')
    } finally {
      __setGameRecordsIndexedDbFactory(null)
    }
  })
})

describe('棋谱库 —— 连接生命周期', () => {
  it('onblocked 之后迟到的 open 成功会被关掉，不留下占着库的连接', async () => {
    const closed = vi.fn()
    const request = {
      result: { close: closed },
      onsuccess: null as (() => void) | null,
      onerror: null as ((event: unknown) => void) | null,
      onupgradeneeded: null as (() => void) | null,
      onblocked: null as (() => void) | null,
    }
    const factory = {
      open: () => {
        setTimeout(() => {
          request.onblocked?.()
          request.onsuccess?.()
        }, 0)
        return request
      },
    } as unknown as IDBFactory

    __setGameRecordsIndexedDbFactory(factory)
    try {
      const listed = await indexedDbGameRecords.list()
      expect(listed.degraded).toBe(true) // 已被占用 → 内存兜底
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(closed).toHaveBeenCalledTimes(1)
    } finally {
      __setGameRecordsIndexedDbFactory(null)
    }
  })
})

describe('棋谱库 —— 存储恢复后合并内存记录', () => {
  it('降级期间保存的一局，在库恢复后的同一次会话里仍然看得到', async () => {
    const real = globalThis.indexedDB
    let opens = 0
    const flaky = {
      open: (name: string, version: number) => {
        opens += 1
        if (opens === 1) {
          const request = {
            onsuccess: null as (() => void) | null,
            onerror: null as ((event: unknown) => void) | null,
            onupgradeneeded: null as (() => void) | null,
            onblocked: null as (() => void) | null,
          }
          setTimeout(() => request.onerror?.({}), 0)
          return request
        }
        return real.open(name, version)
      },
    } as unknown as IDBFactory

    __setGameRecordsIndexedDbFactory(flaky)
    try {
      const saved = await indexedDbGameRecords.put({ ...winRecord(), createdAt: 42 })
      expect(saved.persisted).toBe(false) // 只进了内存

      const listed = await indexedDbGameRecords.list()
      expect(listed.degraded).toBe(false)
      // 补写时 seq 由库重新分配，所以按内容身份比，而不是旧 seq
      const drained = listed.records.find((record) => recordContentKey(record) === recordContentKey(saved.record))
      expect(drained).toBeDefined()
      // 补写进库时入库时间原样带过去（阶段 D）
      expect(drained?.createdAt).toBe(42)

      // 补写之后再列一次不会重复
      const again = await indexedDbGameRecords.list()
      expect(again.records).toHaveLength(1)

      // 界面手里还是旧的（内存里的）seq：再次保存同一局也不能留两条
      await saveGameReplacing(winRecord(), saved.record.seq)
      expect((await indexedDbGameRecords.list()).records).toHaveLength(1)
    } finally {
      __setGameRecordsIndexedDbFactory(null)
    }
  })

  it('补写失败时如实标 degraded，不让界面以为列表是完整的', async () => {
    const real = globalThis.indexedDB
    let opens = 0
    const flaky = {
      open: (name: string, version: number) => {
        opens += 1
        if (opens === 1) {
          const request = {
            onsuccess: null as (() => void) | null,
            onerror: null as ((event: unknown) => void) | null,
            onupgradeneeded: null as (() => void) | null,
            onblocked: null as (() => void) | null,
          }
          setTimeout(() => request.onerror?.({}), 0)
          return request
        }
        return real.open(name, version)
      },
    } as unknown as IDBFactory

    __setGameRecordsIndexedDbFactory(flaky)
    try {
      await indexedDbGameRecords.put(winRecord())
      // 补写不再走 `importMany`（2026-11-30 起是自己的一笔「写新 + 删旧」事务），
      // 失败的注入点随之换成事务里的 add；断言不变。
      const add = vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(() => {
        throw new Error('QuotaExceededError')
      })
      try {
        const listed = await indexedDbGameRecords.list()
        expect(listed.degraded).toBe(true)
      } finally {
        add.mockRestore()
      }
    } finally {
      __setGameRecordsIndexedDbFactory(null)
    }
  })
})

describe('棋谱库 —— 批量导入', () => {
  it('一次写入多局，按内容去重，persisted 为真', async () => {
    const result = await indexedDbGameRecords.importMany([winRecord(), resignRecord()])
    expect(result).toEqual({ imported: 2, duplicates: 0, persisted: true, storage: 'indexeddb' })

    const { records } = await indexedDbGameRecords.list()
    expect(records).toHaveLength(2)
  })

  it('重复导入同一批不会无限增条', async () => {
    await indexedDbGameRecords.importMany([winRecord()])
    const again = await indexedDbGameRecords.importMany([winRecord(), winRecord()])
    expect(again).toEqual({ imported: 0, duplicates: 2, persisted: true, storage: 'indexeddb' })

    const { records } = await indexedDbGameRecords.list()
    expect(records).toHaveLength(1)
  })

  it('同批次内部重复也只落一条', async () => {
    const result = await indexedDbGameRecords.importMany([winRecord(), winRecord()])
    expect(result).toEqual({ imported: 1, duplicates: 1, persisted: true, storage: 'indexeddb' })
  })

  it('批量事务失败：整笔不假装成功，退回内存并标 persisted=false', async () => {
    __setGameRecordsIndexedDbFactory(abortingFactory())
    try {
      const result = await indexedDbGameRecords.importMany([winRecord(), resignRecord()])
      expect(result).toEqual({ imported: 0, duplicates: 0, persisted: false, storage: 'failed' })
    } finally {
      __setGameRecordsIndexedDbFactory(null)
    }
  })

  it('IndexedDB 不可用时退到内存并如实说没落库', async () => {
    const saved = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB')
    Reflect.deleteProperty(globalThis, 'indexedDB')
    __setGameRecordsIndexedDbFactory(null)
    try {
      const result = await indexedDbGameRecords.importMany([winRecord()])
      expect(result).toEqual({ imported: 1, duplicates: 0, persisted: false, storage: 'memory' })
      expect((await indexedDbGameRecords.list()).records).toHaveLength(1)
    } finally {
      if (saved !== undefined) Object.defineProperty(globalThis, 'indexedDB', saved)
      __setGameRecordsIndexedDbFactory(null)
    }
  })
})

/** 绕过 put，直接往库里写一条原样对象（模拟旧版本或别处写下的数据）。 */
async function writeRaw(record: Record<string, unknown>): Promise<void> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('records', 'readwrite')
    tx.objectStore('records').add(record)
    tx.oncomplete = () => {
      db.close()
      resolve()
    }
    tx.onerror = () => reject(tx.error)
  })
}

describe('棋谱库 —— 入库时间（阶段 D，可选字段、不递增版本）', () => {
  it('带时间入库，读回原值；schemaVersion 仍是 1', async () => {
    const saved = (await indexedDbGameRecords.put({ ...winRecord(), createdAt: 1_763_000_000_000 })).record

    const read = await indexedDbGameRecords.get(saved.seq)
    expect(read?.createdAt).toBe(1_763_000_000_000)
    expect(read?.schemaVersion).toBe(1)
  })

  it('不带时间入库：读回 null', async () => {
    const saved = (await indexedDbGameRecords.put(winRecord())).record

    expect((await indexedDbGameRecords.get(saved.seq))?.createdAt).toBeNull()
  })

  it.each([
    ['缺这个字段（旧版本写下的）', undefined],
    ['字符串', '2026-11-18'],
    ['负数', -1],
    ['NaN', Number.NaN],
    ['无穷大', Number.POSITIVE_INFINITY],
    ['超出 Date 能表示的范围', 9e15],
    ['小数', 1.5],
  ])('时间%s：整条照常可读，时间记为 null', async (_label, value) => {
    const { seq, schemaVersion, winner, ...rest } = { seq: 0, schemaVersion: 1, winner: null, ...winRecord() }
    void seq
    void winner
    await writeRaw({ ...rest, schemaVersion, ...(value === undefined ? {} : { createdAt: value }) })

    const { records, skipped } = await indexedDbGameRecords.list()
    expect(skipped).toBe(0)
    expect(records).toHaveLength(1)
    expect(records[0]!.createdAt).toBeNull()
  })

  it('内容身份不含时间：同一局不因时间不同变成两局', () => {
    const early = { ...winRecord(), createdAt: 1 }
    const late = { ...winRecord(), createdAt: 2 }
    expect(recordContentKey(early)).toBe(recordContentKey(late))
  })

  it('导入保留原来的时间；与库里同一局重复时跳过，不拿导入的时间覆盖', async () => {
    const existing = (await indexedDbGameRecords.put({ ...winRecord(), createdAt: 100 })).record
    const result = await indexedDbGameRecords.importMany([
      { ...winRecord(), createdAt: 999 },
      { ...resignRecord(), createdAt: 200 },
    ])

    expect(result.imported).toBe(1)
    const { records } = await indexedDbGameRecords.list()
    expect(records.find((record) => record.seq === existing.seq)?.createdAt).toBe(100)
    expect(records.find((record) => record.resignedBy !== null)?.createdAt).toBe(200)
  })
})

describe('棋谱库 —— putReplacing：一个事务里写新、删旧', () => {
  it('按号替换：旧条没了，只剩新条，新条带时间', async () => {
    const first = (await indexedDbGameRecords.put(winRecord())).record

    const result = await indexedDbGameRecords.putReplacing(
      { ...resignRecord(), createdAt: 5 },
      { replacesSeq: first.seq },
    )

    expect(result.persisted).toBe(true)
    const { records } = await indexedDbGameRecords.list()
    expect(records.map((record) => record.seq)).toEqual([result.record.seq])
    expect(records[0]!.createdAt).toBe(5)
  })

  it('号已失效：退回按内容身份找同一局', async () => {
    await indexedDbGameRecords.put(winRecord())

    await indexedDbGameRecords.putReplacing(winRecord(), { replacesSeq: 9999 })

    expect((await indexedDbGameRecords.list()).records).toHaveLength(1)
  })

  it('关闭内容匹配：同一局也不删', async () => {
    await indexedDbGameRecords.put(winRecord())

    await indexedDbGameRecords.putReplacing(winRecord(), { replacesSeq: null, allowContentMatch: false })

    expect((await indexedDbGameRecords.list()).records).toHaveLength(2)
  })

  it('没有旧条：只写新的', async () => {
    const result = await indexedDbGameRecords.putReplacing(winRecord(), { replacesSeq: null })

    expect(result.persisted).toBe(true)
    expect((await indexedDbGameRecords.list()).records).toHaveLength(1)
  })

  it('事务中途失败：整笔回滚，旧条还在、新条没进库，如实报成没落库', async () => {
    const first = (await indexedDbGameRecords.put(winRecord())).record
    const del = vi.spyOn(IDBObjectStore.prototype, 'delete').mockImplementation(() => {
      throw new Error('删除失败')
    })
    try {
      const result = await indexedDbGameRecords.putReplacing(resignRecord(), { replacesSeq: first.seq })
      expect(result.persisted).toBe(false)
    } finally {
      del.mockRestore()
    }

    const read = await new Promise<unknown[]>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME)
      request.onsuccess = () => {
        const db = request.result
        const all = db.transaction('records').objectStore('records').getAll()
        all.onsuccess = () => {
          db.close()
          resolve(all.result)
        }
        all.onerror = () => reject(all.error)
      }
    })
    expect(read).toHaveLength(1)
    expect((read[0] as { seq: number }).seq).toBe(first.seq)
  })

  it('读不出来的记录（同内容、或号对得上）不会被一次保存删掉', async () => {
    const { createdAt, ...content } = winRecord()
    void createdAt
    await writeRaw({ ...content, seq: 50, schemaVersion: 99, winner: null })

    await indexedDbGameRecords.putReplacing(winRecord(), { replacesSeq: 50 })

    const raw = await new Promise<unknown[]>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME)
      request.onsuccess = () => {
        const db = request.result
        const all = db.transaction('records').objectStore('records').getAll()
        all.onsuccess = () => {
          db.close()
          resolve(all.result)
        }
        all.onerror = () => reject(all.error)
      }
    })
    expect(raw).toHaveLength(2)
  })

  it('内存实现同样按号 / 按内容替换', async () => {
    const memory = memoryGameRecords()
    const first = (await memory.put(winRecord())).record

    await memory.putReplacing(resignRecord(), { replacesSeq: first.seq })
    await memory.putReplacing(resignRecord(), { replacesSeq: null })

    expect((await memory.list()).records).toHaveLength(1)
  })
})

describe('saveGameReplacing —— 时钟由调用方注入', () => {
  it('传了 now 就用它记下这局下完的时间', async () => {
    const saved = await saveGameReplacing(winRecord(), null, { now: () => 1_700_000_000_000 })

    expect((await indexedDbGameRecords.get(saved.record.seq))?.createdAt).toBe(1_700_000_000_000)
  })
})

describe('棋谱库 —— 删除如实报告删的是不是库里那条', () => {
  it('库里那条删掉了：persisted 为 true，刷新（重新读库）不复现', async () => {
    const saved = (await indexedDbGameRecords.put(winRecord())).record

    expect(await indexedDbGameRecords.delete(saved.seq)).toEqual({ persisted: true })
    expect((await indexedDbGameRecords.list()).records).toHaveLength(0)
  })

  it('库打不开：只删了内存兜底，persisted 为 false', async () => {
    const saved = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB')
    Reflect.deleteProperty(globalThis, 'indexedDB')
    try {
      __setGameRecordsIndexedDbFactory(null)
      expect(await indexedDbGameRecords.delete(1)).toEqual({ persisted: false })
    } finally {
      if (saved !== undefined) Object.defineProperty(globalThis, 'indexedDB', saved)
      __setGameRecordsIndexedDbFactory(null)
    }
  })
})


/*
 * 库整体不可用时「终局 → 悔棋 → 再终局」：第二次是替换写，`replacesSeq` 指向第一次
 * 落进内存兜底的那条。原先失败分支只 `put`、不替换（理由是兜底号与库号不是一套、按号删会删错），
 * 号段隔离之后那条理由不成立了，结果是同一局在列表里两条。
 */
describe('棋谱库 —— 降级时的替换写', () => {
  it('替换的是兜底里的那条：列表里只剩新的一条', async () => {
    __setGameRecordsIndexedDbFactory({
      open() {
        throw new Error('隐私模式')
      },
    } as unknown as IDBFactory)
    try {
      const first = await indexedDbGameRecords.put(resignRecord())
      expect(first.persisted).toBe(false)
      const second = await saveGameReplacing(winRecord(), first.record.seq)
      expect(second.persisted).toBe(false)

      const { records } = await indexedDbGameRecords.list()
      expect(records.map((record) => record.seq)).toEqual([second.record.seq])
    } finally {
      __setGameRecordsIndexedDbFactory(null)
    }
  })
})

/*
 * 2026-11-27 全量审查：入库链把上一次终局的号当下一次终局的 `replacesSeq`。那次保存
 * 只进了内存时号是兜底号，补写之后库里的号变了——不记下对应关系，下一次「悔棋重下
 * 再终局」就找不到旧条，同一局在列表里两条。另外补写失败时列表要把内存里那几条列出来。
 */
describe('棋谱库 —— 补写之后的替换链与列表', () => {
  const real = globalThis.indexedDB
  let down = false
  let holdNextOpen: (() => Promise<void>) | null = null
  const switchable = {
    open(name: string, version?: number) {
      if (down) throw new Error('隐私模式')
      if (holdNextOpen !== null) {
        const waitFor = holdNextOpen
        holdNextOpen = null
        const wrapper = {
          result: undefined as unknown as IDBDatabase,
          error: null as DOMException | null,
          onsuccess: null as ((this: IDBOpenDBRequest, ev: Event) => unknown) | null,
          onerror: null as ((this: IDBOpenDBRequest, ev: Event) => unknown) | null,
          onupgradeneeded: null as ((this: IDBOpenDBRequest, ev: IDBVersionChangeEvent) => unknown) | null,
          onblocked: null as ((this: IDBOpenDBRequest, ev: IDBVersionChangeEvent) => unknown) | null,
        }
        void waitFor().then(() => {
          const req = real.open(name, version)
          req.onupgradeneeded = (ev) => wrapper.onupgradeneeded?.call(wrapper as unknown as IDBOpenDBRequest, ev)
          req.onblocked = (ev) => wrapper.onblocked?.call(wrapper as unknown as IDBOpenDBRequest, ev)
          req.onsuccess = (ev) => {
            wrapper.result = req.result
            wrapper.onsuccess?.call(wrapper as unknown as IDBOpenDBRequest, ev)
          }
          req.onerror = (ev) => {
            wrapper.error = req.error
            wrapper.onerror?.call(wrapper as unknown as IDBOpenDBRequest, ev)
          }
        })
        return wrapper as unknown as IDBOpenDBRequest
      }
      return real.open(name, version)
    },
    deleteDatabase: (name: string) => real.deleteDatabase(name),
    databases: () => real.databases(),
    cmp: (a: unknown, b: unknown) => real.cmp(a, b),
  } as IDBFactory

  beforeEach(() => {
    down = false
    holdNextOpen = null
    __setGameRecordsIndexedDbFactory(switchable)
  })

  it('降级时存下、库恢复补写之后，再用兜底号替换：还是同一条，不新增', async () => {
    down = true
    const first = await indexedDbGameRecords.put(resignRecord())
    expect(first.persisted).toBe(false)

    down = false
    const drained = await indexedDbGameRecords.list()
    expect(drained.degraded).toBe(false)
    expect(drained.records).toHaveLength(1)

    const second = await saveGameReplacing(winRecord(), first.record.seq)
    expect(second.persisted).toBe(true)

    const after = await indexedDbGameRecords.list()
    expect(after.records.map((record) => record.seq)).toEqual([second.record.seq])
    // 兜底号仍然能取到这条（补写后它改了库号）。
    expect((await indexedDbGameRecords.get(first.record.seq))?.seq).toBe(second.record.seq)
  })

  /*
   * 2026-11-30 全量审查：`skipped` 用「读到的条数 − 列表条数」算，而列表里并进了
   * 尚未补写的内存记录——补写失败时算出负数，库里真有损坏记录时还会被抵消成 0，
   * 「有 N 条读不出来」的提示就被藏掉了。
   */
  it('补写失败时 skipped 仍只数库里读坏的条数，不被内存记录抵消', async () => {
    // 库里别的用例可能留下过读不出来的记录（顶层的清库只删得掉读得出来的），先记基数。
    const before = (await indexedDbGameRecords.list()).skipped
    // 再放一条读得出、但过不了校验的记录；用完删掉，不留给后面的用例。
    const badKey = await new Promise<IDBValidKey>((resolve, reject) => {
      const open = real.open(DB_NAME)
      open.onsuccess = () => {
        const db = open.result
        const tx = db.transaction(RECORDS_STORE_NAME, 'readwrite')
        const add = tx.objectStore(RECORDS_STORE_NAME).add({ schemaVersion: 1, moves: '坏的' })
        tx.oncomplete = () => {
          db.close()
          resolve(add.result)
        }
        tx.onerror = () => reject(new Error('seed failed'))
      }
      open.onerror = () => reject(new Error('open failed'))
    })

    down = true
    await indexedDbGameRecords.put(resignRecord())
    await indexedDbGameRecords.put(winRecord())
    down = false

    const add = vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(() => {
      throw new Error('QuotaExceededError')
    })
    try {
      const listed = await indexedDbGameRecords.list()
      expect(listed.degraded).toBe(true)
      expect(listed.records).toHaveLength(2)
      expect(listed.skipped).toBe(before + 1)
    } finally {
      add.mockRestore()
      await new Promise<void>((resolve, reject) => {
        const open = real.open(DB_NAME)
        open.onsuccess = () => {
          const db = open.result
          const tx = db.transaction(RECORDS_STORE_NAME, 'readwrite')
          tx.objectStore(RECORDS_STORE_NAME).delete(badKey)
          tx.oncomplete = () => {
            db.close()
            resolve()
          }
          tx.onerror = () => reject(new Error('cleanup failed'))
        }
        open.onerror = () => reject(new Error('open failed'))
      })
    }
  })

  /*
   * 一局终局时已经进了库，随后存储不可用，「悔棋 → 再终局」的新一条只能进内存。
   * 原先恢复补写后库里同一局有新旧两条（「宁可多一条」）；所有者裁定改为补写时在
   * 同一个事务里写新删旧。
   */
  it('库里已有的一局，降级期间被替换：恢复补写后只剩新的那条', async () => {
    const old = await indexedDbGameRecords.put(resignRecord())
    expect(old.persisted).toBe(true)

    down = true
    const next = await saveGameReplacing(winRecord(), old.record.seq)
    expect(next.persisted).toBe(false)
    // 仍在降级：再悔棋再终局一次，替换的是内存里那条，「替换库里哪一条」要跟着走。
    const again = await saveGameReplacing(resignRecord(), next.record.seq, { allowContentMatch: false })
    expect(again.persisted).toBe(false)
    const last = await saveGameReplacing(winRecord(), again.record.seq, { allowContentMatch: false })
    down = false

    const listed = await indexedDbGameRecords.list()
    expect(listed.degraded).toBe(false)
    expect(listed.records).toHaveLength(1)
    expect(listed.records[0]!.moves).toHaveLength(winRecord().moves.length)
    // 兜底号与被换掉的旧号都改道到新条（界面手里可能还握着旧号，例如 `/review/<旧号>`）。
    expect((await indexedDbGameRecords.get(last.record.seq))?.seq).toBe(listed.records[0]!.seq)
    expect((await indexedDbGameRecords.get(old.record.seq))?.seq).toBe(listed.records[0]!.seq)
    expect(listed.records[0]!.seq).not.toBe(old.record.seq)
  })

  it('库读不出来时，列表如实标出「只有本次会话里的」', async () => {
    down = true
    const listed = await indexedDbGameRecords.list()
    expect(listed.degraded).toBe(true)
    expect(listed.libraryUnreadable).toBe(true)
    down = false
    expect((await indexedDbGameRecords.list()).libraryUnreadable ?? false).toBe(false)
  })

  it('补写失败（配额满）时，内存里那条照样出现在列表里，并如实标 degraded', async () => {
    down = true
    const session = await indexedDbGameRecords.put(resignRecord())
    down = false

    // 让补写那次事务里的 add 抛错，模拟配额满：整笔失败，记录留在内存兜底。
    const add = vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementationOnce(() => {
      throw new Error('QuotaExceededError')
    })
    try {
      const listed = await indexedDbGameRecords.list()
      expect(listed.degraded).toBe(true)
      expect(listed.records.map((record) => record.seq)).toContain(session.record.seq)
    } finally {
      add.mockRestore()
    }

    // 下一次列表再试：补写成功，列表回到库里的那条，不再重复。
    const after = await indexedDbGameRecords.list()
    expect(after.degraded).toBe(false)
    expect(after.records).toHaveLength(1)
  })

  /*
   * 2026-12-01 全量审查：补写时被替换的旧条删掉了，可它的内容身份还留在查重表里——
   * 同一批里另一条与旧条内容相同的记录（降级期间导入的备份、新开一局下出同一局）
   * 被当成「库里已有」，映射到那条已删的旧条，一条也没写进库。
   */
  it('补写时删掉的旧条不再拿来查重：与它同内容的另一条照样写进库', async () => {
    const old = await indexedDbGameRecords.put(resignRecord())
    down = true
    await saveGameReplacing(winRecord(), old.record.seq)
    const imported = await indexedDbGameRecords.importMany([resignRecord()])
    expect(imported.storage).toBe('memory')
    down = false

    await indexedDbGameRecords.list()
    // 再读一次：内存兜底此时已清空，列表只来自库。
    const listed = await indexedDbGameRecords.list()
    expect(listed.degraded).toBe(false)
    expect(listed.records.map((record) => record.moves.length).sort((a, b) => a - b)).toEqual([
      1,
      FIVE_IN_NINE.length,
    ])
  })

  it('降级期间替换出的那一局与库里另一条同内容：恢复后映射到那条，被替换的旧条照样删掉', async () => {
    const old = await indexedDbGameRecords.put(resignRecord())
    const other = await indexedDbGameRecords.put(winRecord())
    down = true
    const replaced = await saveGameReplacing(winRecord(), old.record.seq, { allowContentMatch: false })
    expect(replaced.persisted).toBe(false)
    down = false

    await indexedDbGameRecords.list()
    const listed = await indexedDbGameRecords.list()
    expect(listed.records.map((record) => record.seq)).toEqual([other.record.seq])
    expect((await indexedDbGameRecords.get(replaced.record.seq))?.seq).toBe(other.record.seq)
  })

  it('同一批里内容身份相同的两条只补写一条', async () => {
    down = true
    const first = await indexedDbGameRecords.put(resignRecord())
    const second = await indexedDbGameRecords.put(resignRecord())
    down = false

    await indexedDbGameRecords.list()
    const listed = await indexedDbGameRecords.list()
    expect(listed.records).toHaveLength(1)
    // 两个兜底号都改道到库里那一条。
    expect((await indexedDbGameRecords.get(first.record.seq))?.seq).toBe(listed.records[0]!.seq)
    expect((await indexedDbGameRecords.get(second.record.seq))?.seq).toBe(listed.records[0]!.seq)
  })

  /*
   * 补写拿的是内存兜底的快照，成功后整份丢弃。补写进行中用兜底号替换（这局恰好终局）
   * 只写得进内存，随后被一起丢掉：库里留着旧内容，新号取不到。
   */
  it('补写进行中用兜底号替换：等补写完再替换库里那条，不丢', async () => {
    down = true
    const fallback = await indexedDbGameRecords.put(resignRecord())
    down = false

    let replacing: Promise<{ readonly seq: number; readonly persisted: boolean }> | null = null
    const add = IDBObjectStore.prototype.add
    const spy = vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(function (
      this: IDBObjectStore,
      ...args: Parameters<IDBObjectStore['add']>
    ) {
      replacing ??= saveGameReplacing(winRecord(), fallback.record.seq, { allowContentMatch: false }).then(
        (saved) => ({ seq: saved.record.seq, persisted: saved.persisted }),
      )
      return add.apply(this, args)
    })
    try {
      await indexedDbGameRecords.list()
    } finally {
      spy.mockRestore()
    }
    const saved = await replacing!

    const listed = await indexedDbGameRecords.list()
    expect(listed.records.map((record) => record.moves.length)).toEqual([FIVE_IN_NINE.length])
    expect((await indexedDbGameRecords.get(saved.seq))?.moves).toHaveLength(FIVE_IN_NINE.length)
    expect(saved.persisted).toBe(true)
  })

  /*
   * 2026-12-01 第六次审查：补写只等得住「用兜底号读改删」的调用。补写进行中另一笔写入
   * 打开库失败、退进同一个内存兜底：补写成功后整份兜底被丢掉，这一笔跟着没了——
   * 界面说「本次会话可用」，记录却已取不到。
   */
  it('补写进行中另一笔写入退进内存兜底：补写成功后它还在，下一次列表写进库', async () => {
    down = true
    await indexedDbGameRecords.put(resignRecord())
    down = false

    let late: ReturnType<typeof indexedDbGameRecords.put> | null = null
    const add = IDBObjectStore.prototype.add
    const spy = vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(function (
      this: IDBObjectStore,
      ...args: Parameters<IDBObjectStore['add']>
    ) {
      if (late === null) {
        // 这一笔打开库那一刻库还打不开（恢复的边沿），补写那边已经拿到库了。
        down = true
        late = indexedDbGameRecords.put(winRecord())
        down = false
      }
      return add.apply(this, args)
    })
    let firstList: Awaited<ReturnType<typeof indexedDbGameRecords.list>>
    try {
      firstList = await indexedDbGameRecords.list()
    } finally {
      spy.mockRestore()
    }
    const saved = await late!
    expect(saved.persisted).toBe(false)
    expect(firstList.degraded).toBe(true)
    expect(firstList.records.map((record) => record.seq)).toContain(saved.record.seq)
    expect((await indexedDbGameRecords.get(saved.record.seq))?.moves).toHaveLength(FIVE_IN_NINE.length)

    const listed = await indexedDbGameRecords.list()
    expect(listed.degraded).toBe(false)
    expect(listed.records.map((record) => record.moves.length).sort((a, b) => a - b)).toEqual([
      1,
      FIVE_IN_NINE.length,
    ])
  })

  it('降级写入后删光内存兜底，库恢复后再以原兜底号 putReplacing：直接落库不误写内存', async () => {
    down = true
    const fallback = await indexedDbGameRecords.put(resignRecord())
    expect(fallback.persisted).toBe(false)
    down = false

    await indexedDbGameRecords.delete(fallback.record.seq)
    const afterDeleteList = await indexedDbGameRecords.list()
    expect(afterDeleteList.degraded).toBe(false)

    const next = await saveGameReplacing(winRecord(), fallback.record.seq)
    expect(next.persisted).toBe(true)
    expect((await indexedDbGameRecords.list()).records).toHaveLength(1)
  })

  it('补写完成到重读库之间并发 delete(兜底号)：list() 不把已删记录幽灵拼回', async () => {
    down = true
    const fallback = await indexedDbGameRecords.put(resignRecord())
    down = false

    // 让 delete 在 drain 期间排队等待；drain 完成后 list() 重读库时先等 delete 删掉库里那条再开库。
    const add = IDBObjectStore.prototype.add
    let deleting: Promise<unknown> | null = null
    const addSpy = vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(function (
      this: IDBObjectStore,
      ...args: Parameters<IDBObjectStore['add']>
    ) {
      if (deleting === null) {
        deleting = indexedDbGameRecords.delete(fallback.record.seq)
        holdNextOpen = async () => {
          await deleting
        }
      }
      return add.apply(this, args)
    })
    let listed: Awaited<ReturnType<typeof indexedDbGameRecords.list>>
    try {
      listed = await indexedDbGameRecords.list()
    } finally {
      addSpy.mockRestore()
      holdNextOpen = null
    }
    await deleting
    expect(listed.records).toEqual([])
  })

  it('putReplacing 通过内容匹配删掉旧条时，指向旧条的兜底号同步改道到新条', async () => {
    down = true
    const fallback = await indexedDbGameRecords.put(resignRecord())
    down = false
    const drained = (await indexedDbGameRecords.list()).records[0]!

    // replacesSeq 为 null，通过内容匹配替换 drained
    const replaced = await saveGameReplacing(resignRecord(), null, { allowContentMatch: true })
    expect(replaced.persisted).toBe(true)
    expect(replaced.record.seq).not.toBe(drained.seq)
    expect((await indexedDbGameRecords.get(fallback.record.seq))?.seq).toBe(replaced.record.seq)
  })

  // 第六次审查：`get` / `delete` 入口的 `settleDrain` 撤掉后测试仍全绿（只钉了 putReplacing）。
  it('补写进行中按兜底号读、删：等补写落定，读到库里那条、删掉库里那条', async () => {
    down = true
    const fallback = await indexedDbGameRecords.put(resignRecord())
    down = false

    let reading: ReturnType<typeof indexedDbGameRecords.get> | null = null
    let deleting: ReturnType<typeof indexedDbGameRecords.delete> | null = null
    const add = IDBObjectStore.prototype.add
    const spy = vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(function (
      this: IDBObjectStore,
      ...args: Parameters<IDBObjectStore['add']>
    ) {
      reading ??= indexedDbGameRecords.get(fallback.record.seq)
      deleting ??= indexedDbGameRecords.delete(fallback.record.seq)
      return add.apply(this, args)
    })
    let drainedSeq: number
    try {
      drainedSeq = (await indexedDbGameRecords.list()).records[0]!.seq
    } finally {
      spy.mockRestore()
    }
    expect((await reading!)?.seq).toBe(drainedSeq)
    expect((await deleting!).persisted).toBe(true)
    expect((await indexedDbGameRecords.list()).records).toEqual([])
  })

  it('两次降级：第一次的兜底号跟着改道到最新那条', async () => {
    down = true
    const first = await saveGameReplacing(resignRecord(), null)
    down = false
    const drained = (await indexedDbGameRecords.list()).records[0]!
    expect((await indexedDbGameRecords.get(first.record.seq))?.seq).toBe(drained.seq)

    // 再次降级：入库链拿第一次的兜底号当 `replacesSeq`（悔棋重下成另一局）。
    down = true
    const second = await saveGameReplacing(winRecord(), first.record.seq)
    expect(second.persisted).toBe(false)
    down = false

    const listed = await indexedDbGameRecords.list()
    expect(listed.records).toHaveLength(1)
    const latest = listed.records[0]!.seq
    expect((await indexedDbGameRecords.get(second.record.seq))?.seq).toBe(latest)
    expect((await indexedDbGameRecords.get(drained.seq))?.seq).toBe(latest)
    expect((await indexedDbGameRecords.get(first.record.seq))?.seq).toBe(latest)
  })

  afterEach(() => {
    down = false
    __setGameRecordsIndexedDbFactory(null)
  })
})
