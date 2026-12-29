import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AiEngine } from '../../ai/engine'
import type { SearchResponse } from '../../ai/types'
import { ENGINE_VERSION } from '../../ai/version'
import { BLACK } from '../../core/types'
import { memoryGameRecords } from '../../persist/gameRecords'
import { inputFromPosition, memoryPositions, positionContentKey } from '../../persist/positions'
import { applyEdit, createPosition } from '../../core/position'
import { MAX_IMPORT_BYTES } from '../../persist/transfer/validate'
import { toPositionFile } from '../../persist/transfer/position'
import { FALLBACK_WARNING } from '../../lib/confidence-labels'
import { PositionEditor } from './PositionEditor'

function engineThat(response: (request: { requestId: number; gameVersion: number }) => SearchResponse): AiEngine {
  return {
    search: vi.fn(async (request) => response(request)),
    handleResponse() {},
    handleError() {},
    cancel() {},
    dispose() {},
  }
}

const idle = engineThat((request) => ({
  requestId: request.requestId,
  gameVersion: request.gameVersion,
  move: { x: 7, y: 7 },
  score: 12,
  depth: 5,
  nodes: 321,
  elapsedMs: 42,
  confidence: 'complete',
  reason: 'search',
  candidates: [
    { move: { x: 7, y: 7 }, score: 12, attack: 'three', defense: 'none' },
    { move: { x: 8, y: 8 }, score: 8, attack: 'three', defense: 'none' },
  ],
  urgency: 'normal',
}))

function setup(overrides: Partial<Parameters<typeof PositionEditor>[0]> = {}) {
  const positions = memoryPositions()
  const records = memoryGameRecords()
  return render(
    <PositionEditor
      engine={idle}
      records={records}
      positions={positions}
      onExit={vi.fn()}
      now={() => Date.UTC(2026, 9, 23, 1, 2, 3)}
      {...overrides}
    />,
  )
}

beforeEach(() => {
  localStorage.clear()
})

describe('PositionEditor —— 导入边界', () => {
  // 只控制文件读取何时结束，解析、棋盘与撤销都走真实组件。
  function beginSlowImport() {
    let finish!: (text: string) => void
    const pending = new Promise<string>((resolve) => { finish = resolve })
    const file = new File(['{}'], 'slow.json')
    Object.defineProperty(file, 'text', { value: () => pending })
    fireEvent.change(screen.getByTestId('position-file'), { target: { files: [file] } })
    return async () => {
      await act(async () => {
        finish(JSON.stringify(toPositionFile(createPosition(), '迟到的导入', null)))
        await pending
      })
    }
  }

  it('慢文件读取中落子：保留编辑和撤销历史', async () => {
    setup()
    const finish = beginSlowImport()
    fireEvent.click(screen.getByTestId('intersection-7-7'))
    await finish()
    expect(screen.getByTestId('stone-7-7')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: '撤销' }))
    expect(screen.queryByTestId('stone-7-7')).toBeNull()
    expect(screen.getByRole('button', { name: '重做' })).toBeEnabled()
  })

  it('慢文件读取中改名：保留新标题', async () => {
    setup()
    const finish = beginSlowImport()
    fireEvent.change(screen.getByLabelText('局面名称'), { target: { value: '我的局面' } })
    await finish()
    expect(screen.getByLabelText('局面名称')).toHaveValue('我的局面')
  })

  it('后来选的文件超限被拒绝，也要作废先前在读的文件', async () => {
    setup()
    const finish = beginSlowImport()
    const large = new File(['{}'], 'large.json')
    Object.defineProperty(large, 'size', { value: MAX_IMPORT_BYTES + 1 })
    fireEvent.change(screen.getByTestId('position-file'), { target: { files: [large] } })
    await finish()
    expect(screen.getByTestId('position-error')).toHaveTextContent('文件超过')
    expect(screen.getByLabelText('局面名称')).not.toHaveValue('迟到的导入')
  })

  it('超过大小上限的文件在读入前就被拒绝', async () => {
    setup()
    const file = new File(['{}'], 'huge.json', { type: 'application/json' })
    Object.defineProperty(file, 'size', { value: MAX_IMPORT_BYTES + 1 })
    const text = vi.fn()
    Object.defineProperty(file, 'text', { value: text })

    fireEvent.change(screen.getByTestId('position-file'), {
      target: { files: [file] },
    })

    expect(await screen.findByTestId('position-error')).toHaveTextContent('文件超过')
    expect(text).not.toHaveBeenCalled()
  })
})

describe('PositionEditor —— 编辑', () => {
  it('点击空点放黑棋，切换工具后放白棋，擦除', () => {
    setup()
    expect(screen.getByTestId('position-kind')).toHaveTextContent('自由摆盘')

    fireEvent.click(screen.getByTestId('intersection-7-7'))
    expect(screen.getByTestId('stone-7-7')).toHaveAttribute('data-player', '1')

    fireEvent.click(screen.getByRole('button', { name: '工具：白棋' }))
    fireEvent.click(screen.getByTestId('intersection-8-8'))
    expect(screen.getByTestId('stone-8-8')).toHaveAttribute('data-player', '2')

    fireEvent.click(screen.getByRole('button', { name: '工具：擦除' }))
    fireEvent.click(screen.getByTestId('intersection-8-8'))
    expect(screen.queryByTestId('stone-8-8')).not.toBeInTheDocument()
  })

  it('键盘回车在焦点格落子', () => {
    setup()
    const cell = screen.getByTestId('intersection-7-7')
    fireEvent.focus(cell)
    fireEvent.keyDown(cell, { key: 'Enter' })
    expect(screen.getByTestId('stone-7-7')).toBeInTheDocument()
  })

  it('撤销与重做', () => {
    setup()
    fireEvent.click(screen.getByTestId('intersection-7-7'))
    fireEvent.click(screen.getByRole('button', { name: '撤销' }))
    expect(screen.queryByTestId('stone-7-7')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '重做' }))
    expect(screen.getByTestId('stone-7-7')).toBeInTheDocument()
  })

  it('设置下一手会立即反映到棋盘语义', () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: '下一手：白棋' }))
    expect(screen.getByRole('button', { name: '下一手：白棋' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(screen.getByRole('button', { name: '工具：黑棋' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })
})

describe('PositionEditor —— 分享', () => {
  it('在 /review/editor 里生成的链接指向应用根，不带页面地址', async () => {
    window.history.replaceState(null, '', '/review/editor')
    setup()
    fireEvent.click(screen.getByTestId('intersection-7-7'))

    fireEvent.click(screen.getByRole('button', { name: '分享局面' }))
    fireEvent.click(await screen.findByRole('button', { name: /分享当前局面/ }))

    const link = new URL((await screen.findByTestId('share-link') as HTMLInputElement).value)
    expect(link.pathname).toBe('/')
    expect(link.hash).toMatch(/^#share=/)
    window.history.replaceState(null, '', '/')
  })
})

describe('PositionEditor —— 分析', () => {
  it('合法局面调用引擎并显示候选/深度/节点/耗时/可靠度', async () => {
    setup()
    fireEvent.click(screen.getByTestId('intersection-7-7'))
    fireEvent.click(screen.getByRole('button', { name: '工具：白棋' }))
    fireEvent.click(screen.getByTestId('intersection-8-8'))

    fireEvent.click(screen.getByRole('button', { name: '分析当前局面' }))
    const panel = await screen.findByTestId('position-analysis')
    expect(panel).toHaveTextContent('深度 5 层')
    expect(panel).toHaveTextContent('节点 321')
    expect(panel).toHaveTextContent('42 ms')
    expect(panel).toHaveTextContent('结论 搜满档位深度')
    expect(panel).not.toHaveTextContent('不保证最优')
    expect(panel).toHaveTextContent('H8')
    // 分析结论必须注明引擎（AGENTS）；复盘页早就这么做，编辑器曾经漏了。
    expect(panel).toHaveTextContent(`引擎 ${ENGINE_VERSION}`)
  })

  it('离开编辑器时取消在飞的分析，不让它留在只读 Worker 上挡住之后的提示', () => {
    const cancel = vi.fn()
    const pendingEngine: AiEngine = {
      ...idle,
      search: vi.fn(() => new Promise<SearchResponse>(() => {})),
      cancel,
    }
    const view = setup({ engine: pendingEngine })
    fireEvent.click(screen.getByTestId('intersection-7-7'))
    fireEvent.click(screen.getByRole('button', { name: '工具：白棋' }))
    fireEvent.click(screen.getByTestId('intersection-8-8'))
    fireEvent.click(screen.getByRole('button', { name: '分析当前局面' }))
    const requestId = vi.mocked(pendingEngine.search).mock.calls[0]![0].requestId

    view.unmount()

    expect(cancel).toHaveBeenCalledWith(requestId)
  })

  it('一层都没搜完的结论带警示语，其余不带', async () => {
    const fallback = engineThat((request) => ({
      requestId: request.requestId,
      gameVersion: request.gameVersion,
      move: { x: 7, y: 6 },
      score: 12,
      depth: 0,
      nodes: 0,
      elapsedMs: 800,
      confidence: 'fallback',
      reason: 'timeout',
      candidates: [{ move: { x: 7, y: 6 }, score: 12, attack: 'three', defense: 'none' }],
      urgency: 'normal',
    }))
    setup({ engine: fallback })
    fireEvent.click(screen.getByTestId('intersection-7-7'))
    fireEvent.click(screen.getByRole('button', { name: '工具：白棋' }))
    fireEvent.click(screen.getByTestId('intersection-8-8'))

    fireEvent.click(screen.getByRole('button', { name: '分析当前局面' }))
    const panel = await screen.findByTestId('position-analysis')
    expect(panel).toHaveTextContent('结论 一步贪心兜底')
    expect(panel).toHaveTextContent(FALLBACK_WARNING)
  })

  it('已有胜利连线时不调用引擎，给出原因', () => {
    const engine = engineThat(() => { throw new Error('不该调用') })
    setup({ engine })
    for (const x of [0, 1, 2, 3, 4]) {
      fireEvent.click(screen.getByTestId(`intersection-${x}-0`))
    }
    expect(screen.getByTestId('position-issues')).toHaveTextContent('已结束')
    expect(screen.getByRole('button', { name: '分析当前局面' })).toBeDisabled()
  })

  it('所选档位随请求发出，结果显示实际档位，预算在技术细节里', async () => {
    const search = vi.fn(idle.search)
    const engine: AiEngine = { ...idle, search }
    setup({ engine })
    fireEvent.click(screen.getByTestId('intersection-7-7'))
    fireEvent.click(screen.getByRole('button', { name: '工具：白棋' }))
    fireEvent.click(screen.getByTestId('intersection-8-8'))

    fireEvent.change(screen.getByLabelText('分析档位'), { target: { value: 'hard' } })
    fireEvent.click(screen.getByRole('button', { name: '分析当前局面' }))
    const panel = await screen.findByTestId('position-analysis')
    expect(search.mock.calls[0]![0].difficulty).toBe('hard')
    expect(search.mock.calls[0]![0].budgetMs).toBeUndefined()
    expect(panel).toHaveTextContent('高级')
    expect(screen.getByTestId('position-analysis-budget')).toHaveTextContent('1600ms')
  })
})

describe('PositionEditor —— 保存与载入', () => {
  it('保存后从下拉重新打开', async () => {
    const positions = memoryPositions()
    setup({ positions })
    fireEvent.click(screen.getByTestId('intersection-7-7'))
    fireEvent.change(screen.getByLabelText('局面名称'), { target: { value: '斜月研究' } })
    fireEvent.click(screen.getByRole('button', { name: '保存局面' }))
    await screen.findByText(/只写进了内存兜底/)

    fireEvent.click(screen.getByRole('button', { name: '清空' }))
    expect(screen.queryByTestId('stone-7-7')).not.toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('打开已保存局面'), {
      target: { value: String((await positions.list()).records[0]!.id) },
    })
    fireEvent.click(screen.getByRole('button', { name: '打开' }))
    expect(screen.getByTestId('stone-7-7')).toBeInTheDocument()
  })

  /**
   * 下拉框**只记录所选**，不直接覆盖盘面。
   *
   * 原先 `onChange` 即 `loadSaved`：键盘在下拉框上按方向键会逐条触发 change，
   * 当前盘面被一条条覆盖，而编辑器的撤销撤不回「打开」。
   */
  it('在下拉里换选不覆盖当前盘面，点「打开」才载入；未选时「打开」禁用', async () => {
    const positions = memoryPositions()
    setup({ positions })
    fireEvent.click(screen.getByTestId('intersection-7-7'))
    fireEvent.change(screen.getByLabelText('局面名称'), { target: { value: '旧局面' } })
    fireEvent.click(screen.getByRole('button', { name: '保存局面' }))
    await screen.findByText(/只写进了内存兜底/)

    fireEvent.click(screen.getByRole('button', { name: '清空' }))
    fireEvent.click(screen.getByTestId('intersection-3-3'))

    const select = screen.getByLabelText('打开已保存局面')
    fireEvent.change(select, { target: { value: '' } })
    expect(screen.getByRole('button', { name: '打开' })).toBeDisabled()

    fireEvent.change(select, { target: { value: String((await positions.list()).records[0]!.id) } })
    // 只是选中：盘面还是刚摆的那一手
    expect(screen.getByTestId('stone-3-3')).toBeInTheDocument()
    expect(screen.queryByTestId('stone-7-7')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '打开' }))
    expect(screen.getByTestId('stone-7-7')).toBeInTheDocument()
    expect(screen.queryByTestId('stone-3-3')).not.toBeInTheDocument()
  })

  it('下拉里选了别的但还没「打开」时，不显示针对当前那条的删除——免得以为删的是新选的', async () => {
    const positions = memoryPositions()
    setup({ positions })
    fireEvent.click(screen.getByTestId('intersection-7-7'))
    fireEvent.change(screen.getByLabelText('局面名称'), { target: { value: '旧局面' } })
    fireEvent.click(screen.getByRole('button', { name: '保存局面' }))
    await screen.findByText(/只写进了内存兜底/)
    expect(screen.getByRole('button', { name: '删除已保存局面' })).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('打开已保存局面'), { target: { value: '' } })

    expect(screen.queryByRole('button', { name: '删除已保存局面' })).not.toBeInTheDocument()
  })

  // 棋谱库界面不显示 seq（降级时还是 13 位的兜底号）：下拉项要用库里看得到的结果与时间认。
  it('棋谱下拉项写「结果 · 时间 · 手数」，与棋谱库同一种写法', async () => {
    const records = memoryGameRecords()
    const game = {
      moves: [{ x: 7, y: 7 }, { x: 7, y: 8 }, { x: 8, y: 8 }],
      firstPlayer: BLACK,
      mode: 'pvp',
      humanColor: BLACK,
      difficulty: 'easy',
    } as const
    await records.put({ ...game, resignedBy: 2, createdAt: new Date(2026, 9, 23, 9, 5).getTime() })
    await records.put({ ...game, resignedBy: null })
    setup({ records })

    expect(
      await screen.findByRole('option', { name: '黑方胜（对手认输） · 2026-10-23 09:05 · 3 手' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('option', { name: '和棋 · 时间未知 · 3 手' })).toBeInTheDocument()
  })

  it('载入合法棋谱第 N 手并标为已知手顺', async () => {
    const records = memoryGameRecords()
    await records.put({
      moves: [{ x: 7, y: 7 }, { x: 7, y: 8 }, { x: 8, y: 8 }],
      firstPlayer: BLACK,
      mode: 'pvp',
      humanColor: BLACK,
      difficulty: 'easy',
      resignedBy: null,
    })
    setup({ records })
    await screen.findByRole('option', { name: /3 手$/ })

    fireEvent.change(screen.getByLabelText('棋谱'), { target: { value: '1' } })
    fireEvent.change(screen.getByLabelText('载入手数'), { target: { value: '2' } })
    fireEvent.click(screen.getByRole('button', { name: '载入' }))

    expect(screen.getByTestId('position-kind')).toHaveTextContent('第 2 手')
    expect(screen.getByTestId('stone-7-7')).toBeInTheDocument()
    expect(screen.getByTestId('stone-7-8')).toBeInTheDocument()
  })

  it('保存后显示最近保存时间；删除需二次确认且不丢当前棋盘', async () => {
    const positions = memoryPositions()
    setup({ positions })
    fireEvent.click(screen.getByTestId('intersection-7-7'))
    fireEvent.click(screen.getByRole('button', { name: '保存局面' }))
    await screen.findByText(/只写进了内存兜底/)

    expect(screen.getByTestId('position-saved-at')).toHaveTextContent(
      /最近保存：\d{4}-\d{2}-\d{2} \d{2}:\d{2}/,
    )

    fireEvent.click(screen.getByRole('button', { name: '删除已保存局面' }))
    expect(screen.getByRole('button', { name: '确认删除' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '确认删除' }))

    await waitFor(() =>
      expect(screen.getByTestId('position-notice')).toHaveTextContent('只删了本次会话'),
    )
    expect(screen.queryByTestId('position-saved-at')).not.toBeInTheDocument()
    expect(screen.getByTestId('stone-7-7')).toBeInTheDocument()
    expect((await positions.list()).records).toHaveLength(0)
  })

  it('删除失败时保留当前选择并显式报错', async () => {
    const base = memoryPositions()
    const positions = {
      ...base,
      delete: vi.fn(async () => ({ deleted: false, persisted: false })),
    }
    setup({ positions })
    fireEvent.click(screen.getByTestId('intersection-7-7'))
    fireEvent.click(screen.getByRole('button', { name: '保存局面' }))
    await screen.findByText(/只写进了内存兜底/)
    const savedId = (await positions.list()).records[0]!.id

    fireEvent.click(screen.getByRole('button', { name: '删除已保存局面' }))
    fireEvent.click(screen.getByRole('button', { name: '确认删除' }))

    await waitFor(() =>
      expect(screen.getByTestId('position-error')).toHaveTextContent('删除'),
    )
    expect(screen.getByTestId('position-saved-at')).toBeInTheDocument()
    expect(screen.getByLabelText('打开已保存局面')).toHaveValue(String(savedId))
    expect((await positions.list()).records).toHaveLength(1)
  })

  it('取消删除不会移除记录或清空当前选择', async () => {
    const positions = memoryPositions()
    setup({ positions })
    fireEvent.click(screen.getByTestId('intersection-7-7'))
    fireEvent.click(screen.getByRole('button', { name: '保存局面' }))
    await screen.findByText(/只写进了内存兜底/)
    const savedId = (await positions.list()).records[0]!.id

    fireEvent.click(screen.getByRole('button', { name: '删除已保存局面' }))
    fireEvent.click(screen.getByRole('button', { name: '取消' }))

    expect(screen.queryByRole('button', { name: '确认删除' })).not.toBeInTheDocument()
    expect(screen.getByTestId('position-saved-at')).toBeInTheDocument()
    expect(screen.getByLabelText('打开已保存局面')).toHaveValue(String(savedId))
    expect((await positions.list()).records).toHaveLength(1)
  })

  /*
    「确认删除」「取消」按下去，按钮自己被卸载（删成功时整块都没了），焦点掉到 body。
    先 focus() 再点，模拟键盘按下——`fireEvent.click` 自己不移焦点。
  */
  it('取消删除后焦点回到「删除已保存局面」，不掉到 body', async () => {
    setup()
    fireEvent.click(screen.getByTestId('intersection-7-7'))
    fireEvent.click(screen.getByRole('button', { name: '保存局面' }))
    await screen.findByText(/只写进了内存兜底/)

    fireEvent.click(screen.getByRole('button', { name: '删除已保存局面' }))
    const cancel = screen.getByRole('button', { name: '取消' })
    cancel.focus()
    fireEvent.click(cancel)

    expect(document.activeElement).not.toBe(document.body)
    expect(screen.getByRole('button', { name: '删除已保存局面' })).toHaveFocus()
  })

  it('确认删除后焦点落到「打开已保存局面」下拉框，不掉到 body', async () => {
    setup()
    fireEvent.click(screen.getByTestId('intersection-7-7'))
    fireEvent.click(screen.getByRole('button', { name: '保存局面' }))
    await screen.findByText(/只写进了内存兜底/)

    fireEvent.click(screen.getByRole('button', { name: '删除已保存局面' }))
    const confirm = screen.getByRole('button', { name: '确认删除' })
    confirm.focus()
    fireEvent.click(confirm)

    await waitFor(() =>
      expect(screen.getByTestId('position-notice')).toHaveTextContent('只删了本次会话'),
    )
    expect(document.activeElement).not.toBe(document.body)
    expect(screen.getByLabelText('打开已保存局面')).toHaveFocus()
  })
})

/*
 * 2026-11-27 全量审查：库不可用期间保存的那条只进了内存兜底，补写回库时换了号。
 * 编辑器手里还是兜底号，按号在列表里找不到——「最近保存」与删除区块整块消失。
 * 内容键在补写前后不变（唯一索引就是它）：保存后按它把选择改到列表里那条的号上。
 * （2026-11-30：原先还有一层「渲染时按内容键兜底」，删掉它这条用例照样绿——
 * 那层没有任何路径走得到，已移除；这里钉的就是保存后改号这一步。）
 */
describe('PositionEditor —— 补写回库换了号之后', () => {
  it('降级期间 A 改成 B 的盘面：恢复后不把打开的记录切到 B，也不能误删 B', async () => {
    const positions = memoryPositions()
    const a = await positions.save(inputFromPosition(createPosition(), '甲', null), null, () => 1)
    const other = inputFromPosition(applyEdit(createPosition(), { x: 7, y: 7 }, 'black'), '乙', null)
    await positions.save(other, null, () => 2)
    const save = vi.spyOn(positions, 'save').mockResolvedValueOnce({
      record: { ...a.record, ...other, id: 900_000, contentKey: positionContentKey(other) },
      persisted: false, duplicate: false,
    })
    setup({ positions })
    await screen.findByRole('option', { name: '甲' })
    fireEvent.change(screen.getByLabelText('打开已保存局面'), { target: { value: String(a.record.id) } })
    fireEvent.click(screen.getByRole('button', { name: '打开' }))
    fireEvent.click(screen.getByTestId('intersection-7-7'))
    fireEvent.click(screen.getByRole('button', { name: '保存局面' }))
    await waitFor(() => expect(save).toHaveBeenCalled())
    await waitFor(() => expect(screen.getByLabelText('打开已保存局面')).toHaveValue(''))
    expect(screen.getByTestId('position-error')).toHaveTextContent(/未覆盖/)
    expect(screen.queryByRole('button', { name: '删除已保存局面' })).not.toBeInTheDocument()
    expect(screen.getByTestId('stone-7-7')).toBeVisible()
  })

  it('保存后列表里那条换了号：选择跟到新号上，最近保存与删除仍在，删的也是新号', async () => {
    const base = memoryPositions()
    const positions = {
      ...base,
      // 兜底号只能由存储层确认已补写到 5 号，不能按盘面推断。
      get: async (id: number) => {
        const saved = await base.get(id === 900_000 ? 1 : id)
        return saved === null ? null : { ...saved, id: 5 }
      },
      // 保存返回兜底号；随后列表里同一条的号已经变成库号。
      save: async (input: Parameters<typeof base.save>[0], id: number | null, now: () => number) => {
        const result = await base.save(input, id, now)
        return { ...result, record: { ...result.record, id: 900_000 } }
      },
      list: async () => {
        const listed = await base.list()
        return { ...listed, records: listed.records.map((record) => ({ ...record, id: 5 })) }
      },
    }
    setup({ positions })
    fireEvent.click(screen.getByTestId('intersection-7-7'))
    fireEvent.click(screen.getByRole('button', { name: '保存局面' }))

    await screen.findByText(/只写进了内存兜底/)
    expect(screen.getByTestId('position-saved-at')).toHaveTextContent(/最近保存/)
    expect(screen.getByRole('button', { name: '删除已保存局面' })).toBeInTheDocument()

    // 删除走的是列表里的新号，不是保存时拿到的兜底号。
    const deleted: number[] = []
    const realDelete = positions.delete
    positions.delete = async (id: number) => {
      deleted.push(id)
      return realDelete(id)
    }
    fireEvent.click(screen.getByRole('button', { name: '删除已保存局面' }))
    fireEvent.click(screen.getByRole('button', { name: '确认删除' }))
    await waitFor(() => expect(deleted).toEqual([5]))
  })
})

/*
 * 「按下即被禁用」的三颗按钮：撤销/重做走到头、保存期间。Chrome 会把焦点丢到 body。
 * 撤销/重做用焦点交接把落点交给反方向那颗；保存与对战页「求提示」同一做法——
 * `aria-disabled`，焦点留在按钮上（2026-11-30：原先交给名称输入框，结果每次保存
 * 焦点都被拽走、保存完也不回来）。
 */
describe('PositionEditor —— 按钮被禁用后焦点不掉到 body', () => {
  it('撤销走到头 → 焦点落在「重做」；重做走到头 → 回到「撤销」', () => {
    setup()
    fireEvent.click(screen.getByTestId('intersection-7-7'))

    const undo = screen.getByRole('button', { name: '撤销' })
    undo.focus()
    fireEvent.click(undo)
    expect(undo).toBeDisabled()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '重做' }))

    const redo = screen.getByRole('button', { name: '重做' })
    redo.focus()
    fireEvent.click(redo)
    expect(redo).toBeDisabled()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '撤销' }))
  })

  it('保存期间按钮是 aria-disabled：焦点留在按钮上，连点不重复保存', async () => {
    const base = memoryPositions()
    let release: (() => void) | null = null
    let calls = 0
    const positions = {
      ...base,
      save: (input: Parameters<typeof base.save>[0], id: number | null, now: () => number) =>
        new Promise<Awaited<ReturnType<typeof base.save>>>((resolve) => {
          calls += 1
          release = () => resolve(base.save(input, id, now))
        }),
    }
    setup({ positions })
    fireEvent.click(screen.getByTestId('intersection-7-7'))

    const saveButton = screen.getByRole('button', { name: '保存局面' })
    saveButton.focus()
    fireEvent.click(saveButton)

    const busy = screen.getByRole('button', { name: '保存中…' })
    expect(busy).toBe(saveButton)
    expect(busy).toHaveAttribute('aria-disabled', 'true')
    expect(busy).not.toBeDisabled()
    expect(document.activeElement).toBe(busy)

    fireEvent.click(busy)
    expect(calls).toBe(1)

    release!()
    await screen.findByText(/已保存|只写进了内存兜底/)
    // 保存完焦点还在这颗按钮上，按钮恢复可用。
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '保存局面' }))
    expect(screen.getByRole('button', { name: '保存局面' })).not.toHaveAttribute('aria-disabled')
  })
})

/*
 * 2026-12-01 全量审查：保存只挡住了「保存」自己。保存在飞时打开别的局面，保存回来会把
 * 选择与标题写回保存前那一条——棋盘是 B、选择却是 A，再保存就把 B 的盘面盖到 A 上，删除也删 A。
 */
it('保存在飞时打开了另一条：回来后不把选择改回原来那条，之后的保存落在新打开的那条上', async () => {
  const base = memoryPositions()
  const clock = () => 1
  const a = (await base.save(inputFromPosition(applyEdit(createPosition(), { x: 7, y: 7 }, 'black'), 'A', null), null, clock)).record
  const b = (await base.save(inputFromPosition(applyEdit(createPosition(), { x: 3, y: 3 }, 'black'), 'B', null), null, clock)).record
  let release: (() => void) | null = null
  const positions = {
    ...base,
    save: (input: Parameters<typeof base.save>[0], id: number | null, now: () => number) =>
      new Promise<Awaited<ReturnType<typeof base.save>>>((resolve) => {
        if (release === null) release = () => resolve(base.save(input, id, now))
        else resolve(base.save(input, id, now))
      }),
  }
  setup({ positions })
  await screen.findByRole('option', { name: 'B' })
  const open = (id: number) => {
    fireEvent.change(screen.getByLabelText('打开已保存局面'), { target: { value: String(id) } })
    fireEvent.click(screen.getByRole('button', { name: '打开' }))
  }

  open(a.id)
  fireEvent.click(screen.getByRole('button', { name: '保存局面' }))
  open(b.id)
  release!()
  await waitFor(() => expect(screen.getByRole('button', { name: '保存局面' })).not.toHaveAttribute('aria-disabled'))

  expect(screen.getByLabelText('局面名称')).toHaveValue('B')
  expect(screen.getByLabelText('打开已保存局面')).toHaveValue(String(b.id))

  fireEvent.click(screen.getByTestId('intersection-4-4'))
  fireEvent.click(screen.getByRole('button', { name: '保存局面' }))
  await waitFor(() => expect(screen.getByRole('button', { name: '保存局面' })).not.toHaveAttribute('aria-disabled'))
  expect((await base.get(a.id))?.cells).toEqual(a.cells)
  expect((await base.get(b.id))?.cells).not.toEqual(b.cells)
})

/*
 * 2026-12-01 第六次审查：选择代次只在「打开」那条路径上被测试钉着。删除自己在飞时打开别的局面，
 * 删除回来无条件清掉选择——下拉框空了、标题却是 B，再保存就多出一条 B。另两条换选择的路径
 * （载入棋谱、导入文件）撤掉代次自增测试仍绿；保存在飞时改的标题被保存结果冲掉。
 */
describe('PositionEditor —— 读写在飞时换了当前局面', () => {
  async function twoSaved() {
    const base = memoryPositions()
    const clock = () => 1
    const a = (await base.save(inputFromPosition(applyEdit(createPosition(), { x: 7, y: 7 }, 'black'), 'A', null), null, clock)).record
    const b = (await base.save(inputFromPosition(applyEdit(createPosition(), { x: 3, y: 3 }, 'black'), 'B', null), null, clock)).record
    return { base, a, b }
  }
  const open = (id: number) => {
    fireEvent.change(screen.getByLabelText('打开已保存局面'), { target: { value: String(id) } })
    fireEvent.click(screen.getByRole('button', { name: '打开' }))
  }
  /** 第一次保存挂起，直到调用返回的 release；之后的保存照常。 */
  function holdFirstSave(base: ReturnType<typeof memoryPositions>) {
    let release: (() => void) | null = null
    const positions = {
      ...base,
      save: (input: Parameters<typeof base.save>[0], id: number | null, now: () => number) =>
        new Promise<Awaited<ReturnType<typeof base.save>>>((resolve) => {
          if (release === null) release = () => resolve(base.save(input, id, now))
          else resolve(base.save(input, id, now))
        }),
    }
    return { positions, release: () => release!() }
  }
  const saveSettled = () =>
    waitFor(() => expect(screen.getByRole('button', { name: '保存局面' })).not.toHaveAttribute('aria-disabled'))

  it('删除在飞时打开了另一条：回来后选择仍是新打开的那条，再保存改的是它、不多出一条', async () => {
    const { base, a, b } = await twoSaved()
    let release: (() => void) | null = null
    const positions = {
      ...base,
      delete: (id: number) =>
        new Promise<Awaited<ReturnType<typeof base.delete>>>((resolve) => {
          release = () => resolve(base.delete(id))
        }),
    }
    setup({ positions })
    await screen.findByRole('option', { name: 'B' })

    open(a.id)
    fireEvent.click(screen.getByRole('button', { name: '删除已保存局面' }))
    fireEvent.click(screen.getByRole('button', { name: '确认删除' }))
    open(b.id)
    release!()
    await waitFor(() => expect(screen.queryByRole('option', { name: 'A' })).not.toBeInTheDocument())

    expect(screen.getByLabelText('打开已保存局面')).toHaveValue(String(b.id))
    expect(screen.getByRole('button', { name: '删除已保存局面' })).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('intersection-4-4'))
    fireEvent.click(screen.getByRole('button', { name: '保存局面' }))
    await saveSettled()
    const list = (await base.list()).records
    expect(list).toHaveLength(1)
    expect(list[0]!.id).toBe(b.id)
    expect(list[0]!.cells).not.toEqual(b.cells)
  })

  it('保存在飞时载入了棋谱某一手：回来后不把选择改回原来那条', async () => {
    const { base, a } = await twoSaved()
    const records = memoryGameRecords()
    await records.put({
      moves: [{ x: 7, y: 7 }, { x: 7, y: 8 }, { x: 8, y: 8 }],
      firstPlayer: BLACK,
      mode: 'pvp',
      humanColor: BLACK,
      difficulty: 'easy',
      resignedBy: null,
    })
    const held = holdFirstSave(base)
    setup({ positions: held.positions, records })
    await screen.findByRole('option', { name: 'B' })
    await screen.findByRole('option', { name: /3 手$/ })

    open(a.id)
    fireEvent.click(screen.getByRole('button', { name: '保存局面' }))
    fireEvent.change(screen.getByLabelText('棋谱'), { target: { value: '1' } })
    fireEvent.change(screen.getByLabelText('载入手数'), { target: { value: '2' } })
    fireEvent.click(screen.getByRole('button', { name: '载入' }))
    held.release()
    await saveSettled()

    expect(screen.getByLabelText('打开已保存局面')).toHaveValue('')
    expect(screen.getByLabelText('局面名称')).toHaveValue('棋谱第 2 手')
  })

  it('保存在飞时导入了局面文件：回来后不把选择改回原来那条', async () => {
    const { base, a } = await twoSaved()
    const held = holdFirstSave(base)
    setup({ positions: held.positions })
    await screen.findByRole('option', { name: 'B' })

    open(a.id)
    fireEvent.click(screen.getByRole('button', { name: '保存局面' }))
    const text = JSON.stringify(toPositionFile(applyEdit(createPosition(), { x: 9, y: 9 }, 'black'), '导入的', null))
    fireEvent.change(screen.getByTestId('position-file'), {
      target: { files: [new File([text], 'p.json', { type: 'application/json' })] },
    })
    await screen.findByText('局面文件已导入')
    held.release()
    await saveSettled()

    expect(screen.getByLabelText('打开已保存局面')).toHaveValue('')
    expect(screen.getByLabelText('局面名称')).toHaveValue('导入的')
  })

  it('保存在飞时改了名称：回来后不把刚输入的名称冲掉', async () => {
    const { base, a } = await twoSaved()
    const held = holdFirstSave(base)
    setup({ positions: held.positions })
    await screen.findByRole('option', { name: 'B' })

    open(a.id)
    fireEvent.click(screen.getByRole('button', { name: '保存局面' }))
    fireEvent.change(screen.getByLabelText('局面名称'), { target: { value: 'A 的新名字' } })
    held.release()
    await saveSettled()

    expect(screen.getByLabelText('局面名称')).toHaveValue('A 的新名字')
  })

  it('删除在飞期间另存一条新局面：删除先返回，保存回来后照样选中新存的那条', async () => {
    const { base, a } = await twoSaved()
    let releaseDelete: (() => void) | null = null
    let releaseSave: (() => void) | null = null
    const positions = {
      ...base,
      delete: (id: number) =>
        new Promise<Awaited<ReturnType<typeof base.delete>>>((resolve) => {
          releaseDelete = () => resolve(base.delete(id))
        }),
      save: (input: Parameters<typeof base.save>[0], id: number | null, now: () => number) =>
        new Promise<Awaited<ReturnType<typeof base.save>>>((resolve) => {
          releaseSave = () => resolve(base.save(input, id, now))
        }),
    }
    const records = memoryGameRecords()
    await records.put({
      moves: [{ x: 7, y: 7 }, { x: 7, y: 8 }, { x: 8, y: 8 }],
      firstPlayer: BLACK,
      mode: 'pvp',
      humanColor: BLACK,
      difficulty: 'easy',
      resignedBy: null,
    })
    setup({ positions, records })
    await screen.findByRole('option', { name: 'B' })
    await screen.findByRole('option', { name: /3 手$/ })

    open(a.id)
    fireEvent.click(screen.getByRole('button', { name: '删除已保存局面' }))
    fireEvent.click(screen.getByRole('button', { name: '确认删除' }))
    // 删除还没回来：载入棋谱第 3 手（这时没有选中任何已存局面），另存为新记录
    fireEvent.change(screen.getByLabelText('棋谱'), { target: { value: '1' } })
    fireEvent.change(screen.getByLabelText('载入手数'), { target: { value: '3' } })
    fireEvent.click(screen.getByRole('button', { name: '载入' }))
    fireEvent.change(screen.getByLabelText('局面名称'), { target: { value: 'C' } })
    fireEvent.click(screen.getByRole('button', { name: '保存局面' }))

    // 删除 A 先回来：它不该让随后回来的保存以为「选择已经换过」而不选中新记录
    releaseDelete!()
    await waitFor(() => expect(screen.queryByRole('option', { name: 'A' })).not.toBeInTheDocument())
    releaseSave!()
    const created = await screen.findByRole('option', { name: 'C' })

    await waitFor(() => expect(screen.getByLabelText('打开已保存局面')).toHaveValue((created as HTMLOptionElement).value))
  })

  it('连点「确认删除」只发一次 delete 请求，不把已删说成失败', async () => {
    const { base, a } = await twoSaved()
    let releaseDelete: (() => void) | null = null
    const delSpy = vi.fn(
      (id: number) =>
        new Promise<Awaited<ReturnType<typeof base.delete>>>((resolve) => {
          releaseDelete = () => resolve(base.delete(id))
        }),
    )
    setup({ positions: { ...base, delete: delSpy } })
    await screen.findByRole('option', { name: 'A' })

    open(a.id)
    fireEvent.click(screen.getByRole('button', { name: '删除已保存局面' }))
    fireEvent.click(screen.getByRole('button', { name: '确认删除' }))
    fireEvent.click(screen.getByRole('button', { name: '确认删除' }))
    expect(delSpy).toHaveBeenCalledTimes(1)

    releaseDelete!()
    await screen.findByText(/只删了本次会话的「A」/)
    expect(screen.queryByTestId('position-error')).not.toBeInTheDocument()
  })

  it('慢文件导入未完成时切换到已保存局面：迟到的导入结果不覆盖当前局面', async () => {
    const { base, b } = await twoSaved()
    setup({ positions: base })
    await screen.findByRole('option', { name: 'B' })

    let resolveText!: (value: string) => void
    const slowFile = new File(['{}'], 'slow.json', { type: 'application/json' })
    Object.defineProperty(slowFile, 'text', {
      value: () =>
        new Promise<string>((resolve) => {
          resolveText = resolve
        }),
    })
    fireEvent.change(screen.getByTestId('position-file'), { target: { files: [slowFile] } })

    open(b.id)
    expect(screen.getByLabelText('局面名称')).toHaveValue('B')

    resolveText(JSON.stringify(toPositionFile(applyEdit(createPosition(), { x: 9, y: 9 }, 'black'), '迟到的导入', null)))
    await waitFor(() => new Promise((r) => setTimeout(r, 10)))

    expect(screen.getByLabelText('局面名称')).toHaveValue('B')
    expect(screen.getByLabelText('打开已保存局面')).toHaveValue(String(b.id))
  })

  it('分析运行中「分析当前局面」按钮用 aria-disabled 保住焦点；载入空白手数不清空盘面', () => {
    let resolveSearch!: (r: SearchResponse) => void
    const slowEngine: AiEngine = {
      search: () =>
        new Promise<SearchResponse>((resolve) => {
          resolveSearch = resolve
        }),
      handleResponse() {},
      handleError() {},
      cancel() {},
      dispose() {},
    }
    setup({ engine: slowEngine })
    fireEvent.click(screen.getByTestId('intersection-7-7'))
    fireEvent.click(screen.getByRole('button', { name: '工具：白棋' }))
    fireEvent.click(screen.getByTestId('intersection-8-8'))

    const analyzeBtn = screen.getByRole('button', { name: '分析当前局面' })
    analyzeBtn.focus()
    fireEvent.click(analyzeBtn)

    const runningBtn = screen.getByRole('button', { name: '分析中…' })
    expect(runningBtn).not.toBeDisabled()
    expect(runningBtn).toHaveAttribute('aria-disabled', 'true')
    expect(document.activeElement).toBe(runningBtn)

    resolveSearch({
      requestId: 1,
      gameVersion: 1,
      move: { x: 7, y: 8 },
      score: 10,
      depth: 2,
      nodes: 10,
      elapsedMs: 1,
      confidence: 'complete',
      reason: 'search',
      candidates: [],
      urgency: 'normal',
    })

    fireEvent.change(screen.getByLabelText('载入手数'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: '载入' }))
    expect(screen.getByTestId('stone-7-7')).toBeInTheDocument()
  })
})

/*
 * 第八次全量审查：同一盘面按内容键判重，保存「命中重复」时什么都没写，界面却报「已保存」、
 * 还把名称框改回旧名，当前记录悄悄指向旧那条——之后清空重摆再保存，旧盘面被覆盖，且没有「另存」。
 */
describe('PositionEditor —— 重复盘面与另存为', () => {
  const board = applyEdit(createPosition(), { x: 7, y: 7 }, 'black')
  async function savedJia() {
    const base = memoryPositions()
    const jia = (await base.save(inputFromPosition(board, '甲', null), null, () => 1)).record
    return { base, jia }
  }
  const nameInput = () => screen.getByLabelText('局面名称')
  const open = (id: number) => {
    fireEvent.change(screen.getByLabelText('打开已保存局面'), { target: { value: String(id) } })
    fireEvent.click(screen.getByRole('button', { name: '打开' }))
  }

  it('摆出已存的盘面、换个名字保存：不重复、不改名称，也不暗中选中已有记录', async () => {
    const { base } = await savedJia()
    // 库写得进去时（persisted）只说这一句
    const positions = {
      ...base,
      save: async (...args: Parameters<typeof base.save>) => ({ ...(await base.save(...args)), persisted: true }),
    }
    setup({ positions })
    await screen.findByRole('option', { name: '甲' })
    fireEvent.click(screen.getByTestId('intersection-7-7'))
    fireEvent.change(nameInput(), { target: { value: '乙' } })
    fireEvent.click(screen.getByRole('button', { name: '保存局面' }))

    expect(await screen.findByTestId('position-notice')).toHaveTextContent(/^同一盘面已存为「甲」，没有重复保存$/)
    expect(nameInput()).toHaveValue('乙')
    expect(screen.getByLabelText('打开已保存局面')).toHaveValue('')
    expect((await base.list()).records.map((record) => record.title)).toEqual(['甲'])
  })

  it('同名同盘面也不说「已保存」；只在内存兜底时照样提醒刷新后可能丢失', async () => {
    const { base } = await savedJia()
    setup({ positions: base })
    await screen.findByRole('option', { name: '甲' })
    fireEvent.click(screen.getByTestId('intersection-7-7'))
    fireEvent.change(nameInput(), { target: { value: '甲' } })
    fireEvent.click(screen.getByRole('button', { name: '保存局面' }))

    const notice = await screen.findByTestId('position-notice')
    expect(notice).toHaveTextContent('同一盘面已存为「甲」，没有重复保存')
    expect(notice).toHaveTextContent('只在内存兜底里，刷新后可能丢失')
  })

  it('打开已存局面→清空重摆→另存为新局面：原局面不动，多出一条并成为当前记录', async () => {
    const { base, jia } = await savedJia()
    setup({ positions: base })
    await screen.findByRole('option', { name: '甲' })
    // 还没有当前记录时不给「另存为」
    expect(screen.queryByRole('button', { name: '另存为新局面' })).not.toBeInTheDocument()

    open(jia.id)
    fireEvent.click(screen.getByRole('button', { name: '清空' }))
    fireEvent.click(screen.getByTestId('intersection-3-3'))
    fireEvent.change(nameInput(), { target: { value: '乙' } })
    fireEvent.click(screen.getByRole('button', { name: '另存为新局面' }))

    const created = await screen.findByRole('option', { name: '乙' })
    await waitFor(() =>
      expect(screen.getByLabelText('打开已保存局面')).toHaveValue((created as HTMLOptionElement).value),
    )
    expect((await base.get(jia.id))?.cells).toEqual(jia.cells)
    expect((await base.get(jia.id))?.title).toBe('甲')
    expect((await base.list()).records).toHaveLength(2)
  })

  it('保存在飞时「另存为」同样 aria-disabled，点它不发第二次保存', async () => {
    const { base, jia } = await savedJia()
    const save = vi.fn(() => new Promise<Awaited<ReturnType<typeof base.save>>>(() => {}))
    setup({ positions: { ...base, save } })
    await screen.findByRole('option', { name: '甲' })

    open(jia.id)
    fireEvent.click(screen.getByRole('button', { name: '另存为新局面' }))
    const saveAs = screen.getByRole('button', { name: '另存为新局面' })
    expect(saveAs).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(saveAs)
    expect(save).toHaveBeenCalledTimes(1)
  })
})

describe('PositionEditor —— 读屏', () => {
  const analyze = () => {
    fireEvent.click(screen.getByTestId('intersection-7-7'))
    fireEvent.click(screen.getByRole('button', { name: '工具：白棋' }))
    fireEvent.click(screen.getByTestId('intersection-8-8'))
    fireEvent.click(screen.getByRole('button', { name: '分析当前局面' }))
  }

  it('分析播报区常驻且开始时为空，跑完念首选点与结论', async () => {
    setup()
    const announcement = screen.getByTestId('position-analysis-announcement')
    expect(announcement).toHaveAttribute('role', 'status')
    expect(announcement).toHaveClass('sr-only')
    expect(announcement).toBeEmptyDOMElement()

    analyze()
    await screen.findByTestId('position-analysis')

    // 同一个节点换内容，不是跑完才挂载
    expect(screen.getByTestId('position-analysis-announcement')).toBe(announcement)
    expect(announcement).toHaveTextContent('分析完成：首选点 H8，结论 搜满档位深度。')
    // 播报只有一处：别的 live region 不念同一条
    for (const region of [...screen.getAllByRole('status'), ...screen.queryAllByRole('alert')]) {
      if (region !== announcement) expect(region).not.toHaveTextContent('H8')
    }
  })

  it('局面问题清单：alert 挂在外层，列表语义还在', () => {
    setup()
    for (const x of [0, 1, 2, 3, 4]) {
      fireEvent.click(screen.getByTestId(`intersection-${x}-0`))
    }
    const alert = screen.getByRole('alert')
    expect(alert).toHaveAttribute('data-testid', 'position-issues')
    const list = within(alert).getByRole('list')
    expect(within(list).getAllByRole('listitem').length).toBeGreaterThan(0)
  })
})
