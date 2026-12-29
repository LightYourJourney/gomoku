import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BLACK, WHITE, type Point } from '../../core/types'
import { memoryGameRecords, type GameRecordInput } from '../../persist/gameRecords'
import { memoryPositions } from '../../persist/positions'
import { MAX_IMPORT_BYTES } from '../../persist/transfer/validate'
import { EMPTY_PROGRESS, type LearningProgress } from '../../persist/progress'
import { toBackupFile, toGameFile } from '../../persist/transfer/format'
import type { PersistedSession } from '../../persist/storage'
import { DataManagementPanel, type DataManagementServices } from './DataManagementPanel'

const MOVES: readonly Point[] = [
  { x: 3, y: 7 }, { x: 3, y: 9 },
  { x: 4, y: 7 }, { x: 4, y: 9 },
  { x: 5, y: 7 }, { x: 5, y: 9 },
  { x: 6, y: 7 }, { x: 6, y: 9 },
  { x: 7, y: 7 },
]

/** 另一盘黑棋竖着成五的棋谱：内容键与 `MOVES` 不同，导入时不会被判成重复。 */
const OTHER_MOVES: readonly Point[] = [
  { x: 2, y: 2 }, { x: 4, y: 2 },
  { x: 2, y: 3 }, { x: 4, y: 3 },
  { x: 2, y: 4 }, { x: 4, y: 4 },
  { x: 2, y: 5 }, { x: 4, y: 5 },
  { x: 2, y: 6 },
]

function record(): GameRecordInput {
  return {
    moves: [...MOVES],
    firstPlayer: BLACK,
    mode: 'pvp',
    humanColor: BLACK,
    difficulty: 'easy',
    resignedBy: null,
  }
}

function otherRecord(): GameRecordInput {
  return { ...record(), moves: [...OTHER_MOVES] }
}

const PROGRESS: LearningProgress = {
  ...EMPTY_PROGRESS,
  completedLessons: ['rules'],
  solvedPuzzles: ['win-h'],
}

const SESSION: PersistedSession = {
  schemaVersion: 2,
  moves: [{ x: 7, y: 7 }],
  firstPlayer: BLACK,
  mode: 'pve',
  humanColor: WHITE,
  difficulty: 'easy',
  resignedBy: null,
}

function services(overrides: Partial<DataManagementServices> = {}): DataManagementServices {
  return {
    now: () => Date.UTC(2026, 9, 22, 15, 30, 0),
    loadProgress: async () => PROGRESS,
    loadSession: () => SESSION,
    preferences: () => ({ theme: 'dark', showCoords: false, soundEnabled: true }),
    onMergeProgress: vi.fn(async () => {}),
    onRestorePreferences: vi.fn(),
    onRestoreSession: vi.fn(),
    ...overrides,
  }
}

function fileOf(value: unknown): File {
  return new File([JSON.stringify(value)], 'import.json', { type: 'application/json' })
}

let blobs: Blob[] = []
let clicks: string[] = []

beforeEach(() => {
  blobs = []
  clicks = []
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: (blob: Blob) => {
      blobs.push(blob)
      return 'blob:test'
    },
  })
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: () => {} })
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    clicks.push(this.download)
  })
})

afterEach(() => {
  vi.restoreAllMocks()
})

async function readBlob(): Promise<Record<string, unknown>> {
  await waitFor(() => expect(blobs).toHaveLength(1))
  return JSON.parse(await blobs[0]!.text()) as Record<string, unknown>
}

describe('数据管理面板 · 导出', () => {
  it('导出全部棋谱：文件名由注入时钟决定，内容可被解析器读回', async () => {
    const storage = memoryGameRecords()
    await storage.put(record())
    render(
      <DataManagementPanel positions={memoryPositions()} storage={storage} services={services()} onImported={vi.fn()} degraded={false} />,
    )

    fireEvent.click(screen.getByRole('button', { name: '导出全部棋谱' }))
    const payload = await readBlob()
    expect(clicks[0]).toBe('gomoku-lab-games-20261022153000.json')
    expect(payload.format).toBe('gomoku-lab.backup')
    expect(payload.games).toHaveLength(1)
    expect('progress' in payload).toBe(false)
  })

  it('损坏局面没有进入完整备份时，说明跳过数并提醒保留本地数据', async () => {
    const positions = { ...memoryPositions(), list: async () => ({ records: [], degraded: false, skipped: 2 }) }
    render(
      <DataManagementPanel positions={positions} storage={memoryGameRecords()} services={services()} onImported={vi.fn()} degraded={false} />,
    )
    fireEvent.click(screen.getByRole('button', { name: '完整备份' }))
    expect((await readBlob()).positions).toEqual([])
    const notice = await screen.findByTestId('export-notice')
    expect(notice).toHaveTextContent('跳过 2 个损坏局面')
    expect(notice).toHaveTextContent('请勿清除本地数据')
    expect(notice).toHaveClass('text-warn')
  })

  it('完整备份包含棋谱、进度、偏好与会话', async () => {
    const storage = memoryGameRecords()
    await storage.put(record())
    render(
      <DataManagementPanel positions={memoryPositions()} storage={storage} services={services()} onImported={vi.fn()} degraded={false} />,
    )

    fireEvent.click(screen.getByRole('button', { name: '完整备份' }))
    const payload = await readBlob()
    expect(payload).toMatchObject({
      format: 'gomoku-lab.backup',
      progress: { completedLessons: ['rules'], solvedPuzzles: ['win-h'] },
      preferences: { theme: 'dark', showCoords: false, soundEnabled: true },
      session: { moves: [{ x: 7, y: 7 }], resignedBy: null },
    })
  })

  it('空库导出全部棋谱时不伪造数据', async () => {
    render(
      <DataManagementPanel positions={memoryPositions()} storage={memoryGameRecords()} services={services()} onImported={vi.fn()} degraded={false} />,
    )
    fireEvent.click(screen.getByRole('button', { name: '导出全部棋谱' }))
    expect(await screen.findByTestId('import-error')).toHaveTextContent('空的')
    expect(blobs).toHaveLength(0)
  })

  it('导出前自检：导得回来但会丢掉一整段（例如会话段校验不过）同样不下载', async () => {
    // 解析器对可选段是「校验不过就跳过、记一条告警」，整体仍是 ok——只看 ok 拦不住这一类。
    const storage = memoryGameRecords()
    await storage.put(record())
    const broken: PersistedSession = { ...SESSION, moves: [{ x: 99, y: 99 }] }
    render(
      <DataManagementPanel
        positions={memoryPositions()}
        storage={storage}
        services={services({ loadSession: () => broken })}
        onImported={vi.fn()}
        degraded={false}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: '完整备份' }))
    expect(await screen.findByTestId('import-error')).toHaveTextContent('会话')
    expect(blobs).toHaveLength(0)
  })

  it('导出前自检：超出导入上限、本程序导不回来的文件不下载，并说明原因', async () => {
    // 导入限 2,000 局；导出原先不查，用户拿到的是一份恢复不了的「备份」。
    const storage = memoryGameRecords()
    for (let i = 0; i < 2_001; i++) await storage.put(record())
    render(
      <DataManagementPanel positions={memoryPositions()} storage={storage} services={services()} onImported={vi.fn()} degraded={false} />,
    )

    fireEvent.click(screen.getByRole('button', { name: '完整备份' }))
    expect(await screen.findByTestId('import-error')).toHaveTextContent('2000')
    fireEvent.click(screen.getByRole('button', { name: '导出全部棋谱' }))
    await waitFor(() => expect(screen.getByTestId('import-error')).toHaveTextContent('导不回来'))
    expect(blobs).toHaveLength(0)
  })
})

describe('数据管理面板 · 导入', () => {
  it('单盘导入：预览 → 确认 → 写入 → 结果', async () => {
    const storage = memoryGameRecords()
    const onImported = vi.fn()
    render(
      <DataManagementPanel positions={memoryPositions()} storage={storage} services={services()} onImported={onImported} degraded={false} />,
    )

    fireEvent.change(screen.getByTestId('import-file'), {
      target: { files: [fileOf(toGameFile(record()))] },
    })
    expect(await screen.findByRole('heading', { name: '导入预览' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '确认导入' }))

    expect(await screen.findByTestId('import-result')).toHaveTextContent('已导入 1 条')
    expect((await storage.list()).records).toHaveLength(1)
    expect(onImported).toHaveBeenCalledTimes(1)
  })

  /*
   * `role="status"` 随内容一起挂载时部分读屏不播报（`FeedbackBanner` 的约定）。
   * 导入结果与导出说明共用一个常驻播报区，只往里填内容。
   */
  it('导入结果写进常驻的播报区：导入之前它就在（空的）', async () => {
    render(
      <DataManagementPanel positions={memoryPositions()} storage={memoryGameRecords()} services={services()} onImported={vi.fn()} degraded={false} />,
    )
    const region = screen.getByTestId('data-status')
    expect(region).toHaveAttribute('role', 'status')
    expect(region).toBeEmptyDOMElement()

    fireEvent.change(screen.getByTestId('import-file'), {
      target: { files: [fileOf(toGameFile(record()))] },
    })
    fireEvent.click(await screen.findByRole('button', { name: '确认导入' }))

    const result = await screen.findByTestId('import-result')
    expect(region).toContainElement(result)
    expect(result).not.toHaveAttribute('role')
  })

  /*
   * 同一个 `role="status"` 隐含 aria-atomic：两条消息同时留在里面时，读屏会把
   * 旧的那条整段重念一遍（生产实测「已导出 1 条。已导入 1 条…」）。
   * 新事件开始时清掉旧事件，播报区只保留最后一条。
   */
  it('导出后再导入：播报区只含导入结果，旧导出说明被清掉', async () => {
    const storage = memoryGameRecords()
    await storage.put(record())
    render(
      <DataManagementPanel positions={memoryPositions()} storage={storage} services={services()} onImported={vi.fn()} degraded={false} />,
    )

    fireEvent.click(screen.getByRole('button', { name: '导出全部棋谱' }))
    expect(await screen.findByTestId('export-notice')).toHaveTextContent('已导出 1 条')

    fireEvent.change(screen.getByTestId('import-file'), {
      target: { files: [fileOf(toGameFile(otherRecord()))] },
    })
    await screen.findByRole('heading', { name: '导入预览' })
    fireEvent.click(screen.getByRole('button', { name: '确认导入' }))

    const result = await screen.findByTestId('import-result')
    const region = screen.getByTestId('data-status')
    expect(result).toHaveTextContent('已导入 1 条')
    expect(region).toContainElement(result)
    expect(screen.queryByTestId('export-notice')).not.toBeInTheDocument()
    expect(region).not.toHaveTextContent('已导出')
  })

  it('预览后原谱在别处被删除：「跳过重复」不得重新添加', async () => {
    const storage = memoryGameRecords()
    const original = await storage.put(record())
    const writes = vi.spyOn(storage, 'importMany')
    render(
      <DataManagementPanel positions={memoryPositions()} storage={storage} services={services()} onImported={vi.fn()} degraded={false} />,
    )
    fireEvent.change(screen.getByTestId('import-file'), {
      target: { files: [fileOf(toGameFile(record()))] },
    })
    const skip = await screen.findByRole('button', { name: '跳过重复' })
    await storage.delete(original.record.seq)
    fireEvent.click(skip)
    expect(await screen.findByTestId('import-result')).toHaveTextContent('跳过重复 1 条')
    expect(writes).not.toHaveBeenCalled()
    expect((await storage.list()).records).toEqual([])
  })

  it('重复单盘：预览明确说会跳过，确认后仍是 1 条', async () => {
    const storage = memoryGameRecords()
    await storage.put(record())
    render(
      <DataManagementPanel positions={memoryPositions()} storage={storage} services={services()} onImported={vi.fn()} degraded={false} />,
    )

    fireEvent.change(screen.getByTestId('import-file'), {
      target: { files: [fileOf(toGameFile(record()))] },
    })
    expect(await screen.findByText(/已经在库里/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '跳过重复' }))

    expect(await screen.findByTestId('import-result')).toHaveTextContent('跳过重复 1 条')
    expect((await storage.list()).records).toHaveLength(1)
  })

  it('取消预览不做任何写入', async () => {
    const storage = memoryGameRecords()
    render(
      <DataManagementPanel positions={memoryPositions()} storage={storage} services={services()} onImported={vi.fn()} degraded={false} />,
    )

    fireEvent.change(screen.getByTestId('import-file'), {
      target: { files: [fileOf(toGameFile(record()))] },
    })
    await screen.findByRole('heading', { name: '导入预览' })
    fireEvent.click(screen.getByRole('button', { name: '取消' }))

    expect(screen.queryByRole('heading', { name: '导入预览' })).not.toBeInTheDocument()
    expect((await storage.list()).records).toHaveLength(0)
  })

  it('进度合并失败时结果分项标失败，不显示合并完成', async () => {
    const storage = memoryGameRecords()
    render(
      <DataManagementPanel
        storage={storage}
        positions={memoryPositions()}
        services={services({
          onMergeProgress: async () => {
            throw new Error('进度写入失败')
          },
        })}
        onImported={vi.fn()}
        degraded={false}
      />,
    )

    fireEvent.change(screen.getByTestId('import-file'), {
      target: { files: [fileOf(toBackupFile({ games: [record()], progress: PROGRESS }))] },
    })
    await screen.findByRole('heading', { name: '导入预览' })
    fireEvent.click(screen.getByRole('button', { name: '确认导入' }))

    expect(await screen.findByTestId('import-result')).toHaveTextContent('学习/残局进度：失败')
  })

  it('棋谱段写入失败时中止整次导入，不再动进度/偏好/会话', async () => {
    const base = memoryGameRecords()
    const storage = {
      ...base,
      importMany: async () => ({ imported: 0, duplicates: 0, persisted: false, storage: 'failed' as const }),
    }
    const merge = vi.fn(async () => {})
    const restorePreferences = vi.fn()
    const restoreSession = vi.fn()
    render(
      <DataManagementPanel
        storage={storage}
        positions={memoryPositions()}
        services={services({
          onMergeProgress: merge,
          onRestorePreferences: restorePreferences,
          onRestoreSession: restoreSession,
        })}
        onImported={vi.fn()}
        degraded={false}
      />,
    )

    fireEvent.change(screen.getByTestId('import-file'), {
      target: { files: [fileOf(toBackupFile({ games: [record()], progress: PROGRESS, session: SESSION }))] },
    })
    await screen.findByRole('heading', { name: '导入预览' })
    fireEvent.click(screen.getByRole('button', { name: '确认导入' }))

    expect(await screen.findByTestId('import-error')).toHaveTextContent('其余各段均未改动')
    expect(merge).not.toHaveBeenCalled()
    expect(restorePreferences).not.toHaveBeenCalled()
    expect(restoreSession).not.toHaveBeenCalled()
  })

  it('库里只有坏记录时提示跳过数，而不是说库是空的', async () => {
    const base = memoryGameRecords()
    const unfinished = {
      ...record(),
      seq: 1,
      schemaVersion: 1,
      moves: [{ x: 7, y: 7 }],
      winner: null,
      createdAt: null,
    }
    const storage = {
      ...base,
      list: async () => ({ records: [unfinished], degraded: false, skipped: 1 }),
    }
    render(
      <DataManagementPanel positions={memoryPositions()} storage={storage} services={services()} onImported={vi.fn()} degraded={false} />,
    )

    fireEvent.click(screen.getByRole('button', { name: '导出全部棋谱' }))
    expect(await screen.findByTestId('import-error')).toHaveTextContent('已跳过 2 条')
  })

  it('预览显示文件自己的备份版本，不写死当前版本', async () => {
    const v1 = {
      format: 'gomoku-lab.backup',
      formatVersion: 1,
      board: { size: 15 },
      rules: 'freestyle',
      games: [],
    }
    render(
      <DataManagementPanel positions={memoryPositions()} storage={memoryGameRecords()} services={services()} onImported={vi.fn()} degraded={false} />,
    )
    fireEvent.change(screen.getByTestId('import-file'), { target: { files: [fileOf(v1)] } })
    await screen.findByRole('heading', { name: '导入预览' })
    expect(screen.getByText('备份格式版本：1')).toBeVisible()
  })

  it('预览列出局面无效原因，而不只报数量', async () => {
    const backup = toBackupFile({
      games: [record()],
      positions: [
        {
          title: '坏局面',
          cells: [0, 1] as unknown as number[],
          nextPlayer: BLACK,
          provenance: null,
        },
      ],
    })
    render(
      <DataManagementPanel positions={memoryPositions()} storage={memoryGameRecords()} services={services()} onImported={vi.fn()} degraded={false} />,
    )

    fireEvent.change(screen.getByTestId('import-file'), { target: { files: [fileOf(backup)] } })
    await screen.findByRole('heading', { name: '导入预览' })
    expect(screen.getByText(/第 1 个局面：/)).toBeVisible()
    expect(screen.getByText(/cells 必须是/)).toBeVisible()
  })

  it('导出跳过损坏/未结束记录并如实计数', async () => {
    const base = memoryGameRecords()
    const unfinished = {
      ...record(),
      seq: 1,
      schemaVersion: 1,
      moves: [{ x: 7, y: 7 }],
      winner: null,
      createdAt: null,
    }
    const storage = {
      ...base,
      list: async () => ({ records: [unfinished, { ...unfinished, seq: 2, moves: MOVES, winner: null }], degraded: false, skipped: 2 }),
    }
    render(
      <DataManagementPanel positions={memoryPositions()} storage={storage} services={services()} onImported={vi.fn()} degraded={false} />,
    )

    fireEvent.click(screen.getByRole('button', { name: '导出全部棋谱' }))
    expect(await screen.findByTestId('export-notice')).toHaveTextContent('跳过 3 条')
    // 导出说明同样填进常驻播报区，自己不带 role 现挂
    expect(screen.getByTestId('data-status')).toContainElement(screen.getByTestId('export-notice'))
    expect(screen.getByTestId('export-notice')).not.toHaveAttribute('role')
  })

  /*
   * 原先是拒绝导出（怕产出「成功」的空备份）。**2026-11-27 改为照常导出并写明**：
   * 拒绝会把用户手上那点只在会话里的数据也堵死（配额满时正是需要导出腾空间的时候），
   * 而备份里各段形状本来就能表达「这一段是空的」。诚实靠说明，不靠堵。
   */
  /*
   * 2026-11-30：`memoryPositions(true)` 是「局面库读不出来」时的兜底——列表只有本次会话里的，
   * 库里原有的局面不在其中。所有者裁定：完整备份照常导出，但用警告色写明它不含库里原有的。
   * （原先这条断言的是「局面含只在本次会话里的记录」，0 个局面时那句话自相矛盾。）
   */
  it('局面库读不出来时仍生成完整备份，并用警告写明不含库里原有的局面', async () => {
    render(
      <DataManagementPanel positions={memoryPositions(true)} storage={memoryGameRecords()} services={services()} onImported={vi.fn()} degraded={false} />,
    )
    fireEvent.click(screen.getByRole('button', { name: '完整备份' }))
    const notice = await screen.findByTestId('export-notice')
    expect(notice).toHaveTextContent(/读不到局面库/)
    expect(notice).toHaveTextContent(/不含库里原有的局面/)
    expect(notice).toHaveTextContent(/不要拿它当完整备份/)
    expect(notice).not.toHaveTextContent(/局面含只在本次会话里的记录/)
    expect(notice.className).toContain('text-warn')
    expect(blobs).toHaveLength(1)
  })

  it('棋谱库读不出来且本次会话里一条都没有：不下载，也不说「库是空的」', async () => {
    render(
      <DataManagementPanel positions={memoryPositions()} storage={memoryGameRecords(true)} services={services()} onImported={vi.fn()} degraded />,
    )
    fireEvent.click(screen.getByRole('button', { name: '导出全部棋谱' }))
    const error = await screen.findByTestId('import-error')
    expect(error).toHaveTextContent(/读不到棋谱库/)
    expect(error).not.toHaveTextContent('棋谱库是空的')
    expect(blobs).toHaveLength(0)
  })

  it('棋谱库读不出来但本次会话里有记录：导出它们，并写明库里原有的不在文件里', async () => {
    const storage = memoryGameRecords(true)
    await storage.put(record())
    render(
      <DataManagementPanel positions={memoryPositions()} storage={storage} services={services()} onImported={vi.fn()} degraded />,
    )
    fireEvent.click(screen.getByRole('button', { name: '导出全部棋谱' }))
    const notice = await screen.findByTestId('export-notice')
    expect(notice).toHaveTextContent(/已导出 1 条/)
    expect(notice).toHaveTextContent(/库里原有的棋谱现在读不到/)
    expect(notice.className).toContain('text-warn')
    expect(blobs).toHaveLength(1)
  })

  it('同一个超大文件连选两次：第二次也重新报一遍（提示节点换新，读屏才会再念）', async () => {
    render(
      <DataManagementPanel positions={memoryPositions()} storage={memoryGameRecords()} services={services()} onImported={vi.fn()} degraded={false} />,
    )
    const huge = new File(['x'], 'huge.json', { type: 'application/json' })
    Object.defineProperty(huge, 'size', { value: MAX_IMPORT_BYTES + 1 })

    fireEvent.change(screen.getByTestId('import-file'), { target: { files: [huge] } })
    const first = await screen.findByTestId('import-error')
    expect(first).toHaveTextContent('拒绝读取')

    fireEvent.change(screen.getByTestId('import-file'), { target: { files: [huge] } })
    const second = await screen.findByTestId('import-error')
    expect(second).toHaveTextContent('拒绝读取')
    expect(second).not.toBe(first)
  })

  it('棋谱库降级时照常导出屏幕上能看到的那些，并写明只来自本次会话', async () => {
    const base = memoryGameRecords()
    // 存储整体不可用时的读法：列表来自内存兜底，里面确实有一局。
    const sessionOnly = await base.put(record())
    const degradedStorage = {
      ...base,
      list: async () => ({ records: [sessionOnly.record], degraded: true, skipped: 0 }),
    }

    render(
      <DataManagementPanel positions={memoryPositions()} storage={degradedStorage} services={services()} onImported={vi.fn()} degraded={false} />,
    )
    fireEvent.click(screen.getByRole('button', { name: '导出全部棋谱' }))
    expect(await screen.findByTestId('export-notice')).toHaveTextContent(/含只在本次会话里的记录/)
    expect(blobs).toHaveLength(1)

    fireEvent.click(screen.getByRole('button', { name: '完整备份' }))
    expect(await screen.findByTestId('export-notice')).toHaveTextContent(/棋谱含只在本次会话里的记录/)
    expect(blobs).toHaveLength(2)
  })

  it('棋谱库降级且一条都没有时，仍如实说「空的」而不是导出一份空备份', async () => {
    const degradedStorage = {
      ...memoryGameRecords(),
      list: async () => ({ records: [], degraded: true, skipped: 0 }),
    }

    render(
      <DataManagementPanel positions={memoryPositions()} storage={degradedStorage} services={services()} onImported={vi.fn()} degraded={false} />,
    )
    fireEvent.click(screen.getByRole('button', { name: '导出全部棋谱' }))
    expect(await screen.findByTestId('import-error')).toHaveTextContent('棋谱库是空的')
    expect(blobs).toHaveLength(0)
  })

  it('完整备份 v2 包含自定义局面', async () => {
    const storage = memoryGameRecords()
    await storage.put(record())
    const positions = memoryPositions()
    await positions.save(
      { title: '天元', cells: Array(225).fill(0).map((_, i) => (i === 112 ? 1 : 0)), nextPlayer: 2, provenance: null },
      null,
      () => 1,
    )
    render(
      <DataManagementPanel positions={positions} storage={storage} services={services()} onImported={vi.fn()} degraded={false} />,
    )

    fireEvent.click(screen.getByRole('button', { name: '完整备份' }))
    const payload = await readBlob()
    expect(payload.formatVersion).toBe(2)
    expect(payload.positions).toHaveLength(1)
    expect((payload.positions as Array<{ title: string }>)[0]!.title).toBe('天元')
  })

  it('导入备份 v2 时按内容键合并自定义局面', async () => {
    const positions = memoryPositions()
    const backup = toBackupFile({
      games: [record()],
      positions: [
        { title: '天元', cells: Array(225).fill(0).map((_, i) => (i === 112 ? BLACK : 0)), nextPlayer: WHITE, provenance: null },
      ],
    })
    render(
      <DataManagementPanel positions={positions} storage={memoryGameRecords()} services={services()} onImported={vi.fn()} degraded={false} />,
    )

    fireEvent.change(screen.getByTestId('import-file'), { target: { files: [fileOf(backup)] } })
    await screen.findByRole('heading', { name: '导入预览' })
    fireEvent.click(screen.getByRole('button', { name: '确认导入' }))

    expect(await screen.findByTestId('import-result')).toHaveTextContent('自定义局面：导入 1 个')
    expect((await positions.list()).records[0]!.title).toBe('天元')
  })

  const TENGEN = {
    title: '天元',
    cells: Array(225).fill(0).map((_, i) => (i === 112 ? BLACK : 0)),
    nextPlayer: WHITE,
    provenance: null,
  }

  it('库里已有同一局面：预览就记作重复，不说可导入；结果一致', async () => {
    const positions = memoryPositions()
    await positions.save(TENGEN, null, () => 1)
    // 文件内彼此重复的那一个同样算重复（与棋谱同一口径）
    const other = { ...TENGEN, nextPlayer: BLACK }
    const backup = toBackupFile({ games: [], positions: [TENGEN, other, other] })
    render(
      <DataManagementPanel positions={positions} storage={memoryGameRecords()} services={services()} onImported={vi.fn()} degraded={false} />,
    )

    fireEvent.change(screen.getByTestId('import-file'), { target: { files: [fileOf(backup)] } })
    await screen.findByRole('heading', { name: '导入预览' })
    expect(screen.getByTestId('import-preview')).toHaveTextContent('自定义局面 3 个：可导入 1 个，重复 2 个，无效 0 个')
    fireEvent.click(screen.getByRole('button', { name: '确认导入' }))

    expect(await screen.findByTestId('import-result')).toHaveTextContent('自定义局面：导入 1 个，跳过重复 2 个')
  })

  it('局面段全部无效：不说「文件中没有自定义局面」，结果里报无效数', async () => {
    const backup = toBackupFile({
      games: [record()],
      positions: [{ ...TENGEN, cells: [0, 1] }],
    })
    render(
      <DataManagementPanel positions={memoryPositions()} storage={memoryGameRecords()} services={services()} onImported={vi.fn()} degraded={false} />,
    )

    fireEvent.change(screen.getByTestId('import-file'), { target: { files: [fileOf(backup)] } })
    await screen.findByRole('heading', { name: '导入预览' })
    expect(screen.queryByText('文件中没有自定义局面。')).not.toBeInTheDocument()
    expect(screen.getByText('自定义局面全部无效，已跳过。')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: '确认导入' }))

    expect(await screen.findByTestId('import-result')).toHaveTextContent('自定义局面：导入 0 个，跳过重复 0 个，无效 1 个')
  })

  it('明说完整备份包含自定义局面', () => {
    render(
      <DataManagementPanel positions={memoryPositions()} storage={memoryGameRecords()} services={services()} onImported={vi.fn()} degraded={false} />,
    )

    expect(screen.getByTestId('backup-scope')).toHaveTextContent('包含')
    expect(screen.getByTestId('backup-scope')).toHaveTextContent('自定义局面')
  })

  it('事务失败时明说没有写入，不冒充本次会话可用', async () => {
    const base = memoryGameRecords()
    const storage = {
      ...base,
      importMany: async () => ({
        imported: 0,
        duplicates: 0,
        persisted: false,
        storage: 'failed' as const,
      }),
    }
    render(
      <DataManagementPanel positions={memoryPositions()} storage={storage} services={services()} onImported={vi.fn()} degraded={false} />,
    )

    fireEvent.change(screen.getByTestId('import-file'), {
      target: { files: [fileOf(toGameFile(record()))] },
    })
    await screen.findByRole('heading', { name: '导入预览' })
    fireEvent.click(screen.getByRole('button', { name: '确认导入' }))

    expect(await screen.findByTestId('import-result')).toHaveTextContent('没有写入任何棋谱')
    expect((await base.list()).records).toHaveLength(0)
  })

  it('坏 JSON 精确报错，零写入', async () => {
    const storage = memoryGameRecords()
    render(
      <DataManagementPanel positions={memoryPositions()} storage={storage} services={services()} onImported={vi.fn()} degraded={false} />,
    )

    fireEvent.change(screen.getByTestId('import-file'), {
      target: { files: [new File(['{oops'], 'bad.json', { type: 'application/json' })] },
    })

    expect(await screen.findByTestId('import-error')).toHaveTextContent('不是合法的 JSON')
    expect((await storage.list()).records).toHaveLength(0)
  })

  it('备份导入：默认只合并进度，偏好与会话默认不覆盖', async () => {
    const storage = memoryGameRecords()
    const api = services()
    render(
      <DataManagementPanel positions={memoryPositions()} storage={storage} services={api} onImported={vi.fn()} degraded={false} />,
    )

    const backup = toBackupFile({
      games: [record()],
      progress: PROGRESS,
      preferences: { theme: 'dark', showCoords: false, soundEnabled: true },
      session: SESSION,
    })
    fireEvent.change(screen.getByTestId('import-file'), {
      target: { files: [fileOf(backup)] },
    })
    await screen.findByRole('heading', { name: '导入预览' })
    fireEvent.click(screen.getByRole('button', { name: '确认导入' }))

    expect(await screen.findByTestId('import-result')).toHaveTextContent('学习/残局进度：合并完成')
    expect(api.onMergeProgress).toHaveBeenCalledTimes(1)
    expect(api.onRestorePreferences).not.toHaveBeenCalled()
    expect(api.onRestoreSession).not.toHaveBeenCalled()
  })

  it('备份里一条无效棋谱：只导入有效的一条，并点名无效数量', async () => {
    const storage = memoryGameRecords()
    render(
      <DataManagementPanel positions={memoryPositions()} storage={storage} services={services()} onImported={vi.fn()} degraded={false} />,
    )

    const good = JSON.parse(JSON.stringify(toGameFile(record())))
    const bad = { ...good, moves: [...good.moves, good.moves[0]] }
    const backup = { ...toBackupFile({ games: [] }), games: [good, bad] }
    fireEvent.change(screen.getByTestId('import-file'), {
      target: { files: [fileOf(backup)] },
    })
    await screen.findByRole('heading', { name: '导入预览' })
    expect(screen.getByText(/无效 1 条/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '确认导入' }))

    expect(await screen.findByTestId('import-result')).toHaveTextContent('无效 1 条')
    expect((await storage.list()).records).toHaveLength(1)
  })

  it.each(['保持', '换好文件', '换坏文件'])('确认后%s：锁定已提交选项，迟到的结果不接管新预览', async (replacement) => {
    const storage = memoryGameRecords()
    const api = services({ onSessionSkipped: vi.fn() })
    const onImported = vi.fn()
    let release!: () => void
    const held = new Promise<void>((resolve) => { release = resolve })
    const write = storage.importMany
    vi.spyOn(storage, 'importMany').mockImplementationOnce(async (records) => {
      await held
      return write(records)
    })
    render(
      <DataManagementPanel positions={memoryPositions()} storage={storage} services={api} onImported={onImported} degraded={false} />,
    )
    const input = screen.getByTestId('import-file')
    const backup = toBackupFile({
      games: [record()], session: SESSION, progress: PROGRESS, positions: [TENGEN],
      preferences: { theme: 'dark', showCoords: true, soundEnabled: false },
    })
    fireEvent.change(input, { target: { files: [fileOf(backup)] } })
    fireEvent.click(await screen.findByRole('switch', { name: '恢复上次对局会话' }))
    fireEvent.click(screen.getByRole('button', { name: '确认导入' }))
    expect(storage.importMany).toHaveBeenCalledOnce()
    if (replacement === '保持') {
      const switches = screen.getAllByRole('switch')
      expect(switches).toHaveLength(4)
      for (const toggle of switches) expect(toggle).toBeDisabled()
    } else {
      // 第二次选取的 change 事件迟到，也要让旧面板退出；文件无效时没有新弹窗接手。
      const next = replacement === '换坏文件' ? new File(['{'], 'bad.json') : fileOf(toGameFile(otherRecord()))
      fireEvent.change(input, { target: { files: [next] } })
      if (replacement === '换坏文件') {
        expect(await screen.findByTestId('import-error')).toHaveTextContent('不是合法的 JSON')
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      } else {
        fireEvent.click(await screen.findByRole('button', { name: '确认导入' }))
        expect(await screen.findByTestId('import-result')).toHaveTextContent('已导入 1 条')
      }
    }
    release()
    if (replacement === '保持') {
      expect(await screen.findByTestId('import-result')).toHaveTextContent('当前对局会话：已恢复')
      expect(api.onRestoreSession).toHaveBeenCalledOnce()
    } else {
      await waitFor(() => expect(api.onSessionSkipped).toHaveBeenCalledOnce())
      expect(api.onRestoreSession).not.toHaveBeenCalled()
      expect(onImported).toHaveBeenCalledTimes(replacement === '换坏文件' ? 0 : 1)
    }
    expect((await storage.list()).records).toHaveLength(replacement === '换好文件' ? 2 : 1)
  })

  it('慢文件解析未完成时又选择了另一个文件：慢文件晚到不覆盖后选文件的预览', async () => {
    const storage = memoryGameRecords()
    render(
      <DataManagementPanel positions={memoryPositions()} storage={storage} services={services()} onImported={vi.fn()} degraded={false} />,
    )

    let resolveSlow!: (value: string) => void
    const slowFile = new File(['{}'], 'slow.json', { type: 'application/json' })
    Object.defineProperty(slowFile, 'text', {
      value: () =>
        new Promise<string>((resolve) => {
          resolveSlow = resolve
        }),
    })
    const fastFile = fileOf(toBackupFile({ games: [record(), otherRecord()] }))

    const input = screen.getByTestId('import-file')
    fireEvent.change(input, { target: { files: [slowFile] } })
    fireEvent.change(input, { target: { files: [fastFile] } })

    const preview = await screen.findByRole('heading', { name: '导入预览' })
    expect(preview.parentElement).toHaveTextContent('棋谱 2 条')

    resolveSlow(JSON.stringify(toGameFile(record())))
    await waitFor(() => new Promise((r) => setTimeout(r, 10)))

    expect(screen.getByRole('heading', { name: '导入预览' }).parentElement).toHaveTextContent('棋谱 2 条')
  })
})
