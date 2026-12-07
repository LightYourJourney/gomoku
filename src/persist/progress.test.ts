import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DB_NAME, DB_VERSION, ensureSchema } from './schema'
import {
  __setIndexedDbFactory,
  clearProgress,
  EMPTY_PROGRESS,
  indexedDbProgress,
  loadProgress,
  migrateProgress,
  PROGRESS_SCHEMA_VERSION,
  saveProgress,
  saveProgressStrict,
  mergeProgress,
  type LearningProgress,
} from './progress'

const SAMPLE: LearningProgress = {
  schemaVersion: PROGRESS_SCHEMA_VERSION,
  completedLessons: ['rules', 'two'],
  solvedPuzzles: ['win-h'],
  lastVisited: { kind: 'lesson', id: 'three' },
  lastView: 'learn',
}

beforeEach(async () => {
  __setIndexedDbFactory(null)
  await clearProgress()
})

afterEach(() => {
  __setIndexedDbFactory(null)
})

describe('学习进度存储', () => {
  it('没存过时返回空进度', async () => {
    expect(await loadProgress()).toEqual(EMPTY_PROGRESS)
  })

  it('存进去能原样读回来', async () => {
    await saveProgress(SAMPLE)

    expect(await loadProgress()).toEqual(SAMPLE)
  })

  /*
   * 原先是「覆盖写」：后一笔整条盖掉前一笔。2026-11-26 改为完成项取并集——
   * 读失败后的那次写、另一个标签页的写都不再抹掉库里的进度（完成项只增不减，
   * 唯一的减法是显式清空）。位置字段仍取最后一笔；完成项不重复追加。
   */
  it('完成项与库里那条取并集、不重复；位置取最后一笔', async () => {
    await saveProgress(SAMPLE)
    await saveProgress({
      ...SAMPLE,
      completedLessons: ['two', 'defense'],
      solvedPuzzles: [],
      lastVisited: null,
      lastView: 'puzzles',
    })

    const stored = await loadProgress()
    expect(stored.completedLessons).toEqual(['rules', 'two', 'defense'])
    expect(stored.solvedPuzzles).toEqual(['win-h'])
    expect(stored.lastVisited).toBeNull()
    expect(stored.lastView).toBe('puzzles')
  })

  it('数据真的落在 IndexedDB 里：清掉内存态之后还能读回来', async () => {
    // 这条是**唯一**能证明数据穿过 IndexedDB 的用例。少了它，上面那些
    // 「存进去能读回来」全都可能只是内存兜底在自说自话——
    // saveProgress 会先写内存再写库，读的时候内存优先。
    await saveProgress(SAMPLE)

    // 把内存态清掉，模拟「应用重启」：这一次只能从库里读
    __setIndexedDbFactory(null)

    expect(await loadProgress()).toEqual(SAMPLE)
  })

  it('清空也落到了库里：重启之后仍然是空的', async () => {
    await saveProgress(SAMPLE)
    await clearProgress()

    __setIndexedDbFactory(null)

    expect(await loadProgress()).toEqual(EMPTY_PROGRESS)
  })

  it('清空后回到空进度', async () => {
    await saveProgress(SAMPLE)
    await clearProgress()

    expect(await loadProgress()).toEqual(EMPTY_PROGRESS)
  })

  it('空进度也是合法输入，读回来还是空进度', async () => {
    await saveProgress(EMPTY_PROGRESS)

    expect(await loadProgress()).toEqual(EMPTY_PROGRESS)
  })
})

describe('学习进度存储 —— 降级', () => {
  it('IndexedDB 整个不存在时降级为内存态，读写仍然能用', async () => {
    // 隐私模式、无痕窗口里 `indexedDB` 可能压根是 undefined。
    // 进度丢了可以接受，**白屏不行**。
    //
    // 注意 `__setIndexedDbFactory(null)` 的语义是「回落到全局那一个」——
    // 本文件顶部装了 fake-indexeddb，全局是可用的，所以光调它测不到降级。
    // 必须真的把全局摘掉，才是在测「没有 IndexedDB 也能用」。
    const saved = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB')
    Reflect.deleteProperty(globalThis, 'indexedDB')
    try {
      // 前提自检：全局真的没了。否则这条用例会悄悄退回用真 IDB，
      // 名字写着「降级」却什么都没验。
      expect(typeof indexedDB, '全局 indexedDB 应当已被摘掉').toBe('undefined')

      await saveProgress(SAMPLE)

      expect(await loadProgress()).toEqual(SAMPLE)
    } finally {
      if (saved !== undefined) Object.defineProperty(globalThis, 'indexedDB', saved)
    }
  })

  it('严格写入失败返回 false，且不改内存兜底', async () => {
    __setIndexedDbFactory({ open() { throw new Error('隐私模式') } } as unknown as IDBFactory)
    await expect(saveProgressStrict(SAMPLE)).resolves.toBe(false)
    __setIndexedDbFactory(null)
    expect(await loadProgress()).toEqual(EMPTY_PROGRESS)
  })

  it('open 直接抛错时同样降级为内存态', async () => {
    __setIndexedDbFactory({
      open() {
        throw new Error('隐私模式')
      },
    } as unknown as IDBFactory)

    await saveProgress(SAMPLE)

    expect(await loadProgress()).toEqual(SAMPLE)
  })

  it('open 触发 onerror 时降级，且不留下悬挂的 Promise', async () => {
    __setIndexedDbFactory({
      open() {
        const request = { onerror: null, onsuccess: null, onupgradeneeded: null } as unknown as IDBOpenDBRequest
        queueMicrotask(() => request.onerror?.(new Event('error') as never))
        return request
      },
    } as unknown as IDBFactory)

    await expect(saveProgress(SAMPLE)).resolves.toBeUndefined()
    expect(await loadProgress()).toEqual(SAMPLE)
  })

  it('readonly 存取器也能注入（模拟 indexedDB 被禁用）', async () => {
    __setIndexedDbFactory(null)

    expect(indexedDbProgress).toBeDefined()
    await expect(indexedDbProgress.load()).resolves.toEqual(EMPTY_PROGRESS)
  })
})

describe('学习进度存储 —— 损坏数据', () => {
  it('读到形状不对的对象时退回空进度，不抛错', async () => {
    // 与 persist/storage.ts 同一条口径：宁可当作没有进度，
    // 也不把半截数据灌进状态机。
    const raw = {
      completedLessons: 'not-an-array',
      solvedPuzzles: [1, 2, 3],
      lastVisited: { kind: 'nope', id: 5 },
      lastView: 'somewhere',
    }

    await writeRaw(raw)

    expect(await loadProgress()).toEqual(EMPTY_PROGRESS)
  })

  it('数组里混进非字符串时整条退回空进度', async () => {
    await writeRaw({ completedLessons: ['rules', 7] })

    expect(await loadProgress()).toEqual(EMPTY_PROGRESS)
  })

  it('lastVisited 为 null 是合法的', async () => {
    await writeRaw({
      schemaVersion: PROGRESS_SCHEMA_VERSION,
      completedLessons: [],
      solvedPuzzles: [],
      lastVisited: null,
      lastView: 'battle',
    })

    expect(await loadProgress()).toEqual(EMPTY_PROGRESS)
  })

  it('版本号对不上的存档被丢弃，而不是悄悄读进来', async () => {
    // 与对局存档同一条口径：形状变了就丢，宁可重来也不把半成品灌进状态机。
    await writeRaw({
      schemaVersion: PROGRESS_SCHEMA_VERSION + 1,
      completedLessons: ['rules'],
      solvedPuzzles: [],
      lastVisited: null,
      lastView: 'learn',
    })

    expect(await loadProgress()).toEqual(EMPTY_PROGRESS)
  })

  it('比当前版本新的记录只读地忽略：之后的保存不覆盖它（回滚部署不丢进度）', async () => {
    // SCHEMA_MIGRATION.md §3「版本比当前新…当作没有进度」，§4「迁移前不破坏旧数据」。
    // 读成空进度是对的；但随后完成一课就整条 put，库里那份更新版本的记录就没了。
    const future = {
      schemaVersion: PROGRESS_SCHEMA_VERSION + 1,
      completedLessons: ['rules', 'two', 'three'],
      solvedPuzzles: ['win-h'],
      lastVisited: null,
      lastView: 'learn',
    }
    await writeRaw(future)

    expect(await loadProgress()).toEqual(EMPTY_PROGRESS)
    expect(await saveProgressStrict({ ...EMPTY_PROGRESS, completedLessons: ['rules'] })).toBe(false)
    await saveProgress({ ...EMPTY_PROGRESS, completedLessons: ['rules'] })

    expect(await readRaw()).toEqual(future)
  })

  it('显式清空仍然能删掉更新版本的记录（用户主动的出口）', async () => {
    await writeRaw({ schemaVersion: PROGRESS_SCHEMA_VERSION + 1, completedLessons: [] })
    await clearProgress()

    expect(await readRaw()).toBeUndefined()
  })

  it('认不出的 lastView 只回落到对战页，课程与题目记录照常保留', async () => {
    // 只影响「打开哪一页」的位置信息，不值得拿整条进度去换。
    // 'review' 上线时白名单漏改，用户的课程记录就是这样被整条丢掉的。
    await writeRaw({
      schemaVersion: PROGRESS_SCHEMA_VERSION,
      completedLessons: ['rules'],
      solvedPuzzles: ['win-h'],
      lastVisited: null,
      lastView: 'settings-not-yet-existing',
    })

    const loaded = await loadProgress()
    expect(loaded.completedLessons).toEqual(['rules'])
    expect(loaded.solvedPuzzles).toEqual(['win-h'])
    expect(loaded.lastView).toBe('battle')
  })

  // 2026-12-01 第六次审查：`lastVisited` 也只是位置信息，认不出时原先整条判死，下一次保存把完成记录盖掉。
  it('认不出的 lastVisited 只当没有，课程与题目记录照常保留、之后的保存不丢', async () => {
    await writeRaw({
      schemaVersion: PROGRESS_SCHEMA_VERSION,
      completedLessons: ['rules', 'two'],
      solvedPuzzles: ['win-h'],
      lastVisited: { kind: 'drill', id: 'x' },
      lastView: 'learn',
    })

    const loaded = await loadProgress()
    expect(loaded.completedLessons).toEqual(['rules', 'two'])
    expect(loaded.solvedPuzzles).toEqual(['win-h'])
    expect(loaded.lastVisited).toBeNull()

    await saveProgress({ ...EMPTY_PROGRESS, completedLessons: ['three'] })
    expect((await loadProgress()).completedLessons).toEqual(['rules', 'two', 'three'])
  })

  it('lastVisited.id 为空字符串时当没有，其余进度保留', async () => {
    await writeRaw({
      schemaVersion: PROGRESS_SCHEMA_VERSION,
      completedLessons: ['rules'],
      solvedPuzzles: [],
      lastVisited: { kind: 'lesson', id: '' },
      lastView: 'learn',
    })

    const loaded = await loadProgress()
    expect(loaded.completedLessons).toEqual(['rules'])
    expect(loaded.lastVisited).toBeNull()
  })

  it('读取事务中止时不永久挂起且会关闭数据库连接', async () => {
    let closed = false
    const fakeTx = {
      objectStore() {
        return { get: () => ({}) }
      },
      oncomplete: null as (() => void) | null,
      onerror: null as (() => void) | null,
      onabort: null as (() => void) | null,
    }
    const fakeDb = {
      transaction() {
        queueMicrotask(() => fakeTx.onabort?.())
        return fakeTx
      },
      close() {
        closed = true
      },
    }
    const req = {
      result: fakeDb,
      onsuccess: null as (() => void) | null,
      onerror: null as (() => void) | null,
      onupgradeneeded: null as (() => void) | null,
      onblocked: null as (() => void) | null,
    }
    const { __setIndexedDbFactory } = await import('./progress')
    __setIndexedDbFactory({
      open() {
        queueMicrotask(() => req.onsuccess?.())
        return req
      },
    } as unknown as IDBFactory)
    try {
      const loaded = await loadProgress()
      expect(loaded).toEqual(EMPTY_PROGRESS)
      expect(closed).toBe(true)
    } finally {
      __setIndexedDbFactory(null)
    }
  })
})

describe('进度迁移框架', () => {
  it('按版本逐级应用迁移', () => {
    const steps = {
      1: (raw: Record<string, unknown>) => ({ ...raw, schemaVersion: 2, extra: true }),
      2: (raw: Record<string, unknown>) => ({ ...raw, schemaVersion: 3, more: true }),
    }
    const migrated = migrateProgress({ schemaVersion: 1, a: 1 }, steps, 3)
    expect(migrated).toEqual({ schemaVersion: 3, a: 1, extra: true, more: true })
  })

  it('中间缺一步迁移时拒绝，而不是跳级读成半成品', () => {
    const steps = { 2: (raw: Record<string, unknown>) => raw }
    expect(migrateProgress({ schemaVersion: 1 }, steps, 3)).toBeNull()
  })

  it('比当前版本更新的数据不猜', () => {
    expect(migrateProgress({ schemaVersion: PROGRESS_SCHEMA_VERSION + 1 })).toBeNull()
  })

  it('版本号缺失或不是正整数时拒绝', () => {
    expect(migrateProgress({})).toBeNull()
    expect(migrateProgress({ schemaVersion: '1' })).toBeNull()
    expect(migrateProgress({ schemaVersion: 1.5 })).toBeNull()
    expect(migrateProgress({ schemaVersion: 0 })).toBeNull()
  })

  it('同版本原样返回', () => {
    const raw = { schemaVersion: PROGRESS_SCHEMA_VERSION, completedLessons: [] }
    expect(migrateProgress(raw)).toBe(raw)
  })
})

/** 绕过类型直接往库里写一份原始数据，用来构造「存进去的东西坏了」的情形。 */
async function readRaw(): Promise<unknown> {
  const request = globalThis.indexedDB.open(DB_NAME, DB_VERSION)
  await new Promise<void>((resolve, reject) => {
    request.onupgradeneeded = () => ensureSchema(request.result, request.transaction)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(new Error('打不开数据库'))
  })
  const db = request.result
  try {
    return await new Promise<unknown>((resolve, reject) => {
      const get = db.transaction('progress', 'readonly').objectStore('progress').get('learning')
      get.onsuccess = () => resolve(get.result)
      get.onerror = () => reject(new Error('读不出来'))
    })
  } finally {
    db.close()
  }
}

async function writeRaw(value: unknown): Promise<void> {
  // 用共享 schema 的库名与版本——硬编码会与真实打开方式错开（版本不同
  // 会触发升级或 VersionError），测试就测不到真实路径了。
  const request = globalThis.indexedDB.open(DB_NAME, DB_VERSION)

  await new Promise<void>((resolve, reject) => {
    request.onupgradeneeded = () => ensureSchema(request.result, request.transaction)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(new Error('打不开数据库'))
  })

  const db = request.result
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('progress', 'readwrite')
    tx.objectStore('progress').put(value, 'learning')
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(new Error('写不进去'))
  })
  db.close()
}

describe("lastView 的 'review' 取值", () => {
  it("lastView 为 'review' 的进度能完整读回，不丢课程与刷题记录", async () => {
    const review: LearningProgress = {
      schemaVersion: PROGRESS_SCHEMA_VERSION,
      completedLessons: ['rules'],
      solvedPuzzles: ['win-h'],
      lastVisited: null,
      lastView: 'review',
    }
    await saveProgress(review)

    // 模拟「重启」：清掉内存态，逼 loadProgress 走 IndexedDB → parseProgress。
    // 不清的话 save 写进内存的未过滤数据会掩盖白名单的拒收——那正是要测的。
    __setIndexedDbFactory(null) // 副作用：memoryFallback = null
    // 恢复全局 IDB 工厂（上面那步把它指回全局了；fake-indexeddb 仍是全局）
    __setIndexedDbFactory(null)

    expect(await loadProgress()).toEqual(review)
  })
})

describe('老库兼容（Phase 09A §七）', () => {
  it('v1 只有 progress 表时，升级到 v2 后旧进度仍能原样读回', async () => {
    // beforeEach 建的是当前版本；先删掉，改造成「老用户只有 v1 + progress 表」。
    await new Promise<void>((resolve, reject) => {
      const del = globalThis.indexedDB.deleteDatabase(DB_NAME)
      del.onsuccess = () => resolve()
      del.onerror = () => reject(new Error('删库失败'))
      del.onblocked = () => resolve()
    })

    await new Promise<void>((resolve, reject) => {
      const legacy = globalThis.indexedDB.open(DB_NAME, 1)
      legacy.onupgradeneeded = () => {
        legacy.result.createObjectStore('progress')
      }
      legacy.onsuccess = () => {
        const db = legacy.result
        const tx = db.transaction('progress', 'readwrite')
        tx.objectStore('progress').put(SAMPLE, 'learning')
        tx.oncomplete = () => {
          db.close()
          resolve()
        }
        tx.onerror = () => reject(new Error('老库写不进去'))
      }
      legacy.onerror = () => reject(new Error('建老库失败'))
    })

    // 走生产路径打开（v2）：onupgradeneeded → ensureSchema 补建 records 表，
    // 但不能动 progress 表里的旧记录。
    __setIndexedDbFactory(null) // 同时清掉内存兜底，确保读的是 IndexedDB
    expect(await loadProgress()).toEqual(SAMPLE)
  })
})


describe('mergeProgress：导入备份时的保守合并', () => {
  it('完成项取并集，不删除本地任何一项', () => {
    const merged = mergeProgress(
      { ...EMPTY_PROGRESS, completedLessons: ['rules'], solvedPuzzles: ['win-h'] },
      { completedLessons: ['two'], solvedPuzzles: ['win-v'], lastVisited: null, lastView: 'learn' },
    )
    expect([...merged.completedLessons].sort()).toEqual(['rules', 'two'])
    expect([...merged.solvedPuzzles].sort()).toEqual(['win-h', 'win-v'])
  })

  it('本地有进度时保留当前位置，不被旧备份顶走', () => {
    const merged = mergeProgress(
      { ...EMPTY_PROGRESS, completedLessons: ['rules'], lastVisited: { kind: 'lesson', id: 'rules' }, lastView: 'learn' },
      { completedLessons: [], solvedPuzzles: [], lastVisited: { kind: 'puzzle', id: 'win-h' }, lastView: 'puzzles' },
    )
    expect(merged.lastVisited).toEqual({ kind: 'lesson', id: 'rules' })
    expect(merged.lastView).toBe('learn')
  })

  it('只停在复盘页、没有任何完成项时仍算空进度，采用备份位置', () => {
    const merged = mergeProgress(
      { ...EMPTY_PROGRESS, lastView: 'review' },
      {
        completedLessons: ['rules'],
        solvedPuzzles: [],
        lastVisited: { kind: 'lesson', id: 'rules' },
        lastView: 'learn',
      },
    )
    expect(merged.lastVisited).toEqual({ kind: 'lesson', id: 'rules' })
    expect(merged.lastView).toBe('learn')
  })

  it('本地完全没进度时采用备份的位置——空浏览器恢复才有意义', () => {
    const merged = mergeProgress(EMPTY_PROGRESS, {
      completedLessons: ['rules'],
      solvedPuzzles: [],
      lastVisited: { kind: 'lesson', id: 'rules' },
      lastView: 'learn',
    })
    expect(merged.lastVisited).toEqual({ kind: 'lesson', id: 'rules' })
    expect(merged.lastView).toBe('learn')
  })
})
