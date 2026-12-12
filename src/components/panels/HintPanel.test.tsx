import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { MoveSuggestion, Urgency } from '../../ai/types'
import { HintPanel, type HintPanelProps } from './HintPanel'

const SUGGESTIONS: readonly MoveSuggestion[] = [
  { move: { x: 7, y: 7 }, score: 130_000, attack: 'openFour', defense: 'none' },
  { move: { x: 6, y: 6 }, score: 22_000, attack: 'openThree', defense: 'four' },
  { move: { x: 8, y: 8 }, score: 11_000, attack: 'three', defense: 'openThree' },
  { move: { x: 4, y: 4 }, score: 900, attack: 'none', defense: 'none' },
]

/** 点开标题右侧的「?」。 */
function openInfo() {
  fireEvent.click(screen.getByRole('button', { name: '提示是怎么算出来的' }))
}

function setup(overrides: Partial<HintPanelProps> = {}) {
  const onClear = vi.fn()
  const props: HintPanelProps = {
    candidates: null,
    urgency: null,
    confidence: null,
    thinking: false,
    error: null,
    onClear,
    ...overrides,
  }

  return { onClear, ...render(<HintPanel {...props} />) }
}

/**
 * **「求提示」不在这个面板里。** 它是棋盘下方工具栏那一颗——同一个请求有两个入口
 * 迟早会各触发一次。面板只负责展示结果与「收起」。
 * 按钮本身的禁用条件（轮不到自己、正在算）在 `ControlBar.test.tsx` 里。
 */
describe('HintPanel —— 空态与引导', () => {
  it('未求过提示时显示引导文案，并指向工具栏那个入口', () => {
    setup()

    expect(screen.getByText(/不会替你落子/)).toBeInTheDocument()
    expect(screen.getByText(/求提示/)).toBeInTheDocument()
    expect(screen.queryAllByTestId(/^hint-candidate-/)).toHaveLength(0)
  })

  it('面板里没有第二个「求提示」入口', () => {
    setup()

    expect(screen.queryByRole('button', { name: '求提示' })).not.toBeInTheDocument()
  })

  it('计算中给出提示', () => {
    setup({ thinking: true })

    expect(screen.getByText(/正在计算/)).toBeInTheDocument()
  })

  it('提示请求失败时显示错误且不显示候选', () => {
    setup({ error: '提示超时', candidates: null, urgency: null })

    expect(screen.getByText('提示超时')).toBeInTheDocument()
    expect(screen.queryAllByTestId(/^hint-candidate-/)).toHaveLength(0)
    // 失败由棋盘播报区念（「提示失败：…」）；这里再设 alert 读屏会把同一句念两遍（2026-12-01 审查）。
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('HintPanel —— 候选', () => {
  it('展示最多三个候选与坐标', () => {
    setup({ candidates: SUGGESTIONS, urgency: 'normal', confidence: 'complete' })

    const items = screen.getAllByTestId(/^hint-candidate-/)
    expect(items).toHaveLength(3)

    // 坐标用棋谱记号：H8 是中央天元
    expect(items[0]).toHaveTextContent('H8')
    expect(items[1]).toHaveTextContent('G9')
    expect(items[2]).toHaveTextContent('I7')

    // 第四个候选被截掉
    expect(screen.queryByTestId('hint-candidate-4-4')).not.toBeInTheDocument()
  })

  it('给出攻防两面的棋型说明', () => {
    setup({ candidates: SUGGESTIONS, urgency: 'normal' })

    expect(screen.getByTestId('hint-candidate-7-7')).toHaveTextContent('活四')
    expect(screen.getByTestId('hint-candidate-6-6')).toHaveTextContent('活三')
    expect(screen.getByTestId('hint-candidate-6-6')).toHaveTextContent('冲四')
  })

  it('必胜时显示必胜徽标', () => {
    setup({ candidates: SUGGESTIONS, urgency: 'win', confidence: 'complete' })

    expect(screen.getByTestId('hint-urgency')).toHaveTextContent('必胜')
  })

  it('必须防守时显示防守徽标', () => {
    setup({ candidates: SUGGESTIONS, urgency: 'mustBlock', confidence: 'complete' })

    expect(screen.getByTestId('hint-urgency')).toHaveTextContent('必须防守')
  })

  it('对手有活四威胁时显示危险徽标', () => {
    setup({ candidates: SUGGESTIONS, urgency: 'danger', confidence: 'complete' })

    expect(screen.getByTestId('hint-urgency')).toHaveTextContent('危险')
  })

  it('没有紧急情况时不虚张声势', () => {
    setup({ candidates: SUGGESTIONS, urgency: 'normal', confidence: 'complete' })

    expect(screen.getByTestId('hint-urgency')).toHaveTextContent('无紧急威胁')
    expect(screen.getByTestId('hint-urgency')).not.toHaveTextContent('一般')
  })

  /**
   * 这条此前传的是「精确」那一档（当时还是二值的可靠度），却断言出现「不保证最优」——
   * 它**靠脚注里那句「它只是建议，不保证最优」蒙对的**，而不是靠可信度标注。
   * 脚注收进「?」之后它立刻露馅。修成它真正想测的那一档。
   */
  it('贪心兜底的提示明确标注不保证最优', () => {
    setup({ candidates: SUGGESTIONS, urgency: 'normal', confidence: 'fallback' })

    expect(screen.getByText(/不保证最优/)).toBeInTheDocument()
  })

  /**
   * **常驻技术说明是发现 F-UI-03 的一半**：那段脚注原来无条件渲染，
   * 里面直接印着内部预算 `800 ms`，而 `DESIGN.md` §7.4 明令默认界面不出现
   * 这类内部参数。任务书 §六 也要求「没有分析结果时不显示大段常驻技术介绍」。
   */
  it('没有候选时不显示技术脚注', () => {
    setup()

    expect(screen.queryByText(/短预算/)).not.toBeInTheDocument()
  })

  it('只出错、没有候选时也不显示技术脚注', () => {
    setup({ error: '提示超时' })

    expect(screen.queryByText(/短预算/)).not.toBeInTheDocument()
  })

  /**
   * Phase 03：脚注从「有候选就出现」再收一层，进标题右侧的「?」。
   * 判据是 `DESIGN.md` §7.4——「内部参数（预算毫秒数、候选宽度）」属于
   * 默认界面不出现的东西，`800 ms` 正是预算毫秒数。
   */
  it('有候选时不直接把预算毫秒数印在默认界面，而是给一个「?」', () => {
    setup({ candidates: SUGGESTIONS, urgency: 'normal', confidence: 'complete' })

    expect(screen.queryByText(/短预算/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '提示是怎么算出来的' })).toBeInTheDocument()
  })

  it('点开「?」之后读得到那份说明，再点一次收回去', () => {
    setup({ candidates: SUGGESTIONS, urgency: 'normal', confidence: 'complete' })
    const button = screen.getByRole('button', { name: '提示是怎么算出来的' })

    expect(button).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText(/短预算/)).toBeInTheDocument()

    fireEvent.click(button)
    expect(screen.queryByText(/短预算/)).not.toBeInTheDocument()
  })

  it('没有候选时连「?」都不摆——没有可展开的东西', () => {
    setup()

    expect(screen.queryByRole('button', { name: '提示是怎么算出来的' })).not.toBeInTheDocument()
  })

  it('搜满档位深度：默认层不放结论行，展开「?」后如实说搜满了，不叫「精确」', () => {
    setup({ candidates: SUGGESTIONS, urgency: 'normal', confidence: 'complete' })

    expect(screen.queryByTestId('hint-confidence')).not.toBeInTheDocument()
    openInfo()
    const line = screen.getByTestId('hint-confidence')
    expect(line).toHaveTextContent('结论：搜满档位深度')
    expect(line).not.toHaveTextContent('精确')
    expect(line).not.toHaveClass('text-warn')
  })

  it('捷径（shortcut）的结论也收进「?」，默认层没有', () => {
    setup({ candidates: SUGGESTIONS, urgency: 'win', confidence: 'shortcut' })

    expect(screen.queryByTestId('hint-confidence')).not.toBeInTheDocument()
    openInfo()
    expect(screen.getByTestId('hint-confidence')).toBeInTheDocument()
  })

  it('限时内没搜满但搜完了若干层：中性色，不说「不保证最优」', () => {
    // 提示固定 800 ms 短预算，专家档几乎必然搜不满——但它交出来的是已经完整搜完的
    // 那一层的结果，不是兜底。以前这一档顶着警示色与「启发式，不保证最优」。
    setup({ candidates: SUGGESTIONS, urgency: 'normal', confidence: 'partial' })

    const line = screen.getByTestId('hint-confidence')
    expect(line).toHaveTextContent('结论：限时内未搜满，取已搜完的层')
    expect(line).not.toHaveTextContent('不保证最优')
    expect(line).not.toHaveClass('text-warn')
  })

  it('partial / fallback 的结论行留在默认层，展开「?」后也不再重复一遍', () => {
    for (const confidence of ['partial', 'fallback'] as const) {
      const { unmount } = setup({ candidates: SUGGESTIONS, urgency: 'normal', confidence })
      expect(screen.getAllByTestId('hint-confidence')).toHaveLength(1)
      openInfo()
      expect(screen.getAllByTestId('hint-confidence')).toHaveLength(1)
      unmount()
    }
  })

  it('一层都没搜完：警示色，并明说不保证最优', () => {
    setup({ candidates: SUGGESTIONS, urgency: 'normal', confidence: 'fallback' })

    const line = screen.getByTestId('hint-confidence')
    expect(line).toHaveTextContent('结论：一步贪心兜底，不保证最优')
    expect(line).toHaveClass('text-warn')
  })

  it('结论行里不出现层数这类搜索指标', () => {
    for (const confidence of ['shortcut', 'complete', 'partial', 'fallback'] as const) {
      const { unmount } = setup({ candidates: SUGGESTIONS, urgency: 'normal', confidence })
      openInfo()
      expect(screen.getByTestId('hint-confidence').textContent).not.toMatch(/\d/)
      unmount()
    }
  })

  it('还没算过提示时不显示可靠度', () => {
    setup()

    expect(screen.queryByTestId('hint-confidence')).not.toBeInTheDocument()
  })

  it('可以收起已经展示的候选', () => {
    const { onClear } = setup({ candidates: SUGGESTIONS, urgency: 'normal', confidence: 'complete' })

    fireEvent.click(screen.getByRole('button', { name: '收起提示' }))

    expect(onClear).toHaveBeenCalledTimes(1)
  })

  /*
   * 「收起」按下去就连同候选一起卸载，焦点掉到 `<body>`。它收起的是「求提示」
   * 要来的东西，所以焦点交还给「求提示」——那颗按钮在工具栏里，由调用方传 ref 进来。
   */
  it('收起之后焦点回到调用方指定的「求提示」，不掉到 body', () => {
    const hintButton = document.createElement('button')
    hintButton.textContent = '求提示'
    document.body.append(hintButton)
    try {
      const focusAfterClear = { current: hintButton }
      const props: HintPanelProps = {
        candidates: SUGGESTIONS, urgency: 'normal', confidence: 'complete',
        thinking: false, error: null, onClear: vi.fn(), focusAfterClear,
      }
      const { rerender } = render(<HintPanel {...props} />)

      const collapse = screen.getByRole('button', { name: '收起提示' })
      collapse.focus()
      fireEvent.click(collapse)
      // 调用方清掉提示：候选与「收起」一起卸载
      rerender(<HintPanel {...props} candidates={null} urgency={null} confidence={null} />)

      expect(document.activeElement).not.toBe(document.body)
      expect(document.activeElement).toBe(hintButton)
    } finally {
      hintButton.remove()
    }
  })

  it('没有候选时不显示收起按钮', () => {
    setup()

    expect(screen.queryByRole('button', { name: '收起提示' })).not.toBeInTheDocument()
  })
})

describe('HintPanel —— 徽标配色', () => {
  const CASES: ReadonlyArray<readonly [Urgency, string]> = [
    ['win', 'accent'],
    ['mustBlock', 'danger'],
    ['danger', 'warn'],
  ]

  it.each(CASES)('%s 用 %s 色调', (urgency, tone) => {
    setup({ candidates: SUGGESTIONS, urgency, confidence: 'complete' })

    expect(screen.getByTestId('hint-urgency').className).toContain(tone)
  })
})

describe('HintPanel —— 候选默认层不放原始分数（F2）', () => {
  it('候选行里没有分数，只有坐标、棋型和来源标签', () => {
    setup({ candidates: SUGGESTIONS, urgency: 'normal', confidence: 'complete' })

    for (const item of screen.getAllByTestId(/^hint-candidate-/)) {
      expect(item.textContent).not.toMatch(/\d{4,}/)
    }
  })

  it('第 1 个带「引擎选择」，第 2、3 个带「按棋型补充」（F10）', () => {
    setup({ candidates: SUGGESTIONS, urgency: 'normal', confidence: 'complete' })

    expect(screen.getByTestId('hint-candidate-7-7')).toHaveTextContent('引擎选择')
    expect(screen.getByTestId('hint-candidate-6-6')).toHaveTextContent('按棋型补充')
    expect(screen.getByTestId('hint-candidate-8-8')).toHaveTextContent('按棋型补充')
    expect(screen.getByTestId('hint-candidate-6-6')).not.toHaveTextContent('引擎选择')
    expect(screen.queryByText(/备选/)).not.toBeInTheDocument()
  })

  it('进攻、防守都没有棋型的补充候选标「此处还没有棋型」，有棋型的仍标「按棋型补充」（F13）', () => {
    setup({
      candidates: [SUGGESTIONS[0]!, SUGGESTIONS[1]!, { move: { x: 4, y: 4 }, score: 900, attack: 'none', defense: 'none' }],
      urgency: 'normal',
      confidence: 'complete',
    })

    expect(screen.getByTestId('hint-candidate-4-4')).toHaveTextContent('此处还没有棋型')
    expect(screen.getByTestId('hint-candidate-4-4')).not.toHaveTextContent('按棋型补充')
    expect(screen.getByTestId('hint-candidate-6-6')).toHaveTextContent('按棋型补充')
    expect(screen.getByTestId('hint-candidate-7-7')).toHaveTextContent('引擎选择')
  })

  it('分数在「?」里：写明是棋型静态分、不是搜索结论', () => {
    setup({ candidates: SUGGESTIONS, urgency: 'normal', confidence: 'complete' })
    expect(screen.queryByTestId('hint-scores')).not.toBeInTheDocument()

    openInfo()
    const line = screen.getByTestId('hint-scores')
    expect(line).toHaveTextContent('棋型静态分：① 130000 ② 22000 ③ 11000')
    expect(line).toHaveTextContent('只按棋型算，不是搜索结论')
  })

  it('三个分数完全相等时不显示这一行（F12）；有差别才显示', () => {
    const same = SUGGESTIONS.slice(0, 3).map((item) => ({ ...item, score: 500 }))
    setup({ candidates: same, urgency: 'normal', confidence: 'complete' })
    openInfo()

    expect(screen.queryByTestId('hint-scores')).not.toBeInTheDocument()
  })

  it('只有两个候选时静态分也只列两个', () => {
    setup({ candidates: SUGGESTIONS.slice(0, 2), urgency: 'normal', confidence: 'complete' })
    openInfo()

    expect(screen.getByTestId('hint-scores')).toHaveTextContent('① 130000 ② 22000')
    expect(screen.getByTestId('hint-scores')).not.toHaveTextContent('③')
  })
})

describe('HintPanel —— 「?」里的棋型定义与跳课（F5）', () => {
  it('本次候选出现过的棋型各有一句定义，没出现的不讲', () => {
    setup({ candidates: SUGGESTIONS, urgency: 'normal', confidence: 'complete', onOpenLesson: vi.fn() })
    openInfo()

    // 候选里有：活四、活三、冲四、眠三（攻）；活三（防）
    for (const kind of ['openFour', 'four', 'openThree', 'three'] as const) {
      expect(screen.getByTestId(`hint-glossary-${kind}`)).toBeInTheDocument()
    }
    expect(screen.queryByTestId('hint-glossary-five')).not.toBeInTheDocument()
    expect(screen.getByTestId('hint-glossary-four')).toHaveTextContent('只有一个点能补成五子')
  })

  it('被截掉的第四个候选里的棋型不讲', () => {
    const extra: readonly MoveSuggestion[] = [
      ...SUGGESTIONS.slice(0, 3),
      { move: { x: 1, y: 1 }, score: 10, attack: 'five', defense: 'none' },
    ]
    setup({ candidates: extra, urgency: 'normal', confidence: 'complete', onOpenLesson: vi.fn() })
    openInfo()

    expect(screen.queryByTestId('hint-glossary-five')).not.toBeInTheDocument()
  })

  it('同一种棋型攻防都出现，只讲一次', () => {
    setup({
      candidates: [
        { move: { x: 7, y: 7 }, score: 5, attack: 'openThree', defense: 'openThree' },
      ],
      urgency: 'normal',
      confidence: 'complete',
      onOpenLesson: vi.fn(),
    })
    openInfo()

    expect(screen.getAllByTestId(/^hint-glossary-/)).toHaveLength(1)
  })

  it('点「去学这一课」把对应课程 id 交给调用方', () => {
    const onOpenLesson = vi.fn()
    setup({
      candidates: [{ move: { x: 7, y: 7 }, score: 5, attack: 'openThree', defense: 'four' }],
      urgency: 'normal',
      confidence: 'complete',
      onOpenLesson,
    })
    openInfo()

    const buttons = screen.getAllByRole('button', { name: /去学这一课/ })
    expect(buttons).toHaveLength(2)
    fireEvent.click(within(screen.getByTestId('hint-glossary-openThree')).getByRole('button', { name: /去学这一课/ }))
    expect(onOpenLesson).toHaveBeenLastCalledWith('three')
    fireEvent.click(within(screen.getByTestId('hint-glossary-four')).getByRole('button', { name: /去学这一课/ }))
    expect(onOpenLesson).toHaveBeenLastCalledWith('four')
  })

  it('没传 onOpenLesson：仍给定义，但不渲染按钮', () => {
    setup({ candidates: SUGGESTIONS, urgency: 'normal', confidence: 'complete' })
    openInfo()

    expect(screen.getByTestId('hint-glossary-openThree')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /去学这一课/ })).not.toBeInTheDocument()
  })

  it('所有候选都没有棋型时不出现棋型小节', () => {
    setup({
      candidates: [{ move: { x: 4, y: 4 }, score: 900, attack: 'none', defense: 'none' }],
      urgency: 'normal',
      confidence: 'complete',
      onOpenLesson: vi.fn(),
    })
    openInfo()

    expect(screen.queryAllByTestId(/^hint-glossary-/)).toHaveLength(0)
  })

  it('「?」里写明快捷键：焦点在棋盘上时按 H 求提示、U 悔棋', () => {
    setup({ candidates: SUGGESTIONS, urgency: 'normal', confidence: 'complete' })
    expect(screen.queryByText(/按 H 求提示、U 悔棋/)).not.toBeInTheDocument()

    openInfo()
    expect(screen.getByText('焦点在棋盘上时，按 H 求提示、U 悔棋。')).toBeInTheDocument()
  })
})

describe('HintPanel —— 「收起」排在候选之后（F20）', () => {
  it('DOM 顺序：紧急度徽标 → 候选 → 收起', () => {
    setup({ candidates: SUGGESTIONS, urgency: 'normal', confidence: 'complete' })

    const badge = screen.getByTestId('hint-urgency')
    const firstCandidate = screen.getByTestId('hint-candidate-7-7')
    const lastCandidate = screen.getByTestId('hint-candidate-8-8')
    const collapse = screen.getByRole('button', { name: '收起提示' })
    const follows = (a: Element, b: Element) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)

    expect(follows(badge, firstCandidate)).toBe(true)
    expect(follows(lastCandidate, collapse)).toBe(true)
  })

  it('有 partial 结论行时，收起也排在它后面', () => {
    setup({ candidates: SUGGESTIONS, urgency: 'normal', confidence: 'partial' })

    const line = screen.getByTestId('hint-confidence')
    const collapse = screen.getByRole('button', { name: '收起提示' })
    expect(Boolean(line.compareDocumentPosition(collapse) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true)
  })
})

describe('HintPanel —— 第一次打开的引导（F14）', () => {
  it('传了 intro 且空闲：显示规则与「去教学」，不再显示原来那句说明', () => {
    const onOpenLearn = vi.fn()
    setup({ intro: { onOpenLearn } })

    expect(screen.getByText(/黑先，横、竖、斜任一方向连成五子即胜，不设禁手。/)).toBeInTheDocument()
    expect(screen.getByText(/求提示/)).toBeInTheDocument()
    expect(screen.getByText(/不会替你落子/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '去教学' }))
    expect(onOpenLearn).toHaveBeenCalledTimes(1)
  })

  it('没传 intro（或为 null）：保持原来的空状态，没有「去教学」', () => {
    setup()
    expect(screen.queryByRole('button', { name: '去教学' })).not.toBeInTheDocument()
    expect(screen.queryByText(/不设禁手/)).not.toBeInTheDocument()

    setup({ intro: null })
    expect(screen.queryByRole('button', { name: '去教学' })).not.toBeInTheDocument()
  })

  // 「去教学」是常规操作：`DESIGN.md` §7.1 的 `sm` 只给 `ghost`，`sm` 也不扩触屏点击区。
  it('「去教学」是 md 尺寸（36px，粗指针下点击区 44px），不是 sm', () => {
    setup({ intro: { onOpenLearn: vi.fn() } })

    const button = screen.getByRole('button', { name: '去教学' })
    expect(button.className).toContain('min-h-9')
    expect(button.className).not.toContain('min-h-6')
  })

  // §2.2：`faint` 是三级信息（时间、脚注），不用于正文；引导里的规则就是正文。
  it('引导正文用 text-muted，不用 text-faint', () => {
    setup({ intro: { onOpenLearn: vi.fn() } })

    const rule = screen.getByText(/黑先，横、竖、斜任一方向连成五子即胜/)
    expect(rule.closest('div')!.className).toContain('text-muted')
    expect(rule.closest('div')!.className).not.toContain('text-faint')
  })

  it('计算中、出错、已有候选时都不显示引导', () => {
    const intro = { onOpenLearn: vi.fn() }

    const a = setup({ intro, thinking: true })
    expect(screen.queryByRole('button', { name: '去教学' })).not.toBeInTheDocument()
    a.unmount()

    const b = setup({ intro, error: '提示超时' })
    expect(screen.queryByRole('button', { name: '去教学' })).not.toBeInTheDocument()
    b.unmount()

    setup({ intro, candidates: SUGGESTIONS, urgency: 'normal', confidence: 'complete' })
    expect(screen.queryByRole('button', { name: '去教学' })).not.toBeInTheDocument()
  })
})

/*
 * JSX 里一段文字写成两行，编译后两行之间会多出一个半角空格（「编号标出。 提示只做分析」）。
 * 中文句号后不该有空格；这几处原先都是这样写的。
 */
describe('HintPanel —— 句号后没有多余的空格', () => {
  it('引导、旧空状态、「?」里的说明：文本里没有「。 」', () => {
    const intro = setup({ intro: { onOpenLearn: vi.fn() } })
    expect(intro.container.textContent).toContain('编号标出。提示只做分析，不会替你落子。')
    expect(intro.container.textContent).not.toContain('。 ')
    intro.unmount()

    const plain = setup()
    expect(plain.container.textContent).toContain('编号标出。提示只做分析，不会替你落子。')
    expect(plain.container.textContent).not.toContain('。 ')
    plain.unmount()

    const withInfo = setup({ candidates: SUGGESTIONS, urgency: 'normal', confidence: 'complete' })
    openInfo()
    expect(withInfo.container.textContent).toContain('互不占用。它只是建议')
    expect(withInfo.container.textContent).not.toContain('。 ')
  })
})

describe('HintPanel —— 终局不再教求提示（F3）', () => {
  it('终局且没有候选：不显示「用棋盘下方的求提示…」那段说明', () => {
    setup({ gameOver: true })

    expect(screen.queryByText(/求提示/)).not.toBeInTheDocument()
    expect(screen.queryByText(/不会替你落子/)).not.toBeInTheDocument()
  })

  it('终局时首访引导也不再教求提示', () => {
    setup({ gameOver: true, intro: { onOpenLearn: vi.fn() } })

    expect(screen.queryByText(/求提示/)).not.toBeInTheDocument()
  })

  it('不传 gameOver 时说明照旧；终局不影响已有候选的显示', () => {
    const { unmount } = setup()
    expect(screen.getByText(/求提示/)).toBeInTheDocument()
    unmount()

    setup({ gameOver: true, candidates: SUGGESTIONS, urgency: 'normal', confidence: 'complete' })
    expect(screen.getAllByTestId(/^hint-candidate-/)).toHaveLength(3)
  })
})

describe('HintPanel —— 阅读性文字 14px，标签 12px（F7）', () => {
  it('说明、引导、候选坐标、「?」正文是 text-sm', () => {
    const first = setup()
    expect(screen.getByText(/不会替你落子/)).toHaveClass('text-sm')
    expect(screen.getByText(/不会替你落子/)).not.toHaveClass('text-xs')
    first.unmount()

    const intro = setup({ intro: { onOpenLearn: vi.fn() } })
    expect(screen.getByText(/横、竖、斜任一方向/)).toBeInTheDocument()
    expect(screen.getByText(/不会替你落子/).parentElement).toHaveClass('text-sm')
    intro.unmount()

    setup({ candidates: SUGGESTIONS, urgency: 'normal', confidence: 'complete' })
    expect(screen.getByText('H8')).toHaveClass('text-sm')
    openInfo()
    expect(screen.getByTestId('hint-scores').parentElement).toHaveClass('text-sm')
  })

  it('标签仍是 text-xs：进攻 / 防守标签、来源标签、紧急度徽章', () => {
    setup({ candidates: SUGGESTIONS, urgency: 'normal', confidence: 'complete' })

    // 进攻 / 防守标签的 12px 由外层容器给
    expect(screen.getByText('进攻 活四').parentElement).toHaveClass('text-xs')
    expect(screen.getByText('引擎选择')).toHaveClass('text-xs')
    expect(screen.getByTestId('hint-urgency')).toHaveClass('text-xs')
  })
})

describe('HintPanel —— 紧急度徽章在标题行（F11）', () => {
  it('徽章与「?」同在标题行，徽章在「?」左边', () => {
    setup({ candidates: SUGGESTIONS, urgency: 'mustBlock', confidence: 'complete' })

    const header = screen.getByRole('heading', { name: 'AI 提示' }).parentElement!
    const badge = screen.getByTestId('hint-urgency')
    const info = screen.getByRole('button', { name: '提示是怎么算出来的' })
    expect(header).toContainElement(badge)
    expect(header).toContainElement(info)
    expect(Boolean(badge.compareDocumentPosition(info) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true)
  })

  it('没有候选时标题行里没有徽章', () => {
    setup({ urgency: 'normal' })

    expect(screen.queryByTestId('hint-urgency')).not.toBeInTheDocument()
  })

  it('「无紧急威胁」用弱色（text-faint），不带底色；其余档位仍有底色', () => {
    const calm = setup({ candidates: SUGGESTIONS, urgency: 'normal', confidence: 'complete' })
    expect(screen.getByTestId('hint-urgency')).toHaveClass('text-faint')
    expect(screen.getByTestId('hint-urgency')).not.toHaveClass('bg-surface-2')
    calm.unmount()

    setup({ candidates: SUGGESTIONS, urgency: 'danger', confidence: 'complete' })
    expect(screen.getByTestId('hint-urgency')).toHaveClass('bg-warn-soft')
  })
})
