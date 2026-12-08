import { isReplayConsistent, type Position, type PositionProvenance } from '../core/position'
import type { Player } from '../core/types'
import { positionContentKey } from './positionKey'
export { positionContentKey } from './positionKey'
import { openDatabaseWithSchema, resolveIdbFactory, storeRunner } from './idb'
import { POSITIONS_CONTENT_INDEX, POSITIONS_STORE } from './schema'
import { isPlayer, parsePoint } from './parse'
import { millisOrNull } from '../lib/time-format'

const POSITION_SCHEMA_VERSION = 2
const LEGACY_POSITION_SCHEMA_VERSION = 1
const MAX_POSITION_TITLE = 80

export interface SavedPosition {
  readonly id: number
  readonly schemaVersion: number
  readonly title: string
  /** 225 个 0/1/2，行主序；与 core 的 Board 同序。 */
  readonly cells: readonly number[]
  readonly nextPlayer: Player
  readonly provenance: PositionProvenance | null
  /** 旧 v1 记录没有时间，迁移后为 null；UI 必须如实显示「时间未知」。 */
  readonly createdAt: number | null
  readonly updatedAt: number | null
  /** 盘面/下一手/已知手顺的唯一键；DB v4 的唯一索引。 */
  readonly contentKey: string
}

export interface PositionInput {
  readonly title: string
  readonly cells: readonly number[]
  readonly nextPlayer: Player
  readonly provenance: PositionProvenance | null
}

export interface PositionList {
  readonly records: readonly SavedPosition[]
  /** 列表里含只在本次会话里的记录（补写没完成，或整份列表来自内存兜底）。 */
  readonly degraded: boolean
  /**
   * 库本身读不出来：列表**只有**本次会话里存下的，库里原有的局面不在其中。
   * 与 `degraded` 分开报——「空列表」在这时不等于「库是空的」，导出要据此如实说明。
   */
  readonly libraryUnreadable?: boolean
}

export interface SavePositionResult {
  readonly record: SavedPosition
  readonly persisted: boolean
  /** 新建时撞上同一盘面：什么都没写，`record` 是库里已有的那条。 */
  readonly duplicate: boolean
}

export interface DeletePositionResult {
  readonly deleted: boolean
  /** 是否真正从 IndexedDB 删除；false 表示只删了本次会话的内存兜底。 */
  readonly persisted: boolean
}

export interface PositionStorage {
  list(): Promise<PositionList>
  get(id: number): Promise<SavedPosition | null>
  /** `now` 由调用方注入；存储层不直接读时钟。 */
  save(
    input: PositionInput,
    id: number | null,
    now: () => number,
  ): Promise<SavePositionResult>
  delete(id: number): Promise<DeletePositionResult>
}

function sortPositions(a: SavedPosition, b: SavedPosition): number {
  const at = a.updatedAt ?? -Infinity
  const bt = b.updatedAt ?? -Infinity
  if (at !== bt) return bt > at ? 1 : -1
  return b.id - a.id
}

function positionPayload(
  input: PositionInput,
  createdAt: number,
  updatedAt: number,
): Omit<SavedPosition, 'id'> {
  return {
    schemaVersion: POSITION_SCHEMA_VERSION,
    title: input.title.slice(0, MAX_POSITION_TITLE),
    cells: [...input.cells],
    nextPlayer: input.nextPlayer,
    provenance: input.provenance,
    createdAt,
    updatedAt,
    contentKey: positionContentKey(input),
  }
}

function parseProvenance(value: unknown): PositionProvenance | null {
  if (typeof value !== 'object' || value === null) return null
  const raw = value as Record<string, unknown>
  if (raw.kind !== 'replay') return null
  if (!isPlayer(raw.firstPlayer)) return null
  if (!Array.isArray(raw.moves)) return null
  if (typeof raw.ply !== 'number' || !Number.isInteger(raw.ply)) return null
  if (raw.ply !== raw.moves.length || raw.ply < 0 || raw.ply > 225) return null
  const moves: { x: number; y: number }[] = []
  for (const entry of raw.moves) {
    const point = parsePoint(entry)
    if (point === null) return null
    moves.push(point)
  }
  return { kind: 'replay', moves, firstPlayer: raw.firstPlayer, ply: raw.ply }
}

interface PositionTimestamps {
  readonly createdAt: number | null
  readonly updatedAt: number | null
}

/**
 * 局面记录的时间字段迁移。
 *
 * v1 没有时间，只读补 `null`（不写回；下次保存才落 v2）。v2 的时间必须合法；
 * 版本不认识或时间损坏都返回 null，由解析层整条拒绝。迁移逻辑放在解析之前，
 * 与 `docs/data/SCHEMA_MIGRATION.md` §4 一致。
 */
function migratePositionTimestamps(
  value: Record<string, unknown>,
  version: unknown,
): PositionTimestamps | null {
  if (version === LEGACY_POSITION_SCHEMA_VERSION) {
    return { createdAt: null, updatedAt: null }
  }
  if (version !== POSITION_SCHEMA_VERSION) return null
  // 非负安全整数、`Date` 表示得了——与棋谱的入库时间同一条规则（`lib/time-format.ts`）。
  const createdAt = millisOrNull(value.createdAt)
  const updatedAt = millisOrNull(value.updatedAt)
  if (createdAt === null || updatedAt === null) return null
  return { createdAt, updatedAt }
}

export function parseSavedPosition(value: unknown): SavedPosition | null {
  if (typeof value !== 'object' || value === null) return null
  const raw = value as Record<string, unknown>
  const timestamps = migratePositionTimestamps(raw, raw.schemaVersion)
  if (timestamps === null) return null
  if (typeof raw.id !== 'number' || !Number.isInteger(raw.id)) return null
  if (typeof raw.title !== 'string' || raw.title.length > MAX_POSITION_TITLE) return null
  if (!isPlayer(raw.nextPlayer)) return null
  if (!Array.isArray(raw.cells) || raw.cells.length !== 225) return null
  for (const cell of raw.cells) {
    if (cell !== 0 && cell !== 1 && cell !== 2) return null
  }
  const cells = [...raw.cells] as number[]
  const position: Position = { board: Uint8Array.from(cells), nextPlayer: raw.nextPlayer }
  let provenance = parseProvenance(raw.provenance)
  // 内部记录也不采信无法重建当前盘面的“已知手顺”：降级成自由摆盘，不丢盘面。
  if (provenance !== null && !isReplayConsistent(position, provenance)) provenance = null

  return {
    id: raw.id,
    // v1 记录在内存里规范成 v2；下次保存才会真正写成 v2。
    schemaVersion: POSITION_SCHEMA_VERSION,
    title: raw.title,
    cells,
    nextPlayer: raw.nextPlayer,
    provenance,
    createdAt: timestamps.createdAt,
    updatedAt: timestamps.updatedAt,
    contentKey: positionContentKey({ cells, nextPlayer: raw.nextPlayer, provenance }),
  }
}

export function positionFromSaved(record: SavedPosition): Position {
  return {
    board: Uint8Array.from(record.cells),
    nextPlayer: record.nextPlayer,
  }
}

export function inputFromPosition(
  position: Position,
  title: string,
  provenance: PositionProvenance | null,
): PositionInput {
  return {
    title: title.slice(0, MAX_POSITION_TITLE),
    cells: [...position.board],
    nextPlayer: position.nextPlayer,
    provenance,
  }
}

// ── 内存实现（测试 + 降级） ──────────────────────────────────────

/**
 * 降级兜底的号段起点（与 `gameRecords.ts` 的 `FALLBACK_SEQ_BASE` 同一条理由）：
 * 库的自增 id 从 1 起，兜底若也从 1 起，库一恢复，界面手里兜底那条的 id 就指向库里
 * **另一条**真实局面——删它、覆盖它都落到那条上。
 */
const FALLBACK_ID_BASE = 1_000_000_000_000
/** 每个兜底实例占一个这么宽的号段。 */
const FALLBACK_ID_STRIDE = 1_000_000_000

function isFallbackId(id: number): boolean {
  return id >= FALLBACK_ID_BASE
}

/**
 * 每一个新的兜底实例换一个号段。
 *
 * 库不可用可能在一段时间里反复发生（另一个标签页偶尔占着库）。若每次新建的兜底实例
 * 都从同一个基数发号，第二次降级发出的 `F` 会和第一次已经补写进库的那条对上——
 * 映射表还留着第一次的 `F → 库号`，于是保存会覆盖、删除会删掉库里**另一条**真实局面。
 */
let fallbackGeneration = 0

/** 内存局面库。`count()` 是同步的：补写收尾要在同一个同步段里判「兜底空了没有」。 */
export type MemoryPositions = PositionStorage & { readonly count: () => number }

export function memoryPositions(degraded = false): MemoryPositions {
  const byId = new Map<number, SavedPosition>()
  // 当兜底用时从本代号段起数；单独使用（测试）时仍从 1 起。
  if (degraded) fallbackGeneration += 1
  let nextId = degraded ? FALLBACK_ID_BASE + fallbackGeneration * FALLBACK_ID_STRIDE : 1

  return {
    count: () => byId.size,
    async list() {
      return {
        records: [...byId.values()].sort(sortPositions),
        degraded,
        // 只有被 `fallbackToMemory()` 当兜底用时才谈得上「库读不出来」。
        libraryUnreadable: degraded,
      }
    },
    async get(id) {
      return byId.get(id) ?? null
    },
    async save(input, id, now) {
      const stamp = now()
      const key = positionContentKey(input)
      const duplicate = [...byId.values()].find((record) => record.contentKey === key)
      if (duplicate !== undefined) {
        if (id === null) return { record: duplicate, persisted: false, duplicate: true }
        if (duplicate.id !== id) throw new Error('同一盘面已存在，未覆盖原记录')
      }
      const target = id === null ? nextId++ : id
      const existing = byId.get(target)
      const record: SavedPosition = {
        ...positionPayload(input, existing?.createdAt ?? stamp, stamp),
        id: target,
      }
      byId.set(target, record)
      return { record, persisted: false, duplicate: false }
    },
    async delete(id) {
      return { deleted: byId.delete(id), persisted: false }
    },
  }
}

// ── IndexedDB ───────────────────────────────────────────────────

const STORE = POSITIONS_STORE
let factory: IDBFactory | null = null
let memoryFallback: MemoryPositions | null = null
/**
 * 兜底号 → 补写回库后拿到的库号。界面（编辑器的「当前打开的那条」）手里握着的还是兜底号，
 * 补写之后 get / save / delete 照这张表改道到库里那条。
 */
const drainedIds = new Map<number, number>()
/**
 * 兜底号 → 它要覆盖的库号。
 *
 * 库打不开时编辑一条已保存的局面，不能把库号直接写进内存兜底：库里那条还在，
 * 补写时按号写回会互相覆盖错对象。改为发一个兜底号、记下「它替换谁」，
 * 库恢复后按覆盖写回原记录，而不是多出一条。
 */
const pendingReplaces = new Map<number, number>()

function resolveId(id: number): number {
  return drainedIds.get(id) ?? id
}

export function __setPositionsIndexedDbFactory(next: IDBFactory | null): void {
  factory = next
  memoryFallback = null
  drainedIds.clear()
  pendingReplaces.clear()
  draining = null
  // 测试隔离：换工厂等于换一个存储会话，回填也要重新允许。
  backfillDone = false
  backfillPending = null
}

function openDatabase(): Promise<IDBDatabase> {
  return openDatabaseWithSchema(resolveIdbFactory(factory), {
    errorMessage: '打不开局面库',
    blockedMessage: '局面库被其他标签页占用',
    // 每个会话最多扫一次：`openDatabase` 会被 list/get/save 反复调用，
    // 每次都全表回填会把读操作变成写事务。
    onOpen: (db) => backfillOnce(db),
  })
}

function fallbackToMemory(): MemoryPositions {
  if (memoryFallback === null) memoryFallback = memoryPositions(true)
  return memoryFallback
}

const withStore = storeRunner(openDatabase, STORE, {
  errorMessage: '局面库读写失败',
  abortMessage: '局面库读写被中止',
})

function readPosition(
  db: IDBDatabase,
  run: (store: IDBObjectStore) => IDBRequest<unknown>,
): Promise<SavedPosition | null> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly')
    const request = run(tx.objectStore(STORE))
    tx.oncomplete = () =>
      resolve(request.result === undefined ? null : parseSavedPosition(request.result))
    tx.onerror = () => reject(new Error('局面库读取失败'))
    tx.onabort = () => reject(new Error('局面库读取被中止'))
  })
}

let backfillDone = false
let backfillPending: Promise<void> | null = null

/** 回填只在首次成功前重试；失败不阻断读取，下次会话再试。 */
function backfillOnce(db: IDBDatabase): Promise<void> {
  if (backfillDone) return Promise.resolve()
  if (backfillPending !== null) return backfillPending
  backfillPending = backfillContentKeys(db)
    .then(() => {
      backfillDone = true
    })
    .catch(() => {
      // 失败保持未完成状态，下次打开重试。
    })
    .finally(() => {
      backfillPending = null
    })
  return backfillPending
}

/** 把旧记录的内容键规范成读取路径会算出的值；重复键只回填第一条。 */
async function backfillContentKeys(db: IDBDatabase): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    const store = tx.objectStore(STORE)
    const seen = new Set<string>()
    store.openCursor().onsuccess = (event) => {
      const cursor = (event.target as IDBRequest<IDBCursorWithValue | null>).result
      if (cursor === null) return
      const record = parseSavedPosition(cursor.value)
      if (record === null) {
        cursor.continue()
        return
      }
      if (seen.has(record.contentKey)) {
        cursor.continue()
        return
      }
      seen.add(record.contentKey)
      const raw = cursor.value as { contentKey?: unknown }
      if (raw.contentKey !== record.contentKey) {
        const update = cursor.update({ ...cursor.value, contentKey: record.contentKey })
        // IDB 的约束错误是**异步**的：不 preventDefault 会中止整笔回填事务，
        // 把其余记录也一起回滚。单条冲突只跳过该条，读取侧仍按规范化键展示。
        // 还必须 stopPropagation：preventDefault 只防住中止，错误事件照样冒泡到
        // `tx.onerror`，那样这次已经正常收尾的回填会被记成失败、下次打开再整表重扫。
        update.onerror = (event) => {
          event.preventDefault()
          event.stopPropagation()
        }
      }
      cursor.continue()
    }
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(new Error('局面内容键回填失败'))
    tx.onabort = () => reject(new Error('局面内容键回填被中止'))
  })
}

/**
 * 库恢复后把降级期间只在内存里的局面补写进库（同 `gameRecords.ts` 的 list）。
 *
 * 不做这一步：库短暂不可用时保存的局面，界面说「本次会话可用」，库一恢复、列表改读库，
 * 它就在同一个会话里消失了。按内容键去重：库里已有同一盘面就只记下对应关系。
 * 返回是否补写完；没补完时内存兜底原样保留，下一次列表再试。
 */
let draining: Promise<boolean> | null = null

/**
 * 同一时刻只跑一趟补写。两个 `list()` 同时进来（编辑器与数据管理页各读一次）各补一遍的话，
 * 第二趟的 add 会撞内容键的唯一索引、报「补写没完成」——记录其实一条没丢，降级提示却闪一下。
 */
function drainFallback(): Promise<boolean> {
  if (draining === null) {
    draining = drainFallbackOnce().finally(() => {
      draining = null
    })
  }
  return draining
}

/** 用兜底号读改删之前先等在飞的补写落定，再查改道表。 */
async function settleDrain(): Promise<void> {
  if (draining !== null) await draining
}

async function drainFallbackOnce(): Promise<boolean> {
  if (memoryFallback === null) return true
  const pending = [...(await memoryFallback.list()).records].reverse()
  let db: IDBDatabase
  try {
    db = await openDatabase()
  } catch {
    return false
  }
  /*
   * 逐条补写、逐条出队。任何一条失败只影响它自己：剩下的留在内存兜底里，
   * 下一次 list 再试——整批一起失败重来，会让已经写进去的那些在列表里出现两次
   * （库一份、内存一份），或者干脆丢一条。
   */
  let complete = true
  try {
    for (const record of pending) {
      const input = inputFromPosition(positionFromSaved(record), record.title, record.provenance)
      const key = positionContentKey(input)
      try {
        const replaceTargetId = pendingReplaces.get(record.id)
        const replaceTarget =
          replaceTargetId === undefined
            ? null
            : await readPosition(db, (store) => store.get(replaceTargetId))
        const duplicate = await readPosition(db, (store) => store.index(POSITIONS_CONTENT_INDEX).get(key))
        /*
         * 「覆盖原记录」只在不撞别的记录时做。降级期间把 A 改成了与库里 B 相同的盘面：
         * 库正常时这次保存会被拒（「同一盘面已存在」），降级时它进了内存；这里若照旧覆盖 A，
         * 会撞内容键的唯一索引、每次补写都失败——降级提示永不消失，那条编辑刷新后丢掉。
         * 与库正常时同一口径：不动 A，落到下面「同一盘面已在库里」那一支。
         */
        if (replaceTarget !== null && (duplicate === null || duplicate.id === replaceTarget.id)) {
          // 编辑的是库里已有的那条：覆盖写回原记录（保留它的创建时间），不多出一条。
          await writeRecord(db, {
            ...positionPayload(input, replaceTarget.createdAt ?? record.createdAt ?? 0, record.updatedAt ?? 0),
            id: replaceTarget.id,
          })
          drainedIds.set(record.id, replaceTarget.id)
        } else {
          if (duplicate !== null) {
            /*
             * 同一盘面已在库里（例如库里那条只差标题）。**把内存这份的标题与时间写上去**：
             * 只按内容键判重就跳过，用户刚改的标题会悄悄丢掉。
             */
            await writeRecord(db, {
              ...duplicate,
              title: record.title,
              provenance: record.provenance,
              createdAt: duplicate.createdAt ?? record.createdAt ?? 0,
              updatedAt: record.updatedAt ?? duplicate.updatedAt ?? 0,
            })
            drainedIds.set(record.id, duplicate.id)
          } else {
            const newId = await new Promise<IDBValidKey>((resolve, reject) => {
              const tx = db.transaction(STORE, 'readwrite')
              const request = tx.objectStore(STORE).add({
                ...positionPayload(input, record.createdAt ?? 0, record.updatedAt ?? 0),
              })
              tx.oncomplete = () => resolve(request.result)
              tx.onerror = () => reject(request.error ?? new Error('局面补写失败'))
              tx.onabort = () => reject(request.error ?? new Error('局面补写被中止'))
            })
            drainedIds.set(record.id, Number(newId))
          }
        }
        pendingReplaces.delete(record.id)
        await memoryFallback?.delete(record.id)
      } catch {
        complete = false
      }
    }
  } finally {
    db.close()
  }
  /*
   * 兜底空了才放手。补写进行中另一笔保存可能刚好打开库失败、退进了同一个兜底（它在入口
   * 等过 `settleDrain`，那时这一趟还没开始）：快照里的都出队了就整份丢掉，会把它一起丢了
   * （2026-12-01 第六次审查）。它留着，下一次列表再补写。
   */
  if (complete && memoryFallback?.count() === 0) memoryFallback = null
  return complete
}

/** 覆盖写一条已在库里的记录（按 `id` 原样写回）。 */
function writeRecord(db: IDBDatabase, record: SavedPosition): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).put(record)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(new Error('局面补写失败'))
    tx.onabort = () => reject(new Error('局面补写被中止'))
  })
}

export const indexedDbPositions: PositionStorage = {
  async list() {
    try {
      const drained = await drainFallback()
      const raw = await withStore<unknown[]>('readonly', (store) => store.getAll())
      const fromDb = raw
        .map(parseSavedPosition)
        .filter((record): record is SavedPosition => record !== null)
      /*
       * 补写没完成（典型是配额满）时，把仍在内存里的那几条也列出来——它们就是
       * 「只在本次会话里的」，不列出来才是说假话（界面写着有，列表里没有），
       * 用户也没法把它们导出去腾空间。按内容键去重：库里有同一盘面时以库里的为准。
       */
      const pending = memoryFallback === null ? [] : (await memoryFallback.list()).records
      /*
       * 内存里那条是库里某条的**编辑版**（补写还没成功）时只列编辑版：两条都列，
       * 用户看到的是「同一条局面的新旧两份」，而恢复后它们会合成一条。
       * 内存里那条与库里**另一条**盘面相同时不列它（那个盘面已经在列表里了），
       * 这种情况下它要替换的那条也照常列出——补写时不会去覆盖它。
       */
      const byKey = new Map(fromDb.map((record) => [record.contentKey, record.id] as const))
      const shownPending = pending.filter((record) => {
        const clash = byKey.get(record.contentKey)
        return clash === undefined || clash === pendingReplaces.get(record.id)
      })
      const superseded = new Set(
        shownPending.map((record) => pendingReplaces.get(record.id)).filter((id) => id !== undefined),
      )
      const records = [...fromDb.filter((record) => !superseded.has(record.id)), ...shownPending].sort(
        sortPositions,
      )
      // `degraded` 的含义：**列表里含只在本次会话里的记录**（或整份列表来自内存兜底）。
      return { records, degraded: !drained || shownPending.length > 0 }
    } catch {
      return fallbackToMemory().list()
    }
  },

  async get(requested) {
    await settleDrain()
    const id = resolveId(requested)
    if (isFallbackId(id)) return (await memoryFallback?.get(id)) ?? null
    try {
      const raw = await withStore<unknown>('readonly', (store) => store.get(id))
      return raw === undefined ? null : parseSavedPosition(raw)
    } catch {
      return (await memoryFallback?.get(id)) ?? null
    }
  },

  async save(input, requested, now) {
    // 补写进行中用兜底号保存：等它落定再改道（补写会把内存兜底里的那条出队丢掉）。
    await settleDrain()
    const id = requested === null ? null : resolveId(requested)
    // 兜底号只在内存兜底里有意义：覆盖它不能落到库里同号的另一条上。
    if (id !== null && isFallbackId(id)) return fallbackToMemory().save(input, id, now)
    const stamp = now()
    let db: IDBDatabase
    try {
      db = await openDatabase()
    } catch {
      /*
       * 打不开库才是「本次会话内存兜底」；list() 也会走同一份兜底。
       * **不能沿用库号**：库里那条还在，与内存里那条同号，之后按号读、改、删都会落到
       * 库里那条上。发一个兜底号，并记下它要替换哪一条——库恢复补写时按覆盖写回；
       * 同一条库记录在降级期间再改一次，复用它已有的兜底号，不再另发。
       *
       * 改的是库里那条、而内存里已有同一盘面的**另一条**（降级期间先把 A 改成 X、再把 B 也改成 X）：
       * 与库正常时同一口径拒掉。否则内存去重会把 A 的那条还回来、再把它的替换目标改写成 B——
       * 恢复后 B 被盖成 X、标题却是 A 的，A 的修改悄悄丢了。
       */
      let targetFallbackId: number | null = null
      if (id !== null) {
        const key = positionContentKey(input)
        const clash = (await fallbackToMemory().list()).records.find((record) => record.contentKey === key)
        if (clash !== undefined && pendingReplaces.get(clash.id) !== id) {
          throw new Error('同一盘面已存在，未覆盖原记录')
        }
        for (const [fid, target] of pendingReplaces) {
          if (target === id) {
            targetFallbackId = fid
            break
          }
        }
      }
      const saved = await fallbackToMemory().save(input, targetFallbackId, () => stamp)
      if (id !== null && targetFallbackId === null) pendingReplaces.set(saved.record.id, id)
      return saved
    }

    const contentKey = positionContentKey(input)
    const findByContentKey = (): Promise<SavedPosition | null> =>
      readPosition(db, (store) => store.index(POSITIONS_CONTENT_INDEX).get(contentKey))

    try {
      const duplicate = await findByContentKey()
      if (duplicate !== null) {
        if (id === null) return { record: duplicate, persisted: true, duplicate: true }
        if (duplicate.id !== id) throw new Error('同一盘面已存在，未覆盖原记录')
      }
      const existing = id === null ? null : await readPosition(db, (store) => store.get(id))
      const payload = positionPayload(input, existing?.createdAt ?? stamp, stamp)
      const newId = await new Promise<IDBValidKey>((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite')
        const request = id === null ? tx.objectStore(STORE).add(payload) : tx.objectStore(STORE).put({ ...payload, id })
        tx.oncomplete = () => resolve(request.result)
        tx.onerror = () => reject(request.error ?? new Error('局面库写入失败'))
        tx.onabort = () => reject(request.error ?? new Error('局面库写入被中止'))
      })
      return { record: { ...payload, id: id ?? Number(newId) }, persisted: true, duplicate: false }
    } catch (error) {
      if (error instanceof Error && error.message === '同一盘面已存在，未覆盖原记录') throw error
      // 唯一索引/并发下 ADD 失败时，查一次同内容记录：新增返回它，更新明确失败。
      const duplicate = await findByContentKey().catch(() => null)
      if (duplicate !== null) {
        if (id === null) return { record: duplicate, persisted: true, duplicate: true }
        if (duplicate.id !== id) throw new Error('同一盘面已存在，未覆盖原记录')
      }
      // 打开成功但事务失败（典型是配额）：不要退回内存。list() 仍读 IndexedDB，
      // 内存里的那条记录会在列表里“消失”，界面却以为本次会话可用。
      throw new Error('局面库写入失败，本地数据未改变')
    } finally {
      db.close()
    }
  },

  async delete(requested) {
    await settleDrain()
    const id = resolveId(requested)
    if (isFallbackId(id)) {
      pendingReplaces.delete(id)
      const result = (await memoryFallback?.delete(id)) ?? { deleted: false, persisted: false }
      if (memoryFallback?.count() === 0) memoryFallback = null
      return result
    }
    let db: IDBDatabase | null = null
    try {
      db = await openDatabase()
      /*
       * `deleted` 必须回答「本来有没有这一条」，不是「这条语句执行了没有」。
       * IDB 的 `delete` 对不存在的键同样成功，直接返回 true 会让内存实现
       * （`Map.delete` 返回 false）与它语义分叉，界面据此报「已删除」。
       */
      const deleted = await new Promise<boolean>((resolve, reject) => {
        const tx = db!.transaction(STORE, 'readwrite')
        const store = tx.objectStore(STORE)
        const probe = store.get(id)
        let existed = false
        probe.onsuccess = () => {
          existed = probe.result !== undefined
          if (existed) store.delete(id)
        }
        tx.oncomplete = () => resolve(existed)
        tx.onerror = () => reject(new Error('局面库删除失败'))
        tx.onabort = () => reject(new Error('局面库删除被中止'))
      })
      return { deleted, persisted: true }
    } catch {
      return (await memoryFallback?.delete(id)) ?? { deleted: false, persisted: false }
    } finally {
      db?.close()
    }
  },
}
