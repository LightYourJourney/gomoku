import { Profiler } from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { UseBoundStore, StoreApi } from 'zustand'
import { BLACK, BOARD_SIZE, type Point } from '../../core/types'
import { createReplayStore, REPLAY_STEP_MS, type ReplayStore } from '../../store/replayStore'
import { createAnalysisStore } from '../../store/analysisStore'
import { memoryGameRecords, type GameRecord, type GameRecordsStorage } from '../../persist/gameRecords'
import { ENGINE_VERSION } from '../../ai/version'
import { toBackupFile } from '../../persist/transfer/format'
import { loadSessionResult, saveSession } from '../../persist/storage'
import type { AiEngine } from '../../ai/engine'
import type { SearchRequest } from '../../ai/types'
import { GameLibrary } from './GameLibrary'
import { ReplayBoard } from './ReplayBoard'
import { ReviewScreen } from './ReviewScreen'
import { useNavigationStore } from '../../store/navigationStore'
import { useSettingsStore } from '../../store/settingsStore'
import { bootstrapStore, useGameStore } from '../../store/useGameStore'
import { memoryPositions } from '../../persist/positions'

type ReplayRecord = Omit<GameRecord, 'seq' | 'schemaVersion'>

const NINE_MOVES: readonly Point[] = [
  { x: 3, y: 7 }, { x: 3, y: 9 }, { x: 4, y: 7 }, { x: 4, y: 9 },
  { x: 5, y: 7 }, { x: 5, y: 9 }, { x: 6, y: 7 }, { x: 6, y: 9 },
  { x: 7, y: 7 },
]

function nineMoveRecord(): ReplayRecord {
  return {
    moves: [...NINE_MOVES],
    firstPlayer: BLACK,
    mode: 'pve',
    humanColor: BLACK,
    difficulty: 'easy',
    resignedBy: null,
    winner: BLACK,
    createdAt: null,
  }
}

function threeMoveRecord(): ReplayRecord {
  return {
    moves: NINE_MOVES.slice(0, 3),
    firstPlayer: BLACK,
    mode: 'pvp',
    humanColor: BLACK,
    difficulty: 'easy',
    resignedBy: null,
    winner: null,
    createdAt: null,
  } as ReplayRecord
}

// ── GameLibrary ──────────────────────────────────────────────

describe('GameLibrary', () => {
  it('空库显示引导文案', async () => {
    render(<GameLibrary storage={memoryGameRecords()} onOpen={vi.fn()} onStartBattle={vi.fn()} />)

    expect(await screen.findByText('还没有保存的对局')).toBeInTheDocument()
  })

  it('列出棋谱按 seq 降序，点击回调用完整记录', async () => {
    const storage = memoryGameRecords()
    await storage.put(nineMoveRecord())
    const second = (await storage.put(threeMoveRecord())).record
    const onOpen = vi.fn()
    render(<GameLibrary storage={storage} onOpen={onOpen} onStartBattle={vi.fn()} />)

    const items = await screen.findAllByTestId(/^record-/)
    expect(items).toHaveLength(2)
    // 最近的（seq 大的）在前
    expect(items[0]).toHaveAttribute('data-testid', `record-${second.seq}`)

    fireEvent.click(items[0])
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ seq: second.seq }))
  })

  it('每条显示模式与手数', async () => {
    const storage = memoryGameRecords()
    await storage.put(nineMoveRecord())
    render(<GameLibrary storage={storage} onOpen={vi.fn()} onStartBattle={vi.fn()} />)

    const item = (await screen.findAllByTestId(/^record-/))[0]!
    expect(within(item).getByText(/人机|双人/)).toBeInTheDocument()
    expect(within(item).getByText(/9 手/)).toBeInTheDocument()
  })

  /**
   * F-UI-22：人机局要标出**难度档**——棋谱里最能解释「这局为什么长这样」的就是它，
   * 而它本来就在 `record.difficulty` 里躺着。
   */
  it('人机局标出难度档', async () => {
    const storage = memoryGameRecords()
    await storage.put(nineMoveRecord()) // difficulty: 'easy'
    render(<GameLibrary storage={storage} onOpen={vi.fn()} onStartBattle={vi.fn()} />)

    const item = (await screen.findAllByTestId(/^record-/))[0]!
    expect(within(item).getByText(/人机 · 初级 · 9 手/)).toBeInTheDocument()
  })

  /**
   * 双人局**不标**难度：那里根本没有 AI，硬写一个「入门」是在编。
   */
  it('双人局不标难度——那时没有 AI 难度可标', async () => {
    const storage = memoryGameRecords()
    await storage.put({ ...nineMoveRecord(), seq: 2, mode: 'pvp' } as GameRecord)
    render(<GameLibrary storage={storage} onOpen={vi.fn()} onStartBattle={vi.fn()} />)

    const item = (await screen.findAllByTestId(/^record-/))[0]!
    expect(within(item).getByText(/双人 · 9 手/)).toBeInTheDocument()
    expect(within(item).queryByText(/初级|入门|中级|高级|专家/)).not.toBeInTheDocument()
  })
})


// ── ReplayBoard ──────────────────────────────────────────────

let replay: UseBoundStore<StoreApi<ReplayStore>>
const fullRecord = { seq: 1, schemaVersion: 1, ...nineMoveRecord() } as GameRecord

beforeEach(() => {
  replay = createReplayStore()
  // 子页面跟着地址走（`/review/<棋谱号>`），而导航 store 是单例：每条用例从棋谱库开始。
  useNavigationStore.getState().navigate({ page: 'review', sub: null }, { replace: true })
})

describe('GameLibrary —— 时间、分批、删除（阶段 D）', () => {
  it('每局显示下完的时间；没有时间的写「时间未知」，不编造', async () => {
    const storage = memoryGameRecords()
    await storage.put({ ...nineMoveRecord(), createdAt: new Date(2026, 10, 18, 15, 30).getTime() })
    await storage.put({ ...threeMoveRecord(), createdAt: null })
    render(<GameLibrary storage={storage} onOpen={vi.fn()} onStartBattle={vi.fn()} />)

    const items = await screen.findAllByTestId(/^record-/)
    // 本地时区显示：断言用形状，不写死时区换算后的字面量
    expect(items[1]).toHaveTextContent(/2026-11-18 \d{2}:\d{2}/)
    expect(items[0]).toHaveTextContent('时间未知')
  })

  it('一次只显示 50 局，「再显示」按批追加；5,000 局时首屏也只有 50 条', async () => {
    const storage = memoryGameRecords()
    for (let i = 0; i < 5_000; i++) await storage.put(nineMoveRecord())
    render(<GameLibrary storage={storage} onOpen={vi.fn()} onStartBattle={vi.fn()} />)

    expect(await screen.findAllByTestId(/^record-/)).toHaveLength(50)
    fireEvent.click(screen.getByRole('button', { name: /再显示 50 局/ }))
    expect(screen.getAllByTestId(/^record-/)).toHaveLength(100)
  })

  it('不足一批时没有「再显示」', async () => {
    const storage = memoryGameRecords()
    await storage.put(nineMoveRecord())
    render(<GameLibrary storage={storage} onOpen={vi.fn()} onStartBattle={vi.fn()} />)

    await screen.findAllByTestId(/^record-/)
    expect(screen.queryByRole('button', { name: /再显示/ })).not.toBeInTheDocument()
  })

  /*
   * 最后一批显示完，「再显示」这颗按钮自己就没了：它握着焦点被卸载，焦点掉到 `<body>`，
   * 键盘用户得从页首重新 Tab 过五十多行才回到刚才的位置（2026-12-20 界面分路审查）。
   * 落点是新露出来的第一局——接着往下看的就是它。
   */
  it('最后一批显示完，「再显示」随之消失：焦点落到新露出来的第一局，不掉到 body', async () => {
    const storage = memoryGameRecords()
    for (let i = 0; i < 60; i++) await storage.put(nineMoveRecord())
    render(<GameLibrary storage={storage} onOpen={vi.fn()} onStartBattle={vi.fn()} />)
    await screen.findAllByTestId(/^record-/)

    const more = screen.getByRole('button', { name: /再显示 10 局/ })
    more.focus()
    fireEvent.click(more)

    const rows = screen.getAllByTestId(/^record-/)
    expect(rows).toHaveLength(60)
    expect(screen.queryByRole('button', { name: /再显示/ })).not.toBeInTheDocument()
    expect(rows[50]).toHaveFocus()
  })

  /* 后面还有下一批时按钮留在原地，焦点也留在它上面：想一路点到底的人不用每次再 Tab 过五十行。 */
  it('后面还有下一批时，焦点留在「再显示」上', async () => {
    const storage = memoryGameRecords()
    for (let i = 0; i < 120; i++) await storage.put(nineMoveRecord())
    render(<GameLibrary storage={storage} onOpen={vi.fn()} onStartBattle={vi.fn()} />)
    await screen.findAllByTestId(/^record-/)

    const more = screen.getByRole('button', { name: /再显示 50 局/ })
    more.focus()
    fireEvent.click(more)

    expect(screen.getAllByTestId(/^record-/)).toHaveLength(100)
    expect(screen.getByRole('button', { name: /再显示 20 局/ })).toHaveFocus()
  })

  /*
   * 长按回车。删掉一局、最后一批显示完之后，焦点都交给一行棋谱——那一行是裸 `<button>`，
   * 原生按钮在每个带 `repeat` 的 keydown 上都再点一次：回车按得久一点，接过焦点的那一局就被打开了
   * （`Button` 默认拦了，见 `preventRepeatedEnter`；这一行没走 `Button`。2026-12-20 界面分路审查）。
   */
  it('长按回车确认删除：只删这一局，接过焦点的下一局不会被顺手打开', async () => {
    const user = userEvent.setup()
    const storage = memoryGameRecords()
    const keep = (await storage.put(threeMoveRecord())).record
    const gone = (await storage.put(nineMoveRecord())).record
    const onOpen = vi.fn()
    render(<GameLibrary storage={storage} onOpen={onOpen} onStartBattle={vi.fn()} />)
    await screen.findAllByTestId(/^record-/)

    fireEvent.click(screen.getByRole('button', { name: /^删除棋谱：黑方胜，时间未知（第 \d+ 条）$/ }))
    expect(screen.getByRole('button', { name: /^确认删除棋谱：黑方胜/ })).toHaveFocus()
    await user.keyboard('{Enter>4/}')

    await waitFor(() => expect(screen.queryByTestId(`record-${gone.seq}`)).not.toBeInTheDocument())
    expect(screen.getByTestId(`record-${keep.seq}`)).toHaveFocus()
    expect(onOpen).not.toHaveBeenCalled()

    // 松手再按，照常打开
    await user.keyboard('{Enter}')
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ seq: keep.seq }))
  })

  it('长按回车显示最后一批：接过焦点的那一局不会被顺手打开', async () => {
    const user = userEvent.setup()
    const storage = memoryGameRecords()
    for (let i = 0; i < 60; i++) await storage.put(nineMoveRecord())
    const onOpen = vi.fn()
    render(<GameLibrary storage={storage} onOpen={onOpen} onStartBattle={vi.fn()} />)
    await screen.findAllByTestId(/^record-/)

    screen.getByRole('button', { name: /再显示 10 局/ }).focus()
    await user.keyboard('{Enter>4/}')

    expect(screen.getAllByTestId(/^record-/)[50]).toHaveFocus()
    expect(onOpen).not.toHaveBeenCalled()
  })

  it('删除要二次确认：取消不删；确认后这一局从列表消失，库里也没了', async () => {
    const storage = memoryGameRecords()
    const keep = (await storage.put(threeMoveRecord())).record
    const gone = (await storage.put(nineMoveRecord())).record
    const del = vi.spyOn(storage, 'delete').mockResolvedValue({ persisted: true })
    render(<GameLibrary storage={storage} onOpen={vi.fn()} onStartBattle={vi.fn()} />)
    await screen.findAllByTestId(/^record-/)

    fireEvent.click(screen.getByRole('button', { name: /^删除棋谱：黑方胜，时间未知（第 \d+ 条）$/ }))
    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    expect(del).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: /^删除棋谱：黑方胜，时间未知（第 \d+ 条）$/ }))
    fireEvent.click(screen.getByRole('button', { name: /^确认删除棋谱：黑方胜，时间未知（第 \d+ 条）$/ }))

    await waitFor(() => expect(screen.queryByTestId(`record-${gone.seq}`)).not.toBeInTheDocument())
    expect(del).toHaveBeenCalledWith(gone.seq)
    expect(screen.getByTestId(`record-${keep.seq}`)).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('已删除')
  })

  /**
   * 降级时内存里那条**已经删了**——列表不能还留着它：再点那一行打开的是一局
   * 库里已经没有的棋。用真实的降级内存存储，不 mock `delete`：
   * mock 掉的话「内存里删没删」这件事本身就测不到了。
   */
  it('库不可用、只删了内存里的：如实说「可能仍在」，这一行也从列表消失', async () => {
    const storage = memoryGameRecords(true)
    const keep = (await storage.put(threeMoveRecord())).record
    const record = (await storage.put(nineMoveRecord())).record
    render(<GameLibrary storage={storage} onOpen={vi.fn()} onStartBattle={vi.fn()} />)
    await screen.findAllByTestId(/^record-/)

    fireEvent.click(screen.getByRole('button', { name: /^删除棋谱：黑方胜，时间未知（第 \d+ 条）$/ }))
    fireEvent.click(screen.getByRole('button', { name: /^确认删除棋谱：黑方胜，时间未知（第 \d+ 条）$/ }))

    expect(await screen.findByRole('alert')).toHaveTextContent('可能仍在')
    expect(screen.queryByTestId(`record-${record.seq}`)).not.toBeInTheDocument()
    expect(screen.getByTestId(`record-${keep.seq}`)).toBeInTheDocument()
    expect(await storage.get(record.seq)).toBeNull()
  })

  it('删除失败：报出原因，列表不动', async () => {
    const storage = memoryGameRecords()
    const record = (await storage.put(nineMoveRecord())).record
    vi.spyOn(storage, 'delete').mockRejectedValue(new Error('棋谱库删除被中止'))
    render(<GameLibrary storage={storage} onOpen={vi.fn()} onStartBattle={vi.fn()} />)
    await screen.findAllByTestId(/^record-/)

    fireEvent.click(screen.getByRole('button', { name: /^删除棋谱：黑方胜，时间未知（第 \d+ 条）$/ }))
    fireEvent.click(screen.getByRole('button', { name: /^确认删除棋谱：黑方胜，时间未知（第 \d+ 条）$/ }))

    expect(await screen.findByRole('alert')).toHaveTextContent('棋谱库删除被中止')
    expect(screen.getByTestId(`record-${record.seq}`)).toBeInTheDocument()
    // 那一行还在，焦点回到它的「删除」，可以直接再试一次。焦点在渲染之后的 effect 里搬，
    // 与报错出现不在同一刻：整套并发跑时偶发先断言后搬焦点（2026-12-01 实测红过一次），等它落定。
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /^删除棋谱：黑方胜，时间未知（第 \d+ 条）$/ })).toHaveFocus(),
    )
  })

  /**
   * 按钮的可访问名只用界面上看得到的东西（结果 + 时间）。
   * 原先是内部的 `seq`（「删除棋谱 17」），读屏用户听到一个屏幕上找不到的编号。
   */
  it('删除按钮的可访问名是结果与时间，不是内部编号', async () => {
    const storage = memoryGameRecords()
    await storage.put({ ...nineMoveRecord(), createdAt: new Date(2026, 10, 18, 15, 30).getTime() })
    render(<GameLibrary storage={storage} onOpen={vi.fn()} onStartBattle={vi.fn()} />)
    await screen.findAllByTestId(/^record-/)

    fireEvent.click(screen.getByRole('button', { name: /^删除棋谱：黑方胜，\d{4}-\d{2}-\d{2} \d{2}:\d{2}（第 \d+ 条）$/ }))
    expect(
      screen.getByRole('button', { name: /^确认删除棋谱：黑方胜，\d{4}-\d{2}-\d{2} \d{2}:\d{2}（第 \d+ 条）$/ }),
    ).toBeInTheDocument()
  })

  /*
   * 「删除」→「确认删除 / 取消」是整颗按钮换掉：不显式移焦，焦点跟着被卸载的
   * 节点掉到 `<body>`，键盘用户得从页首重新 Tab 过来。
   */
  it('点「删除」后焦点落在「确认删除」；取消后回到这一行的「删除」', async () => {
    const storage = memoryGameRecords()
    await storage.put(nineMoveRecord())
    render(<GameLibrary storage={storage} onOpen={vi.fn()} onStartBattle={vi.fn()} />)
    await screen.findAllByTestId(/^record-/)

    fireEvent.click(screen.getByRole('button', { name: /^删除棋谱：黑方胜，时间未知（第 \d+ 条）$/ }))
    expect(screen.getByRole('button', { name: /^确认删除棋谱：黑方胜，时间未知（第 \d+ 条）$/ })).toHaveFocus()

    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    expect(screen.getByRole('button', { name: /^删除棋谱：黑方胜，时间未知（第 \d+ 条）$/ })).toHaveFocus()
  })

  /*
   * 焦点直接送到「确认删除」，读屏只念按钮名——那句「删除后不能撤销」念不到。
   * 用 `aria-describedby` 把警告挂到按钮上。
   */
  it('「确认删除」的可访问描述里有「不能撤销」', async () => {
    const storage = memoryGameRecords()
    await storage.put(nineMoveRecord())
    render(<GameLibrary storage={storage} onOpen={vi.fn()} onStartBattle={vi.fn()} />)
    await screen.findAllByTestId(/^record-/)

    fireEvent.click(screen.getByRole('button', { name: /^删除棋谱：/ }))

    expect(screen.getByRole('button', { name: /^确认删除棋谱：/ })).toHaveAccessibleDescription(/不能撤销/)
  })

  /*
   * 警告原先渲染在整张列表上方：删第 20 条时它在视口外约 1000px，焦点与
   * `aria-describedby` 是对的（读屏听得到），明眼用户却看不到「不能撤销」。
   * 现在它长在正在确认的那一行里。
   */
  it('「不能撤销」的警告在正在确认的那一行里，不在列表上方', async () => {
    const storage = memoryGameRecords()
    for (let i = 0; i < 5; i++) await storage.put(nineMoveRecord())
    render(<GameLibrary storage={storage} onOpen={vi.fn()} onStartBattle={vi.fn()} />)
    await screen.findAllByTestId(/^record-/)

    fireEvent.click(screen.getByRole('button', { name: /^删除棋谱：.*（第 4 条）$/ }))

    const confirmButton = screen.getByRole('button', { name: /^确认删除棋谱：.*（第 4 条）$/ })
    const row = confirmButton.closest('li')
    expect(row).not.toBeNull()
    const warning = screen.getByText(/删除后不能撤销/)
    expect(row).toContainElement(warning)
    // 与按钮的描述是同一个节点：视觉位置与读屏描述对得上
    expect(confirmButton.getAttribute('aria-describedby')).toBe(warning.id)
    // 只有这一行有，别的行没有
    expect(screen.getAllByText(/删除后不能撤销/)).toHaveLength(1)
  })

  /* `role="status"` 随内容一起挂载时部分读屏不播报：删除结果要填进一个早就在的播报区 */
  it('删除成功的提示写进常驻的播报区：删除之前它就在（空的）', async () => {
    const storage = memoryGameRecords()
    await storage.put(nineMoveRecord())
    vi.spyOn(storage, 'delete').mockResolvedValue({ persisted: true })
    render(<GameLibrary storage={storage} onOpen={vi.fn()} onStartBattle={vi.fn()} />)
    await screen.findAllByTestId(/^record-/)

    const region = screen.getByRole('status')
    expect(region).toBeEmptyDOMElement()

    fireEvent.click(screen.getByRole('button', { name: /^删除棋谱：/ }))
    fireEvent.click(screen.getByRole('button', { name: /^确认删除棋谱：/ }))

    await waitFor(() => expect(region).toHaveTextContent('已删除'))
    expect(screen.getByRole('status')).toBe(region)
  })

  it('确认删除后焦点落到下一行；删的是最后一行就落到上一行', async () => {
    const storage = memoryGameRecords()
    const oldest = (await storage.put(threeMoveRecord())).record
    const middle = (await storage.put({ ...threeMoveRecord(), resignedBy: BLACK })).record
    const newest = (await storage.put(nineMoveRecord())).record
    render(<GameLibrary storage={storage} onOpen={vi.fn()} onStartBattle={vi.fn()} />)
    await screen.findAllByTestId(/^record-/)

    // 列表按 seq 降序：newest → middle → oldest。删中间那行，焦点到它下面的 oldest。
    fireEvent.click(screen.getByRole('button', { name: /^删除棋谱：白方胜（对手认输），时间未知（第 \d+ 条）$/ }))
    fireEvent.click(screen.getByRole('button', { name: /^确认删除棋谱：白方胜（对手认输），时间未知（第 \d+ 条）$/ }))
    await waitFor(() => expect(screen.queryByTestId(`record-${middle.seq}`)).not.toBeInTheDocument())
    // 焦点在异步删除之后的 effect 里搬，高负载下晚于行消失那一刻（2026-12-01 整套跑时红过），等它落定。
    await waitFor(() => expect(screen.getByTestId(`record-${oldest.seq}`)).toHaveFocus())

    // 删最后一行（oldest），下面没有了，焦点到上一行 newest。
    fireEvent.click(screen.getByRole('button', { name: /^删除棋谱：和棋，时间未知（第 \d+ 条）$/ }))
    fireEvent.click(screen.getByRole('button', { name: /^确认删除棋谱：和棋，时间未知（第 \d+ 条）$/ }))
    await waitFor(() => expect(screen.queryByTestId(`record-${oldest.seq}`)).not.toBeInTheDocument())
    await waitFor(() => expect(screen.getByTestId(`record-${newest.seq}`)).toHaveFocus())
  })

  it('删光之后焦点落到空状态的「开始一局对战」', async () => {
    const storage = memoryGameRecords()
    await storage.put(nineMoveRecord())
    const focusAtEmptyCommit = vi.fn()
    render(
      <Profiler id="game-library" onRender={() => {
        const start = screen.queryByRole('button', { name: '开始一局对战' })
        if (start !== null) focusAtEmptyCommit(document.activeElement === start)
      }}>
        <GameLibrary storage={storage} onOpen={vi.fn()} onStartBattle={vi.fn()} />
      </Profiler>,
    )
    await screen.findAllByTestId(/^record-/)

    fireEvent.click(screen.getByRole('button', { name: /^删除棋谱：黑方胜，时间未知（第 \d+ 条）$/ }))
    fireEvent.click(screen.getByRole('button', { name: /^确认删除棋谱：黑方胜，时间未知（第 \d+ 条）$/ }))
    const start = await screen.findByRole('button', { name: '开始一局对战' })
    expect(focusAtEmptyCommit).toHaveBeenNthCalledWith(1, true)
    expect(start).toHaveFocus()
  })
})

describe('ReplayBoard', () => {
  it('渲染派生局面与手数计数', () => {
    act(() => replay.getState().open(fullRecord))
    render(<ReplayBoard store={replay} onExit={vi.fn()} />)

    expect(screen.getByTestId('move-counter')).toHaveTextContent('0 / 9')
  })

  it('落子编号：stepNext 后第 1 手的位置出现编号标记', () => {
    act(() => replay.getState().open(fullRecord))
    render(<ReplayBoard store={replay} onExit={vi.fn()} />)

    act(() => replay.getState().stepNext())

    const first = fullRecord.moves[0]!
    expect(screen.getByTestId(`board-mark-${first.x}-${first.y}`)).toBeInTheDocument()
  })

  it('不可交互：悬停不出现落子预览（回放棋盘是只读的）', () => {
    act(() => replay.getState().open(fullRecord))
    render(<ReplayBoard store={replay} onExit={vi.fn()} />)

    // 空交叉点悬停：可交互棋盘会画落子预览，回放棋盘不该有。
    // 这是 interactive 的**可见**差异——只断言「点击后游标不动」是无效的，
    // onPlay 是空实现时它两边都成立（变异测试证实过）。
    const empty = fullRecord.moves.find(
      (move) => !fullRecord.moves.some((other) => other.x === move.x && other.y === move.y - 1),
    )!
    fireEvent.mouseEnter(screen.getByTestId(`intersection-${empty.x}-${empty.y - 1}`))
    expect(screen.queryByTestId('hover-stone')).not.toBeInTheDocument()
  })

  it('cursor=0 时「上一步」禁用；到尾时「下一步」禁用', () => {
    act(() => replay.getState().open(fullRecord))
    render(<ReplayBoard store={replay} onExit={vi.fn()} />)

    expect(screen.getByRole('button', { name: '上一步' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '下一步' })).toBeEnabled()

    act(() => replay.getState().goTo(9))
    expect(screen.getByRole('button', { name: '下一步' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '上一步' })).toBeEnabled()
  })

  /*
   * 走到头的那颗按钮当场被禁用，焦点掉到 `<body>`（生产构建 Chrome 实测）。
   * 落点是**反方向**那颗：走到终局还能往回走，走回开局还能往前走。
   * jsdom 不做焦点修正（被禁用的按钮仍是 activeElement），所以连「停在被禁用的控件上」一起判掉。
   */
  function pressFocused(name: string): void {
    const target = screen.getByRole('button', { name })
    target.focus()
    fireEvent.click(target)
  }

  function expectFocusOn(name: string): void {
    expect(document.activeElement).not.toBe(document.body)
    expect(document.activeElement).toBe(screen.getByRole('button', { name }))
    expect(document.activeElement).toBeEnabled()
  }

  it('一步步走到终局：焦点从被禁用的「下一步」移到「上一步」', () => {
    act(() => replay.getState().open(fullRecord))
    render(<ReplayBoard store={replay} onExit={vi.fn()} />)

    for (let i = 0; i < 8; i++) pressFocused('下一步')
    // 还没到头：焦点不动
    expectFocusOn('下一步')
    pressFocused('下一步')
    expect(screen.getByTestId('move-counter')).toHaveTextContent('9 / 9')
    expectFocusOn('上一步')
  })

  it('退回开局：焦点从被禁用的「上一步」移到「下一步」', () => {
    act(() => replay.getState().open(fullRecord))
    act(() => replay.getState().goTo(1))
    render(<ReplayBoard store={replay} onExit={vi.fn()} />)

    pressFocused('上一步')
    expectFocusOn('下一步')
  })

  it('「终局」「开局」互为落点', () => {
    act(() => replay.getState().open(fullRecord))
    render(<ReplayBoard store={replay} onExit={vi.fn()} />)

    pressFocused('终局')
    expectFocusOn('开局')
    pressFocused('开局')
    expectFocusOn('终局')
  })

  /*
   * 两个图标原先都是朝右的实心三角，只差一点点大小，分不清哪颗是播放。
   * 现在只有播放 / 暂停是实心的，一步一步走的四颗都是单线的尖角。
   */
  it('播放是实心的，开局 / 上一步 / 下一步 / 终局都是单线', () => {
    act(() => replay.getState().open(fullRecord))
    render(<ReplayBoard store={replay} onExit={vi.fn()} />)
    const fill = (name: string) => screen.getByRole('button', { name }).querySelector('path')!.getAttribute('fill')

    for (const name of ['开局', '上一步', '下一步', '终局']) expect(fill(name), name).toBe('none')
    expect(fill('自动播放')).toBe('currentColor')
    fireEvent.click(screen.getByRole('button', { name: '自动播放' }))
    expect(fill('暂停')).toBe('currentColor')
  })

  it('自动播放到头：焦点从被禁用的播放按钮移到「上一步」', () => {
    vi.useFakeTimers()
    try {
      act(() => replay.getState().open(fullRecord))
      render(<ReplayBoard store={replay} onExit={vi.fn()} />)

      pressFocused('自动播放')
      act(() => vi.advanceTimersByTime(REPLAY_STEP_MS * 3))
      // 播到一半：焦点还在（此时它叫「暂停」）
      expectFocusOn('暂停')
      act(() => vi.advanceTimersByTime(REPLAY_STEP_MS * 20))
      expect(screen.getByTestId('move-counter')).toHaveTextContent('9 / 9')
      expectFocusOn('上一步')
    } finally {
      vi.useRealTimers()
    }
  })

  it('自动播放中点「分享棋谱」或「从这里继续对弈」时自动暂停', () => {
    vi.useFakeTimers()
    try {
      const onContinue = vi.fn()
      const onShare = vi.fn(() => ({ ok: true as const, link: 'https://example.test/#share=abc' }))
      act(() => replay.getState().open(fullRecord))
      render(<ReplayBoard store={replay} onExit={vi.fn()} onContinue={onContinue} onShare={onShare} />)

      fireEvent.click(screen.getByRole('button', { name: '自动播放' }))
      expect(replay.getState().playing).toBe(true)

      fireEvent.click(screen.getByRole('button', { name: '分享棋谱' }))
      expect(replay.getState().playing).toBe(false)

      fireEvent.click(screen.getByRole('button', { name: '自动播放' }))
      expect(replay.getState().playing).toBe(true)

      fireEvent.click(screen.getByRole('button', { name: '从这里继续对弈' }))
      expect(replay.getState().playing).toBe(false)
      expect(onContinue).toHaveBeenCalledOnce()
    } finally {
      vi.useRealTimers()
    }
  })

  it('卸载后自动播放定时器不再推进（Review Focus 第 4 条）', () => {
    vi.useFakeTimers()
    try {
      act(() => replay.getState().open(fullRecord))
      const { unmount } = render(<ReplayBoard store={replay} onExit={vi.fn()} />)

      // 组件内的「自动播放」按钮触发 play
      fireEvent.click(screen.getByRole('button', { name: '自动播放' }))
      expect(replay.getState().playing).toBe(true)

      unmount()
      // 卸载后推进大量时间：游标必须停在原地
      vi.advanceTimersByTime(REPLAY_STEP_MS * 10)
      expect(replay.getState().cursor).toBe(0)
      expect(replay.getState().playing).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })
})

afterEach(() => {
  vi.restoreAllMocks()
})

// ── ReviewScreen 组装 ────────────────────────────────────────

describe('ReviewScreen 的地标', () => {
  it('列表与回放两条路径都有 main', async () => {
    const storage = memoryGameRecords()
    await storage.put(nineMoveRecord())
    render(<ReviewScreen storage={storage} engine={idleEngine()} />)

    // 列表
    expect(await screen.findByRole('main')).toBeInTheDocument()

    // 点开一局后仍是 main（回放换的是内容，不是地标）
    fireEvent.click((await screen.findAllByTestId(/^record-/))[0]!)
    await screen.findByTestId('move-counter')
    expect(screen.getByRole('main')).toBeInTheDocument()
  })
})

describe('ReviewScreen 三段流转', () => {
  it('从列表点开一局 → 回放器出现', async () => {
    const storage = memoryGameRecords()
    await storage.put(nineMoveRecord())
    render(<ReviewScreen storage={storage} engine={idleEngine()} />)

    const item = (await screen.findAllByTestId(/^record-/))[0]!
    fireEvent.click(item)

    expect(await screen.findByTestId('move-counter')).toHaveTextContent('0 / 9')
    expect(screen.getByRole('button', { name: /回到棋谱列表/ })).toBeInTheDocument()
  })

  it('从当前回放手创建分支并把配置交给 store 回调', async () => {
    const storage = memoryGameRecords()
    await storage.put(threeMoveRecord())
    const onStartBranch = vi.fn(() => ({ ok: true } as const))
    const analysis = createAnalysisStore()
    const stopAnalysis = vi.spyOn(analysis.getState(), 'stop')
    render(
      <ReviewScreen
        storage={storage}
        engine={idleEngine()}
        stores={{ replay: createReplayStore(), analysis }}
        onStartBranch={onStartBranch}
      />,
    )
    fireEvent.click((await screen.findAllByTestId(/^record-/))[0]!)

    fireEvent.change(screen.getByLabelText('回放手数'), { target: { value: '2' } })
    fireEvent.click(screen.getByRole('button', { name: '从这里继续对弈' }))
    expect(await screen.findByTestId('branch-dialog')).toHaveTextContent('2 / 3 手')

    fireEvent.change(screen.getByLabelText('分支对弈模式'), { target: { value: 'pvp' } })
    const start = screen.getByRole('button', { name: '开始探索' })
    fireEvent.click(start)
    fireEvent.click(start)

    expect(onStartBranch).toHaveBeenCalledTimes(1)
    expect(onStartBranch).toHaveBeenCalledWith(
      expect.objectContaining({ cursor: 2, mode: 'pvp' }),
    )
    expect(stopAnalysis).toHaveBeenCalled()
    await waitFor(() =>
      expect(screen.queryByTestId('branch-dialog')).not.toBeInTheDocument(),
    )
  })

  it('分支弹窗开着时后退再前进：弹窗不复活', async () => {
    const storage = memoryGameRecords()
    const { record } = await storage.put(threeMoveRecord())
    render(<ReviewScreen storage={storage} engine={idleEngine()} onStartBranch={vi.fn()} />)
    fireEvent.click((await screen.findAllByTestId(/^record-/))[0]!)
    fireEvent.change(screen.getByLabelText('回放手数'), { target: { value: '3' } })
    fireEvent.click(screen.getByRole('button', { name: '从这里继续对弈' }))
    expect(await screen.findByTestId('branch-dialog')).toHaveTextContent('3 / 3 手')

    // 浏览器后退 / 前进落到应用里就是地址变化
    const { navigate } = useNavigationStore.getState()
    act(() => navigate({ page: 'review', sub: null }))
    await screen.findAllByTestId(/^record-/)
    act(() => navigate({ page: 'review', sub: { kind: 'record', seq: record.seq } }))

    expect(await screen.findByTestId('move-counter')).toHaveTextContent('0 / 3')
    expect(screen.queryByTestId('branch-dialog')).not.toBeInTheDocument()
  })

  it('分析面板标注引擎档位、预算与版本（结论的出处）', async () => {
    const storage = memoryGameRecords()
    await storage.put(nineMoveRecord())
    render(<ReviewScreen storage={storage} engine={idleEngine()} />)
    fireEvent.click((await screen.findAllByTestId(/^record-/))[0]!)

    const source = await screen.findByTestId('analysis-source')
    // 裁定 22：复盘固定用中级档、每局面 1,000 ms（初级档不开算杀，抓不到「这手之后对手已有必胜」）
    expect(source).toHaveTextContent('中级 · 1000ms')
    expect(source).toHaveTextContent(`引擎 ${ENGINE_VERSION}`)

    // §八 点名要有「分数的含义和局限」：没有这句，「分差约 3 子」会被当成精确值
    const caveat = screen.getByTestId('analysis-caveat')
    expect(caveat).toHaveTextContent('不是精确子数')
    expect(caveat).toHaveTextContent('不算分差')
  })

  it('点「开始分析」后进入分析中状态，进度可见', async () => {
    const storage = memoryGameRecords()
    await storage.put(nineMoveRecord())
    render(<ReviewScreen storage={storage} engine={idleEngine()} />)
    fireEvent.click((await screen.findAllByTestId(/^record-/))[0]!)

    fireEvent.click(screen.getByRole('button', { name: '开始分析' }))

    expect(await screen.findByTestId('analysis-progress')).toHaveTextContent('0 / 9')
  })
})

describe('分析面板 —— 按钮卸载后焦点有处可去', () => {
  /*
   * 「开始分析」「重新分析」按下去就被整颗换掉（换成进度、换成结论），焦点掉到 `<body>`。
   * 落点是分析状态区本身：它常驻，进度、结论、错误都在它里面换。
   */
  it('按「开始分析」后焦点落到分析状态区', async () => {
    const storage = memoryGameRecords()
    await storage.put(nineMoveRecord())
    render(<ReviewScreen storage={storage} engine={idleEngine()} />)
    fireEvent.click((await screen.findAllByTestId(/^record-/))[0]!)

    const start = await screen.findByRole('button', { name: '开始分析' })
    start.focus()
    fireEvent.click(start)
    await screen.findByTestId('analysis-progress')

    expect(document.activeElement).not.toBe(document.body)
    expect(document.activeElement).toBe(screen.getByTestId('analysis-state'))
    expect(screen.getByTestId('analysis-state')).toContainElement(screen.getByTestId('analysis-progress'))
  })

  it('按「重新分析」后焦点同样落到分析状态区，失败后还在那里', async () => {
    const storage = memoryGameRecords()
    await storage.put(nineMoveRecord())
    render(<ReviewScreen storage={storage} engine={failingEngine()} />)
    fireEvent.click((await screen.findAllByTestId(/^record-/))[0]!)
    fireEvent.click(await screen.findByRole('button', { name: '开始分析' }))

    const again = await screen.findByRole('button', { name: '重新分析' })
    again.focus()
    fireEvent.click(again)
    await screen.findByRole('button', { name: '重新分析' })

    expect(document.activeElement).not.toBe(document.body)
    expect(document.activeElement).toBe(screen.getByTestId('analysis-state'))
  })
})

describe('分析面板 —— 完成时读屏要听得到结论', () => {
  /*
   * 键盘按「开始分析」后焦点落在分析状态区，读屏只念到过「分析中…」；
   * 结论出来时那块区域本身不是 live region，什么也不会再念。
   * 现在用一个**常驻**的 polite 播报节点：运行中是空的，跑完才写入结论，
   * 进度计数的每一次变化都不进它（否则每跑一手读一遍）。
   */
  it('常驻的 polite 播报节点：分析中为空，完成后念出结论', async () => {
    const storage = memoryGameRecords()
    await storage.put(nineMoveRecord())
    const injectedAnalysis = createAnalysisStore()
    render(
      <ReviewScreen
        storage={storage}
        engine={scriptedEngine([])}
        stores={{ replay: createReplayStore(), analysis: injectedAnalysis }}
      />,
    )
    fireEvent.click((await screen.findAllByTestId(/^record-/))[0]!)

    const announcer = await screen.findByTestId('analysis-announcement')
    expect(announcer).toHaveAttribute('role', 'status')
    expect(announcer).toHaveAttribute('aria-live', 'polite')
    expect(announcer).toBeEmptyDOMElement()

    fireEvent.click(await screen.findByRole('button', { name: '开始分析' }))
    await waitFor(() => expect(injectedAnalysis.getState().running).toBe(false))

    // 同一个节点（常驻，不是跑完才挂载——后者部分读屏不播报）
    expect(screen.getByTestId('analysis-announcement')).toBe(announcer)
    expect(announcer).toHaveTextContent(/分析完成/)
    expect(announcer).toHaveTextContent(/已完成 9 \/ 9 手/)
    expect(announcer).toHaveTextContent(/亏损最大的是第 \d+ 手/)
  })

  it('点「重新分析」后先清空，不把上一轮的结论留在播报区里', async () => {
    const storage = memoryGameRecords()
    await storage.put(nineMoveRecord())
    const injectedAnalysis = createAnalysisStore()
    render(
      <ReviewScreen
        storage={storage}
        engine={scriptedEngine([])}
        stores={{ replay: createReplayStore(), analysis: injectedAnalysis }}
      />,
    )
    fireEvent.click((await screen.findAllByTestId(/^record-/))[0]!)
    fireEvent.click(await screen.findByRole('button', { name: '开始分析' }))
    await waitFor(() => expect(injectedAnalysis.getState().running).toBe(false))
    expect(screen.getByTestId('analysis-announcement')).toHaveTextContent(/分析完成/)

    act(() => {
      injectedAnalysis.setState({ running: true })
    })

    expect(screen.getByTestId('analysis-announcement')).toBeEmptyDOMElement()
  })

  // 下面两条 2026-12-01 审查补：撤掉「只念这一局的结论」与「没有亏损」那一句，原先单测全绿。
  it('分析结果属于别的棋谱时不念', async () => {
    const storage = memoryGameRecords()
    await storage.put(nineMoveRecord())
    const injectedAnalysis = createAnalysisStore()
    render(
      <ReviewScreen
        storage={storage}
        engine={scriptedEngine([])}
        stores={{ replay: createReplayStore(), analysis: injectedAnalysis }}
      />,
    )
    fireEvent.click((await screen.findAllByTestId(/^record-/))[0]!)
    fireEvent.click(await screen.findByRole('button', { name: '开始分析' }))
    await waitFor(() => expect(injectedAnalysis.getState().running).toBe(false))
    expect(screen.getByTestId('analysis-announcement')).toHaveTextContent(/分析完成/)

    act(() => {
      const target = injectedAnalysis.getState().target!
      injectedAnalysis.setState({ target: { ...target, seq: target.seq + 1 } })
    })

    expect(screen.getByTestId('analysis-announcement')).toBeEmptyDOMElement()
  })

  it('没有算出亏损的手时也念一句结论', async () => {
    const storage = memoryGameRecords()
    await storage.put(nineMoveRecord())
    const injectedAnalysis = createAnalysisStore()
    render(
      <ReviewScreen
        storage={storage}
        engine={scriptedEngine([])}
        stores={{ replay: createReplayStore(), analysis: injectedAnalysis }}
      />,
    )
    fireEvent.click((await screen.findAllByTestId(/^record-/))[0]!)
    fireEvent.click(await screen.findByRole('button', { name: '开始分析' }))
    await waitFor(() => expect(injectedAnalysis.getState().running).toBe(false))

    // 只留与引擎首选相同的第 1 手（脚本引擎在手 0 给的就是玩家那一手）：没有亏损。
    act(() => {
      const first = injectedAnalysis.getState().verdicts.get(0)!
      injectedAnalysis.setState({ verdicts: new Map([[0, first]]) })
    })

    expect(screen.getByTestId('analysis-announcement')).toHaveTextContent('这一局没有算出亏损的手')
  })

  it('失败时念出原因', async () => {
    const storage = memoryGameRecords()
    await storage.put(nineMoveRecord())
    render(<ReviewScreen storage={storage} engine={failingEngine()} />)
    fireEvent.click((await screen.findAllByTestId(/^record-/))[0]!)
    fireEvent.click(await screen.findByRole('button', { name: '开始分析' }))
    await screen.findByRole('button', { name: '重新分析' })

    expect(screen.getByTestId('analysis-announcement')).toHaveTextContent(/这次分析没跑完/)
  })

  it('游标移动不会改写播报内容（否则拖一下回放滑块就把整段结论重念一遍）', async () => {
    const storage = memoryGameRecords()
    await storage.put(nineMoveRecord())
    const injectedAnalysis = createAnalysisStore()
    render(
      <ReviewScreen
        storage={storage}
        engine={scriptedEngine([])}
        stores={{ replay: createReplayStore(), analysis: injectedAnalysis }}
      />,
    )
    fireEvent.click((await screen.findAllByTestId(/^record-/))[0]!)
    fireEvent.click(await screen.findByRole('button', { name: '开始分析' }))
    await waitFor(() => expect(injectedAnalysis.getState().running).toBe(false))
    const before = screen.getByTestId('analysis-announcement').textContent

    fireEvent.change(screen.getByLabelText('回放手数'), { target: { value: '3' } })

    expect(screen.getByTestId('analysis-announcement').textContent).toBe(before)
  })
})

describe('分析面板 —— 等宽数字只给坐标', () => {
  /*
   * DESIGN.md §3.1：等宽数字只用于数字与坐标。原先守的是「中文别套等宽字族」（那会把中文
   * 排成等宽）；第二轮改版去掉了等宽字族，这条现在守两件事：数字的排法只挂在坐标上，
   * 以及等宽字族没有回来。
   */
  it('榜单里「实际 … · 引擎推荐 …」那行只有坐标挂着等宽数字', async () => {
    const storage = memoryGameRecords()
    await storage.put(nineMoveRecord())
    const injectedAnalysis = createAnalysisStore()
    render(
      <ReviewScreen
        storage={storage}
        engine={scriptedEngine([])}
        stores={{ replay: createReplayStore(), analysis: injectedAnalysis }}
      />,
    )
    fireEvent.click((await screen.findAllByTestId(/^record-/))[0]!)
    fireEvent.click(await screen.findByRole('button', { name: '开始分析' }))
    await waitFor(() => expect(injectedAnalysis.getState().running).toBe(false))

    const rows = screen.getAllByTestId(/^verdict-/)
    expect(rows.length).toBeGreaterThan(0)
    for (const row of rows) {
      const line = within(row).getByText(/引擎推荐/)
      expect(line).not.toHaveClass('tabular-nums')
      const numeric = [...row.querySelectorAll('.tabular-nums')]
      expect(numeric.length).toBeGreaterThan(0)
      for (const element of numeric) expect(element.textContent).toMatch(/^[A-O]\d{1,2}$/)
      expect(row.querySelector('.font-mono')).toBeNull()
    }
  })
})

describe('ReviewScreen —— 子页面跟着地址走（阶段 C）', () => {
  const nav = () => useNavigationStore.getState()

  it('从列表点开一局：地址变成 /review/<棋谱号>', async () => {
    const storage = memoryGameRecords()
    const { record } = await storage.put(nineMoveRecord())
    render(<ReviewScreen storage={storage} engine={idleEngine()} />)

    fireEvent.click((await screen.findAllByTestId(/^record-/))[0]!)

    expect(window.location.pathname).toBe(`/review/${record.seq}`)
  })

  it('直达 /review/<棋谱号>：按号读出那一局直接回放', async () => {
    const storage = memoryGameRecords()
    const { record } = await storage.put(nineMoveRecord())
    nav().navigate({ page: 'review', sub: { kind: 'record', seq: record.seq } }, { replace: true })

    render(<ReviewScreen storage={storage} engine={idleEngine()} />)

    expect(await screen.findByTestId('move-counter')).toHaveTextContent('0 / 9')
  })

  it('地址里的棋谱号不存在：回到棋谱库，地址也换回 /review', async () => {
    const storage = memoryGameRecords()
    await storage.put(nineMoveRecord())
    nav().navigate({ page: 'review', sub: { kind: 'record', seq: 999 } }, { replace: true })

    render(<ReviewScreen storage={storage} engine={idleEngine()} />)

    expect(await screen.findAllByTestId(/^record-/)).not.toHaveLength(0)
    expect(window.location.pathname).toBe('/review')
  })

  it('直达 /review/editor：打开局面编辑器', async () => {
    nav().navigate({ page: 'review', sub: { kind: 'editor' } }, { replace: true })

    render(<ReviewScreen storage={memoryGameRecords()} engine={idleEngine()} />)

    expect(await screen.findByRole('heading', { level: 1, name: '局面研究' })).toBeInTheDocument()
  })

  it('不经按钮离开回放（后退）：停分析、关回放，分支弹窗不带到下一局', async () => {
    const storage = memoryGameRecords()
    const first = (await storage.put(threeMoveRecord())).record
    const second = (await storage.put(nineMoveRecord())).record
    const analysis = createAnalysisStore()
    const stopAnalysis = vi.spyOn(analysis.getState(), 'stop')
    const injectedReplay = createReplayStore()
    render(
      <ReviewScreen
        storage={storage}
        engine={idleEngine()}
        stores={{ replay: injectedReplay, analysis }}
        onStartBranch={() => ({ ok: true }) as const}
      />,
    )
    act(() => nav().navigate({ page: 'review', sub: { kind: 'record', seq: first.seq } }))
    await screen.findByTestId('move-counter')
    fireEvent.click(screen.getByRole('button', { name: '从这里继续对弈' }))
    expect(await screen.findByTestId('branch-dialog')).toBeInTheDocument()
    stopAnalysis.mockClear()

    // 相当于后退：地址直接换走，不经「← 棋谱列表」
    act(() => nav().navigate({ page: 'review', sub: null }, { replace: true }))
    await screen.findAllByTestId(/^record-/)

    expect(stopAnalysis).toHaveBeenCalled()
    expect(injectedReplay.getState().record).toBeNull()

    act(() => nav().navigate({ page: 'review', sub: { kind: 'record', seq: second.seq } }))
    expect(await screen.findByTestId('move-counter')).toHaveTextContent('0 / 9')
    expect(screen.queryByTestId('branch-dialog')).not.toBeInTheDocument()
  })
})

describe('ReviewScreen —— 本阶段新增的几处（Phase 06）', () => {
  it('详情页有一级标题——此前整页只有 h2', async () => {
    const storage = memoryGameRecords()
    await storage.put(nineMoveRecord())
    render(<ReviewScreen storage={storage} engine={idleEngine()} />)
    fireEvent.click((await screen.findAllByTestId(/^record-/))[0]!)

    await screen.findByTestId('move-counter')

    // FINDINGS 的标题表记着这条：复盘回放页「只有 h2 回放 / h2 引擎分析，没有 h1」
    const h1 = screen.getByRole('heading', { level: 1 })
    expect(h1).toHaveTextContent('棋谱回放')
    // 而且**只有**一个一级标题
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  })

  it('空状态的「开始一局对战」真的会切页面', async () => {
    // 任务书 §二 的原话：「不得渲染只有外观、没有实际效果的按钮」
    const onStartBattle = vi.fn()
    render(
      <GameLibrary
        storage={memoryGameRecords()}
        onOpen={vi.fn()}
        onStartBattle={onStartBattle}
      />,
    )

    fireEvent.click(await screen.findByRole('button', { name: '开始一局对战' }))

    expect(onStartBattle).toHaveBeenCalledTimes(1)
  })

  it('回放编号印在棋子上：没有底牌，只有当前手那颗带一圈环', async () => {
    const storage = memoryGameRecords()
    await storage.put(nineMoveRecord())
    render(<ReviewScreen storage={storage} engine={idleEngine()} />)
    fireEvent.click((await screen.findAllByTestId(/^record-/))[0]!)

    await screen.findByTestId('move-counter')
    // 点击前必须先停在 0——否则下面分不清是「走多了」还是「一开就没归零」
    expect(screen.getByTestId('move-counter')).toHaveTextContent('0 / 9')

    const marks = () => screen.getAllByTestId(/^board-mark-/)
    const currentFlags = () => marks().map((mark) => mark.getAttribute('data-current'))

    fireEvent.click(screen.getByRole('button', { name: '下一步' }))

    // 先把游标钉死，再谈标记——否则标记不对时分不清是"标错了"还是"没走到"
    expect(screen.getByTestId('move-counter')).toHaveTextContent('1 / 9')
    // 走到第 1 手：只有它，是「当前手」
    expect(currentFlags()).toEqual(['true'])

    fireEvent.click(screen.getByRole('button', { name: '下一步' }))

    /*
     * 走到第 2 手：环跟到新的一手，上一手退回只有数字。
     *
     * 原先这里断的是两档圆牌半径（0.30 / 0.34）。圆牌没有了——数字直接印在子上
     * （`BoardMark.variant: 'ink'`），「当前手更突出」改由一圈环表达，所以断环在谁身上。
     */
    expect(currentFlags()).toEqual([null, 'true'])
    expect(screen.getAllByTestId('current-move-ring')).toHaveLength(1)
    for (const mark of marks()) {
      expect(mark).toHaveAttribute('data-shape', 'ink')
      // 没有底：不是 pill（rect），也没有实心的圆
      expect(mark.querySelector('rect')).toBeNull()
      expect(mark.querySelector('circle:not([fill="none"])')).toBeNull()
    }
    // 数字用所在棋子的反色：第 1 手是黑子、白字，第 2 手是白子、黑字
    const fills = marks().map((mark) => mark.querySelector('text')?.getAttribute('fill'))
    expect(fills).toEqual(['var(--c-stone-white-a)', 'var(--c-stone-black-b)'])
    // 数字压在子的正中，「最后一手」那颗点让位
    expect(screen.queryByTestId('last-move-dot')).toBeNull()
  })
})

describe('分析面板 —— 没结论的手不能被说成有结论', () => {
  /*
   * `analysisStore` 在**引擎答「无棋可走」**时会主动跳过两手：那一手没有
   * 可比的首选着法（拼不出结论），而它**前面**那一手的「走完之后」评分
   * 正是这个局面，也拼不出来。store 的注释写着「不给一个编出来的结论」。
   *
   * 面板原先却对「没有结论」一律说「与引擎一致，没有亏损」——store 拒绝
   * 编造，界面替它编了。
   */
  it('没有结论的那一手如实说，不替 store 说成「与引擎一致」', async () => {
    const storage = memoryGameRecords()
    await storage.put(nineMoveRecord())

    const injectedReplay = createReplayStore()
    const injectedAnalysis = createAnalysisStore()
    render(
      <ReviewScreen
        storage={storage}
        engine={noMoveAtEngine(5)}
        stores={{ replay: injectedReplay, analysis: injectedAnalysis }}
      />,
    )
    fireEvent.click((await screen.findAllByTestId(/^record-/))[0]!)
    fireEvent.click(await screen.findByRole('button', { name: '开始分析' }))
    await waitFor(() => expect(injectedAnalysis.getState().running).toBe(false))

    // 前提：局面 5 无棋可走 → 手 5 与手 4 都没有结论
    expect(injectedAnalysis.getState().verdicts.has(4)).toBe(false)
    expect(injectedAnalysis.getState().verdicts.has(5)).toBe(false)

    // 把游标拖到第 5 手（那一手没有结论）
    fireEvent.change(screen.getByRole('slider', { name: '回放手数' }), {
      target: { value: '5' },
    })

    const current = screen.getByTestId('analysis-current')
    expect(current).toHaveTextContent('当前第 5 手')
    expect(current).not.toHaveTextContent('与引擎一致，没有亏损。')
  })

  it('后续局面没搜满的手：当前手一行说「未算分差」，榜单里没有它', async () => {
    const storage = memoryGameRecords()
    await storage.put(nineMoveRecord())

    const injectedReplay = createReplayStore()
    const injectedAnalysis = createAnalysisStore()
    render(
      <ReviewScreen
        storage={storage}
        engine={scriptedEngine([2])}
        stores={{ replay: injectedReplay, analysis: injectedAnalysis }}
      />,
    )
    fireEvent.click((await screen.findAllByTestId(/^record-/))[0]!)
    fireEvent.click(await screen.findByRole('button', { name: '开始分析' }))
    await waitFor(() => expect(injectedAnalysis.getState().running).toBe(false))

    /*
     * 手 1 的着法与引擎不同，它的分差要比「走完实际着法之后」（局面 2）与
     * 「走完引擎首选之后」（对照）两个评分。局面 2 预算内没搜满——两边可能停在
     * 不同层，相减没有意义。原先这里算出一个数再标「（启发式）」；现在如实说没算。
     */
    fireEvent.change(screen.getByRole('slider', { name: '回放手数' }), {
      target: { value: '2' },
    })
    const current = screen.getByTestId('analysis-current')
    expect(current).toHaveTextContent('当前第 2 手')
    expect(current).toHaveTextContent('未算分差')
    expect(current).not.toHaveTextContent('启发式')

    // 没算出分差的手不是「亏损最多的几手」
    expect(screen.queryByTestId('verdict-1')).not.toBeInTheDocument()
  })
})

describe('ReviewScreen —— 和棋', () => {
  it('满盘和棋：回放状态栏说「和棋」，不说「对局中」', async () => {
    const storage = memoryGameRecords()
    await storage.put(drawRecord())
    render(<ReviewScreen storage={storage} engine={idleEngine()} />)

    // 列表这一行已经说「和棋」了
    const row = (await screen.findAllByTestId(/^record-/))[0]!
    expect(row).toHaveTextContent('和棋')

    fireEvent.click(row)
    await screen.findByTestId('move-counter')

    // 打开时停在空盘，那一帧「对局中」是对的——棋局确实还没走完。
    expect(screen.getByTestId('replay-status')).toHaveTextContent('对局中')

    // 推到终局：这时 `position.status` 才是 `'draw'`。早先这里只认
    // `'won'` 与 `'resigned'`，`'draw'` 落进 else，于是这一页和它上面
    // 那条列表行自相矛盾——列表说「和棋」，回放状态栏说「对局中」。
    fireEvent.click(screen.getByRole('button', { name: '终局' }))

    const status = screen.getByTestId('replay-status')
    expect(status).toHaveTextContent('和棋')
    expect(status).not.toHaveTextContent('对局中')
  })
})

describe('ReviewScreen —— 0 手认输局', () => {
  it('一步都没走，不摆一颗点了没反应的「开始分析」', async () => {
    const storage = memoryGameRecords()
    // `winner` 不用写：`put()` 会按 moves + resignedBy 重算（0 手 + 黑认输 → 白胜）
    await storage.put({
      moves: [],
      firstPlayer: BLACK,
      mode: 'pve',
      humanColor: BLACK,
      difficulty: 'easy',
      resignedBy: BLACK,
    })
    render(<ReviewScreen storage={storage} engine={idleEngine()} />)
    fireEvent.click((await screen.findAllByTestId(/^record-/))[0]!)

    await screen.findByTestId('move-counter')

    // 空盘上没有可分析的手：按钮点下去只会回到原样（`start` 立刻收尾，
    // `verdicts` 仍为空，面板又渲染回这颗按钮）——那就是一颗
    // 「只有外观、没有实际效果」的按钮。
    expect(screen.queryByRole('button', { name: '开始分析' })).not.toBeInTheDocument()
    expect(screen.getByTestId('analysis-empty')).toHaveTextContent('没有落子')
  })
})

describe('ReviewScreen —— 分析失败', () => {
  it('失败要说出来，并给一颗「重新分析」', async () => {
    const storage = memoryGameRecords()
    await storage.put(nineMoveRecord())
    render(<ReviewScreen storage={storage} engine={failingEngine()} />)
    fireEvent.click((await screen.findAllByTestId(/^record-/))[0]!)
    fireEvent.click(await screen.findByRole('button', { name: '开始分析' }))

    expect(await screen.findByTestId('analysis-error')).toHaveTextContent('引擎炸了')
    // 错误态用 danger，不用 warn（DESIGN.md §2.2）
    expect(screen.getByTestId('analysis-error')).toHaveClass('text-danger')
    expect(screen.getByRole('button', { name: '重新分析' })).toBeInTheDocument()
  })

  it('换到另一局之后不留着上一局的错误', async () => {
    const storage = memoryGameRecords()
    await storage.put(nineMoveRecord())
    await storage.put(threeMoveRecord())

    render(<ReviewScreen storage={storage} engine={failingEngine()} />)
    // 列表按 seq 降序：先点开的是后存进去的那局
    fireEvent.click((await screen.findAllByTestId(/^record-/))[0]!)
    fireEvent.click(await screen.findByRole('button', { name: '开始分析' }))
    await screen.findByTestId('analysis-error')

    // 回列表、换一局
    fireEvent.click(screen.getByRole('button', { name: '← 棋谱列表' }))
    fireEvent.click((await screen.findAllByTestId(/^record-/))[0]!)

    await screen.findByTestId('move-counter')
    expect(screen.queryByTestId('analysis-error')).not.toBeInTheDocument()
  })
})

/** 永不 resolve 的引擎：让「分析中」状态稳定可断言。 */
function idleEngine(): AiEngine {
  return {
    search: () => new Promise(() => {}),
    handleResponse() {},
    handleError() {},
    cancel() {},
    dispose() {},
  }
}

describe('ReviewScreen 的完整备份取当前对局', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    useGameStore.getState().newGame({ mode: 'pvp' })
    localStorage.clear()
    useSettingsStore.setState({ theme: 'system', showCoords: true, soundEnabled: true, confirmMove: false, battleIntroSeen: false })
  })

  it.each(['离页', '落子', '改难度', '另一标签', '偏好变化', '正常'])('慢导入后%s：只应用仍获授权的覆盖项', async (change) => {
    const storage = memoryGameRecords()
    const game = () => useGameStore.getState()
    game().newGame({ mode: 'pvp', difficulty: 'easy' })
    bootstrapStore()
    game().playHuman({ x: 7, y: 7 })
    useSettingsStore.setState({ theme: 'system' })
    const restore = vi.fn(game().restore)
    let release!: () => void
    const held = new Promise<void>((resolve) => { release = resolve })
    const write = storage.importMany
    const gate = vi.spyOn(storage, 'importMany').mockImplementationOnce(async (items) => {
      await held
      return write(items)
    })
    const view = render(
      <ReviewScreen storage={storage} engine={idleEngine()} positions={memoryPositions()} onRestoreSession={restore} />,
    )
    const file = toBackupFile({
      games: [nineMoveRecord()],
      session: { ...nineMoveRecord(), mode: 'pvp', moves: [{ x: 4, y: 4 }], schemaVersion: 3 },
      preferences: { theme: 'dark', showCoords: true, soundEnabled: true },
    })
    fireEvent.change(await screen.findByTestId('import-file'), {
      target: { files: [new File([JSON.stringify(file)], 'backup.json')] },
    })
    fireEvent.click(await screen.findByRole('switch', { name: '恢复上次对局会话' }))
    fireEvent.click(screen.getByRole('switch', { name: '恢复显示偏好' }))
    fireEvent.click(screen.getByRole('button', { name: '确认导入' }))
    expect(gate).toHaveBeenCalledOnce()
    if (change === '离页') view.unmount()
    await act(async () => {
      if (change === '落子') game().playHuman({ x: 6, y: 6 })
      if (change === '改难度') game().setDifficulty('hard')
      if (change === '另一标签') saveSession({ ...nineMoveRecord(), moves: [{ x: 2, y: 2 }] })
      if (change === '偏好变化') useSettingsStore.setState({ theme: 'light' })
      release()
      await gate.mock.results[0]!.value
    })
    expect((await storage.list()).records).toHaveLength(1)
    if (change === '正常' || change === '偏好变化') {
      expect(restore).toHaveBeenCalledOnce()
      expect(game().game.moves).toEqual([{ x: 4, y: 4 }])
    } else {
      expect(restore).not.toHaveBeenCalled()
      expect(game().game.moves).toEqual(change === '落子' ? [{ x: 7, y: 7 }, { x: 6, y: 6 }] : [{ x: 7, y: 7 }])
      if (change === '离页') expect(game().sessionError).toContain('跳过')
      else expect(await screen.findByTestId('import-result')).toHaveTextContent('已跳过')
    }
    expect(loadSessionResult().session?.moves).toEqual(change === '另一标签' ? [{ x: 2, y: 2 }] : game().game.moves)
    expect(useSettingsStore.getState().theme).toBe(change === '离页' ? 'system' : change === '偏好变化' ? 'light' : 'dark')
  })

  it('自动存档写不进之后继续下棋再备份：文件里是现在的局面', async () => {
    const blobs: Blob[] = []
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: (blob: Blob) => {
        blobs.push(blob)
        return 'blob:test'
      },
    })
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: () => {} })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

    useGameStore.getState().newGame({ mode: 'pvp' })
    bootstrapStore()
    useGameStore.getState().playHuman({ x: 7, y: 7 })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError')
    })
    useGameStore.getState().playHuman({ x: 8, y: 8 })

    render(<ReviewScreen storage={memoryGameRecords()} engine={idleEngine()} positions={memoryPositions()} />)
    fireEvent.click(await screen.findByRole('button', { name: '完整备份' }))

    await waitFor(() => expect(blobs).toHaveLength(1))
    const file = JSON.parse(await blobs[0]!.text()) as { session: { moves: unknown[] } }
    expect(file.session.moves).toEqual([{ x: 7, y: 7 }, { x: 8, y: 8 }])
  })

  /*
   * 只存本机的偏好（棋盘材质、落子前确认、新手引导看过了）不进备份格式（`LocalPreferences`）。
   * 这条走真实的导出路径：ReviewScreen 组装偏好段 → 备份文件，而不是在测试里另写一遍解构。
   */
  it('完整备份的偏好段：只有三项备份偏好，不带只存本机的那几项', async () => {
    const blobs: Blob[] = []
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: (blob: Blob) => {
        blobs.push(blob)
        return 'blob:test'
      },
    })
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: () => {} })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

    useSettingsStore.setState({ theme: 'dark', showCoords: false, soundEnabled: false, boardMaterial: 'auto', confirmMove: true })
    useSettingsStore.getState().markBattleIntroSeen()
    expect(useSettingsStore.getState().battleIntroSeen).toBe(true)

    render(<ReviewScreen storage={memoryGameRecords()} engine={idleEngine()} positions={memoryPositions()} />)
    fireEvent.click(await screen.findByRole('button', { name: '完整备份' }))

    await waitFor(() => expect(blobs).toHaveLength(1))
    const file = JSON.parse(await blobs[0]!.text()) as { preferences: Record<string, unknown> }
    expect(file.preferences).toEqual({ theme: 'dark', showCoords: false, soundEnabled: false })
  })
})

describe('ReviewScreen 离开页面时停掉后台工作', () => {
  it('卸载后分析被停止——不再占着只读 Worker、挡住之后的提示', async () => {
    const storage = memoryGameRecords()
    await storage.put(nineMoveRecord())

    const injectedReplay = createReplayStore()
    const injectedAnalysis = createAnalysisStore()
    const { unmount } = render(
      <ReviewScreen
        storage={storage}
        engine={idleEngine()}
        stores={{ replay: injectedReplay, analysis: injectedAnalysis }}
      />,
    )
    fireEvent.click((await screen.findAllByTestId(/^record-/))[0]!)
    fireEvent.click(await screen.findByRole('button', { name: '开始分析' }))
    expect(injectedAnalysis.getState().running).toBe(true)

    unmount()

    expect(injectedAnalysis.getState().running).toBe(false)
  })
})

describe('分析结论列表：只列真有亏损的手', () => {
  it('与引擎一致的着手不占亏损榜——哪怕它的分差被捷径评分撑得很大', async () => {
    // 真实对局里出现过的情形：引擎走捷径（必胜/必防，±WIN_SCORE 量纲），
    // 玩家照走了同一手。旧实现按 loss 排序把这手排到最前，榜单三行
    // 全是「与引擎一致」。修法必须落在**界面实际用的那条路径**上
    // （buildSummary），而不是只改一个没人调用的函数。
    const storage = memoryGameRecords()
    // 3 手：黑 (3,7) → 白 (3,9) → 黑 (4,7)，第 3 手成五不成立，这里只要一个终局
    const record = threeMoveRecord()
    await storage.put(record)

    const injectedReplay = createReplayStore()
    const injectedAnalysis = createAnalysisStore()
    render(
      <ReviewScreen
        storage={storage}
        engine={scriptedEngine()}
        stores={{ replay: injectedReplay, analysis: injectedAnalysis }}
      />,
    )
    fireEvent.click((await screen.findAllByTestId(/^record-/))[0]!)
    fireEvent.click(await screen.findByRole('button', { name: '开始分析' }))

    // 等分析跑完
    await waitFor(() => expect(injectedAnalysis.getState().running).toBe(false))

    const rows = screen.queryAllByTestId(/^verdict-/)
    // 手 0 与引擎首选相同（loss 强制 0）、手 2 是终局手（loss 0）——
    // 只有手 1 真有亏损，榜单应当只有它。
    expect(rows).toHaveLength(1)
    expect(rows[0]).toHaveAttribute('data-testid', 'verdict-1')
    // 手 1 的同视界分差是 500：半子以下不说成「分差约 0 子」
    expect(rows[0]).toHaveTextContent('不足 1 子')
    // 卡片第三行说引擎首选是怎么来的：常规搜索、搜满了
    expect(rows[0]).toHaveTextContent('搜满档位深度')
    expect(screen.queryByTestId('analysis-no-loss')).not.toBeInTheDocument()
  })

  it('分析跑完、榜单为空：说一句没有算出亏损的手，不留一片空白', async () => {
    const storage = memoryGameRecords()
    await storage.put(threeMoveRecord())

    const injectedAnalysis = createAnalysisStore()
    render(
      <ReviewScreen
        storage={storage}
        engine={echoEngine()}
        stores={{ replay: createReplayStore(), analysis: injectedAnalysis }}
      />,
    )
    fireEvent.click((await screen.findAllByTestId(/^record-/))[0]!)
    // 还没分析：没有榜单可言，也就没有「空榜」
    expect(screen.queryByTestId('analysis-no-loss')).not.toBeInTheDocument()

    fireEvent.click(await screen.findByRole('button', { name: '开始分析' }))
    await waitFor(() => expect(injectedAnalysis.getState().running).toBe(false))

    expect(screen.queryAllByTestId(/^verdict-/)).toHaveLength(0)
    expect(screen.getByTestId('analysis-no-loss')).toHaveTextContent('这一局没有算出亏损的手。')
  })
})

describe('分析结论列表：空榜说明只在跑完之后出现', () => {
  it('分析进行中不说「没有算出亏损的手」——还没跑完，谈不上有没有', async () => {
    const storage = memoryGameRecords()
    await storage.put(threeMoveRecord())

    render(<ReviewScreen storage={storage} engine={idleEngine()} />)
    fireEvent.click((await screen.findAllByTestId(/^record-/))[0]!)
    fireEvent.click(await screen.findByRole('button', { name: '开始分析' }))

    expect(screen.getByTestId('analysis-progress')).toHaveTextContent('0 / 3')
    expect(screen.queryByTestId('analysis-no-loss')).not.toBeInTheDocument()
  })
})

/**
 * 分析管线对「着法与引擎首选不同」的手会多发一个**对照请求**（走完引擎首选之后的局面），
 * 它与局面请求的 `moveIndex` 相同。区分办法：局面 i 盘上有 i 颗子，对照有 i + 1 颗。
 */
function isAlternative(request: SearchRequest): boolean {
  const stones = request.board.reduce((count, cell) => (cell === 0 ? count : count + 1), 0)
  return stones === (request.moveIndex ?? 0) + 1
}

/** 每个局面都回棋谱里实际走的那一手：没有任何一手与引擎不同。 */
function echoEngine(): AiEngine {
  return {
    search(request) {
      const index = request.moveIndex ?? 0
      return Promise.resolve({
        requestId: request.requestId,
        gameVersion: request.gameVersion,
        moveIndex: index,
        move: NINE_MOVES[index] ?? { x: 13, y: 13 },
        score: 0,
        depth: 1,
        nodes: 1,
        elapsedMs: 1,
        confidence: 'complete' as const,
        reason: 'search' as const,
        candidates: [],
        urgency: 'normal' as const,
      })
    },
    handleResponse() {},
    handleError() {},
    cancel() {},
    dispose() {},
  }
}

/**
 * 按 moveIndex 给出脚本化响应的引擎：手 0 与引擎首选相同，手 1 走亏。
 * `timeoutAt` 里的**局面**答「预算内没搜满」。
 *
 * 手 1 的分差 = 局面 2 的评分 (0) − 手 1 对照的评分 (−500) = 500。
 * **对照的分数必须按手给**：别的手若也回负数，它们会一起进亏损榜。
 */
function scriptedEngine(timeoutAt: readonly number[] = []): AiEngine {
  return {
    search(request) {
      const index = request.moveIndex ?? 0
      const replies: Record<number, { move: { x: number; y: number }; score: number }> = {
        0: { move: { x: 3, y: 7 }, score: 1_000_000 }, // 捷径：与玩家手 0 相同
        1: { move: { x: 9, y: 9 }, score: 500 }, // 引擎要下 (9,9)，玩家下了别的
        2: { move: { x: 2, y: 2 }, score: 0 },
      }
      const alternative = isAlternative(request)
      const picked = alternative
        ? { move: { x: 13, y: 13 }, score: index === 1 ? -500 : 0 }
        : (replies[index] ?? { move: { x: 2, y: 2 }, score: 0 })
      const timedOut = !alternative && timeoutAt.includes(index)
      return Promise.resolve({
        requestId: request.requestId,
        gameVersion: request.gameVersion,
        moveIndex: index,
        move: picked.move,
        score: picked.score,
        depth: 1,
        nodes: 1,
        elapsedMs: 1,
        confidence: timedOut ? ('partial' as const) : ('complete' as const),
        reason: timedOut ? ('timeout' as const) : ('search' as const),
        candidates: [],
        urgency: 'normal' as const,
      })
    },
    handleResponse() {},
    handleError() {},
    cancel() {},
    dispose() {},
  }
}

describe('GameLibrary —— 读不出棋谱时如实说明', () => {
  /*
   * 这一组原先注入的是一个**会 reject** 的假存储，钉的是「list() 失败就退成空库」。
   *
   * 那条路径在生产里**不可达**——`indexedDbGameRecords` 的每一步失败都落内存兜底、
   * 绝不向上抛，没有任何一个 `list()` 会 reject。于是它守着一个虚构的分支，
   * 而真实的两种「下过棋却看不到」一个都没测到。
   *
   * 现在 `list()` 把这两件事分开报：`degraded`（存储不可用）与
   * `skipped`（读到了但没通过校验）。下面钉的就是界面怎么把它们说出来。
   */
  const skippingStorage: GameRecordsStorage = {
    list: () => Promise.resolve({ records: [], degraded: false, skipped: 2 }),
    get: () => Promise.resolve(null),
    put: () => Promise.reject(new Error('测试里用不到')),
    putReplacing: () => Promise.reject(new Error('测试里用不到')),
    delete: () => Promise.resolve({ persisted: true }),
    importMany: () => Promise.resolve({ imported: 0, duplicates: 0, persisted: true, storage: 'indexeddb' as const }),
  }

  it('存储降级时明说，而不是假装用户没下过棋', async () => {
    render(
      <GameLibrary
        storage={memoryGameRecords(true)}
        onOpen={vi.fn()}
        onStartBattle={vi.fn()}
      />,
    )

    /*
     * 库整个读不出来（`libraryUnreadable`）时不能说「还没有保存的对局」——库里可能有很多局，
     * 只是现在读不到（2026-12-01 审查：11-30 只改了导出那句「棋谱库是空的」，列表页漏了）。
     */
    expect(await screen.findByText('现在读不到棋谱库')).toBeInTheDocument()
    expect(screen.queryByText('还没有保存的对局')).not.toBeInTheDocument()
    expect(screen.getByTestId('library-degraded')).toBeInTheDocument()
    expect(screen.queryByText('正在读取棋谱…')).not.toBeInTheDocument()
  })

  it('库读不出来、本次会话里有棋谱：说明列出的只是本次会话里的', async () => {
    const storage = memoryGameRecords(true)
    const { record } = await storage.put(nineMoveRecord())
    render(<GameLibrary storage={storage} onOpen={vi.fn()} onStartBattle={vi.fn()} />)

    expect(await screen.findByTestId(`record-${record.seq}`)).toBeInTheDocument()
    expect(screen.getByTestId('library-degraded')).toHaveTextContent('库里原有的没列出来')
  })

  it('有记录被跳过时给出条数', async () => {
    render(
      <GameLibrary storage={skippingStorage} onOpen={vi.fn()} onStartBattle={vi.fn()} />,
    )

    const notice = await screen.findByTestId('library-skipped')
    expect(notice).toHaveTextContent('2')
  })

  it('读取还没回来时说「正在读取棋谱…」，不假装成空库', () => {
    // 任务书 §十一.4 要「棋谱**加载**与错误状态」——加载中那一帧此前没有用例，
    // 而它恰恰是最容易被写成「一眼空库」的一帧
    const pending: GameRecordsStorage = {
      list: () => new Promise(() => {}),
      get: () => Promise.resolve(null),
      put: () => Promise.reject(new Error('测试里用不到')),
      putReplacing: () => Promise.reject(new Error('测试里用不到')),
      delete: () => Promise.resolve({ persisted: true }),
      importMany: () => Promise.resolve({ imported: 0, duplicates: 0, persisted: true, storage: 'indexeddb' as const }),
    }

    render(<GameLibrary storage={pending} onOpen={vi.fn()} onStartBattle={vi.fn()} />)

    expect(screen.getByText('正在读取棋谱…')).toBeInTheDocument()
    expect(screen.queryByText('还没有保存的对局')).not.toBeInTheDocument()
  })

  it('库里有棋谱时，降级提示换成对得上事实的措辞', async () => {
    const fallback = memoryGameRecords(true)
    // 降级兜底的号段不从 1 起（避免与库里的自增号撞车），用存进去拿到的号定位
    const { record } = await fallback.put(nineMoveRecord())
    // 库读得出来、只是补写没成功：`degraded` 而不是 `libraryUnreadable`。
    const storage: GameRecordsStorage = {
      ...fallback,
      list: async () => ({ ...(await fallback.list()), libraryUnreadable: false }),
    }

    render(
      <GameLibrary storage={storage} onOpen={vi.fn()} onStartBattle={vi.fn()} />,
    )

    // 列表照常出来
    expect(await screen.findByTestId(`record-${record.seq}`)).toBeInTheDocument()
    // 空状态那句不出现，但降级这件事照样要说——而且说的是「下面这些」
    expect(screen.queryByText('还没有保存的对局')).not.toBeInTheDocument()
    // 文案 2026-11-27 改过：降级不只是「整份列表来自内存」，也可能是「有些记录还没补写进库」。
    expect(screen.getByTestId('library-degraded')).toHaveTextContent('还没写进浏览器')
  })
})

/** 一上来就失败的引擎：钉「分析失败」这条路径的界面。 */
function failingEngine(): AiEngine {
  return {
    search: () => Promise.reject(new Error('引擎炸了')),
    handleResponse() {},
    handleError() {},
    cancel() {},
    dispose() {},
  }
}

/**
 * 在第 `nullAt` 号局面回「无棋可走」的引擎。
 *
 * 真实引擎只在**满盘**时这么答（`core` 判 `draw` 的条件），而满盘要 225 手
 * 才造得出来。这里直接让它答，测的是**收到这个应答之后**的行为。
 */
function noMoveAtEngine(nullAt: number): AiEngine {
  return {
    search(request) {
      const index = request.moveIndex ?? 0
      return Promise.resolve({
        requestId: request.requestId,
        gameVersion: request.gameVersion,
        moveIndex: index,
        move: index === nullAt ? null : { x: 9, y: 9 },
        score: 1,
        depth: 1,
        nodes: 1,
        elapsedMs: 1,
        confidence: 'complete' as const,
        reason: 'search' as const,
        candidates: [],
        urgency: 'normal' as const,
      })
    },
    handleResponse() {},
    handleError() {},
    cancel() {},
    dispose() {},
  }
}

/**
 * 满盘和棋的棋谱（225 手，`winner` 为 `null`）。
 *
 * **「和棋」只有这一个来源**：`core` 只在棋盘填满且无人成五时判 `draw`，
 * 不真的填满就造不出这个终局——列表按 `winner === null` 说「和棋」，
 * 回放页则要等 `position.status === 'draw'`。
 *
 * 填充模式 `(x + 2y) % 4 < 2` 与 `core/game.test.ts` 的 `drawOrder()` 同源：
 * 横、竖、两条对角线上的最长同色连续都只有 2，终局不含五连。没有再抽一份
 * 共享 fixture——两处用途不同（那边测 core 的判和规则，这边测界面把和棋
 * 说成什么），而它是个稳定的数学构造。
 */
function drawRecord(): ReplayRecord {
  const black: Point[] = []
  const white: Point[] = []
  for (let y = 0; y < BOARD_SIZE; y += 1) {
    for (let x = 0; x < BOARD_SIZE; x += 1) {
      const side = (x + 2 * y) % 4 < 2 ? black : white
      side.push({ x, y })
    }
  }

  const moves: Point[] = []
  for (let i = 0; i < black.length; i += 1) {
    moves.push(black[i]!)
    const mate = white[i]
    if (mate !== undefined) moves.push(mate)
  }

  return {
    moves,
    firstPlayer: BLACK,
    mode: 'pvp',
    humanColor: BLACK,
    difficulty: 'easy',
    resignedBy: null,
    winner: null,
    createdAt: null,
  }
}


/**
 * Phase 09A：规则 / 快速路径确定的着手，不许再显示「搜索完成」。
 *
 * 构造：除手 1 外，引擎推荐都与玩家实际着法相同（loss 0）；手 1 的引擎
 * 推荐不同，且 reason 是 `win`（直接成五的捷径），深度 / 节点都是 0。
 * 结论卡片必须说「规则/快速路径判定」。
 */
function shortcutEngine(): AiEngine {
  return {
    search(request) {
      const index = request.moveIndex ?? 0
      const played = NINE_MOVES[index] ?? { x: 7, y: 7 }
      return Promise.resolve({
        requestId: request.requestId,
        gameVersion: request.gameVersion,
        moveIndex: index,
        move: index === 1 ? { x: 9, y: 9 } : played,
        score: index === 1 ? 500 : 1_000_000,
        // 只有 1 号局面是捷径（深度 0）；其余是搜满一层的常规搜索，夹具要与 `confidenceOf` 自洽
        depth: index === 1 ? 0 : 1,
        nodes: index === 1 ? 0 : 1,
        elapsedMs: 1,
        confidence: index === 1 ? ('shortcut' as const) : ('complete' as const),
        reason: index === 1 ? ('win' as const) : ('search' as const),
        candidates: [],
        urgency: 'normal' as const,
      })
    },
    handleResponse() {},
    handleError() {},
    cancel() {},
    dispose() {},
  }
}

describe('ReviewScreen —— 搜索路径的措辞（Phase 09A）', () => {
  it('规则 / 快速路径判定不说成「搜索完成」', async () => {
    const storage = memoryGameRecords()
    await storage.put(nineMoveRecord())
    render(<ReviewScreen storage={storage} engine={shortcutEngine()} />)

    fireEvent.click((await screen.findAllByTestId(/^record-/))[0]!)
    fireEvent.click(await screen.findByRole('button', { name: '开始分析' }))

    const card = await screen.findByTestId('verdict-1')
    expect(card).toHaveTextContent('规则/快速路径判定')
    expect(card).not.toHaveTextContent('搜索完成')
    expect(card).not.toHaveTextContent('搜满')
    // 原始度量照常显示：读者能自己看出这一手没展开搜索
    expect(card).toHaveTextContent('深度 0')
    expect(card).toHaveTextContent('节点 0')
  })
})
