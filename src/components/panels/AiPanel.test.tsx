import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { FALLBACK_WARNING } from '../../lib/confidence-labels'
import type { AiInfo } from '../../ai/types'
import { AiPanel, type AiPanelProps } from './AiPanel'
import { describeAiMove } from './describeAiMove'

const INFO: AiInfo = {
  depth: 2,
  nodes: 42,
  elapsedMs: 3,
  score: -700,
  confidence: 'complete',
  reason: 'search',
  move: { x: 7, y: 7 },
}

function setup(overrides: Partial<AiPanelProps> = {}) {
  const onRetry = vi.fn()
  const onDismissError = vi.fn()
  const props: AiPanelProps = {
    thinking: false,
    info: null,
    error: null,
    canRetry: false,
    onRetry,
    onDismissError,
    ...overrides,
  }

  return { onRetry, onDismissError, ...render(<AiPanel {...props} />) }
}

/** 点开标题右侧的「?」。 */
function openInfo() {
  fireEvent.click(screen.getByRole('button', { name: 'AI 引擎的技术详情' }))
}

describe('AiPanel —— 思考与结果', () => {
  /**
   * 任务书 §七 给默认层举的例就是「AI 正在分析局面……」；
   * `DESIGN.md` §7.4 的禁用清单里**第一个例子是 Web Worker**。
   * 这句话此前正是「正在 Web Worker 中搜索，主线程不受影响…」。
   */
  it('思考中说人话，不暴露 Web Worker 这类实现细节', () => {
    setup({ thinking: true })

    expect(screen.getByText('AI 正在分析局面…')).toBeInTheDocument()
    expect(screen.queryByText(/Web Worker/)).not.toBeInTheDocument()
  })

  it('没有结果时说明当前局面还没有分析', () => {
    setup()

    expect(screen.getByText('当前局面还没有 AI 的分析。')).toBeInTheDocument()
    expect(screen.queryByText(/尚未产生/)).not.toBeInTheDocument()
  })

  /**
   * **常驻技术介绍是发现 F-UI-03 的一半。** 那段讲 Negamax / Zobrist 的说明原先
   * 无条件挂在面板底部——开局第一眼看到的就是它。
   */
  it('没有结果时不显示那段算法说明', () => {
    setup()

    expect(screen.queryByText(/Negamax/)).not.toBeInTheDocument()
  })

  it('思考中也不显示算法说明——那时同样没有结果', () => {
    setup({ thinking: true })

    expect(screen.queryByText(/Negamax/)).not.toBeInTheDocument()
  })

  it('没有结果时连「?」都不摆——没有可展开的东西', () => {
    setup()

    expect(screen.queryByRole('button', { name: 'AI 引擎的技术详情' })).not.toBeInTheDocument()
  })
})

/**
 * Phase 03 的两级信息（任务书 §七）。
 *
 * 这一组防的是**「收起来了但没人找得到」**与**「收起来了却还在默认层」**两个方向。
 */
describe('AiPanel —— 两级信息', () => {
  it('默认层说清 AI 这一手是怎么来的，不出现任何搜索指标', () => {
    setup({ info: INFO })

    expect(screen.getByTestId('ai-player-view')).toHaveTextContent('AI 按这一档的深度搜完，选了这一手。')
    expect(screen.getByTestId('ai-move')).toHaveTextContent('H8')
    // 指标全都进了展开层
    expect(screen.queryByText('2 层')).not.toBeInTheDocument()
    expect(screen.queryByText('42')).not.toBeInTheDocument()
    expect(screen.queryByText('3 ms')).not.toBeInTheDocument()
    expect(screen.queryByText(/Negamax/)).not.toBeInTheDocument()
  })

  it.each([
    ['win', 'shortcut', 0, 'AI 算出一条连成五子的必胜路线，走了这条路线上的下一手。'],
    ['block', 'shortcut', 0, 'AI 在防守：你下一手能连成五子，它先堵住。'],
    ['opening', 'shortcut', 0, '开局第一手，AI 占了天元。'],
    ['search', 'complete', 2, 'AI 按这一档的深度搜完，选了这一手。'],
    // 超时分两种，说的话不一样：搜完了若干层的不是「兜底」
    ['timeout', 'partial', 6, '时间到了，AI 用的是限时内已经搜完的最佳结论。'],
    ['timeout', 'fallback', 0, '时间到了，AI 一层都没搜完，这一手只是粗略估计。'],
    ['no_move', 'shortcut', 0, '棋盘已满，AI 没有可落子的位置。'],
  ] as const)(
    'reason=%s（%s）时默认层给的是引擎确实说过的那句话',
    (reason, confidence, depth, sentence) => {
      setup({ info: { ...INFO, reason, confidence, depth } })

      expect(screen.getByTestId('ai-player-view')).toHaveTextContent(sentence)
    },
  )

  /*
   * 这里**删掉**过一条用例：「棋盘已满（没有落点）时只说原因，不编坐标出来」——
   * 它给 `AiInfo.move` 传 `null` 来测面板的空分支。
   *
   * 那个 `null` **到不了面板**：`requestAiMove` 在写 `aiInfo` 之前就把 `no_move`
   * 挡掉了（`gameStore.ts` 的那道闸门），所以 `AiInfo.move` 的类型已经是 `Point`，
   * 面板也没有空分支了。留住那条用例等于给一个不可能发生的输入写断言。
   *
   * 不变量本身没丢——它搬到了它真正的归属地：`gameStore.test.ts` 的
   * 「引擎给出 move: null（无棋可走）时不写 aiInfo」。那里一红，就说明闸门没了。
   *
   * 顺带一提：上面 `.each` 表里 `no_move` 那一行也是同一个道理——它测的是
   * 「六档一张表、每档都有一句人话」（映射完整性），不代表应用会出现
   * 「`no_move` 还带着落点」这个组合。真的不会。
   */

  it('展开后才说明引擎是怎么跑的', () => {
    setup({ info: INFO })
    openInfo()

    expect(screen.getByText(/Negamax/)).toBeInTheDocument()
  })

  it('展开后才展示深度、节点、耗时、评分与结论可靠度', () => {
    setup({ info: INFO })
    openInfo()

    expect(screen.getByText('2 层')).toBeInTheDocument()
    expect(screen.getByText('42')).toBeInTheDocument()
    expect(screen.getByText('3 ms')).toBeInTheDocument()
    expect(screen.getByText('-700')).toBeInTheDocument()
    expect(screen.getByText(/评分以 AI 视角/)).toBeInTheDocument()
    expect(screen.getByText('搜索结果')).toBeInTheDocument()
    expect(screen.getByText('搜满档位深度')).toBeInTheDocument()
  })

  /*
   * `DESIGN.md` §3.1：等宽数字只用于数字与坐标。「判断」「结论」两格是中文，
   * 原先跟数字一起套了等宽族，中文也被排成等宽。
   * （第二轮改版去掉了等宽**字族**，数字改用正文字族的等宽数字 `tabular-nums`；
   * 这条守的仍是同一件事：数字格对齐，中文格不套数字的排法。）
   */
  it('技术详情里只有数字格用等宽数字，中文格不用', () => {
    setup({ info: INFO })
    openInfo()

    expect(screen.getByText('搜索结果')).not.toHaveClass('tabular-nums')
    expect(screen.getByText('搜满档位深度')).not.toHaveClass('tabular-nums')
    for (const value of ['2 层', '42', '3 ms', '-700']) {
      expect(screen.getByText(value)).toHaveClass('tabular-nums')
      // 等宽**字族**不许回来：那是把棋谱排成日志的那一版
      expect(screen.getByText(value)).not.toHaveClass('font-mono')
    }
  })

  it('入门档搜满 1 层：说「搜满档位深度」，全页没有「精确」二字', () => {
    setup({ info: { ...INFO, depth: 1 } })
    openInfo()

    expect(screen.getByText('搜满档位深度')).toBeInTheDocument()
    expect(screen.getByText('1 层')).toBeInTheDocument()
    expect(document.body).not.toHaveTextContent('精确')
  })

  it('「?」用 aria-expanded 与 aria-controls 表达开合，收起时不留悬空的 IDREF', () => {
    setup({ info: INFO })

    const button = screen.getByRole('button', { name: 'AI 引擎的技术详情' })
    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(button).not.toHaveAttribute('aria-controls')

    openInfo()
    expect(button).toHaveAttribute('aria-expanded', 'true')
    const controls = button.getAttribute('aria-controls')
    expect(document.getElementById(controls ?? '')).not.toBeNull()

    // 再点一次收回去
    openInfo()
    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText(/Negamax/)).not.toBeInTheDocument()
  })

  it('一层都没搜完：警示条恒在默认层，不随折叠藏起来', () => {
    setup({ info: { ...INFO, confidence: 'fallback', reason: 'timeout', depth: 0 } })

    expect(screen.getByText(FALLBACK_WARNING)).toBeInTheDocument()

    openInfo()
    expect(screen.getByText('一步贪心兜底')).toBeInTheDocument()
    expect(screen.getByText(FALLBACK_WARNING)).toBeInTheDocument()
  })

  /*
   * 这次改动要修的正是这一条：专家档约四成的着法是「搜完六七层、下一层没搜完」，
   * 以前它们顶着「启发式兜底、不保证最优」的黄色警示——最强的分析被说成最不可靠的。
   */
  it('专家档超时但搜到第 6 层：默认层没有警示条', () => {
    setup({ info: { ...INFO, confidence: 'partial', reason: 'timeout', depth: 6 } })

    expect(screen.queryByText(FALLBACK_WARNING)).not.toBeInTheDocument()
    expect(screen.queryByText(/不保证最优/)).not.toBeInTheDocument()
    expect(document.body).not.toHaveTextContent('兜底')

    openInfo()
    expect(screen.getByText('限时内未搜满，取已搜完的最佳结论')).toBeInTheDocument()
    expect(screen.getByText('6 层')).toBeInTheDocument()
  })
})

describe('AiPanel —— 引擎失败', () => {
  it('报错时显示错误信息', () => {
    setup({ error: 'Worker 挂了' })

    expect(screen.getByRole('alert')).toHaveTextContent('Worker 挂了')
  })

  it('AI 还没落子时提供重试入口，点击触发 onRetry', () => {
    const { onRetry } = setup({ error: 'Worker 挂了', canRetry: true })

    fireEvent.click(screen.getByRole('button', { name: '重试' }))

    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('不该 AI 走的时候不提供重试按钮', () => {
    setup({ error: 'Worker 挂了', canRetry: false })

    expect(screen.queryByRole('button', { name: '重试' })).not.toBeInTheDocument()
  })

  it('关掉错误提示之后，重试入口不能跟着消失', () => {
    const onRetry = vi.fn()
    const onDismissError = vi.fn()
    const { rerender } = render(
      <AiPanel
        thinking={false}
        info={null}
        error="Worker 挂了"
        canRetry
        onRetry={onRetry}
        onDismissError={onDismissError}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: '知道了' }))
    expect(onDismissError).toHaveBeenCalled()

    // 模拟父组件把 aiError 清空：AI 仍然欠着一手，重试入口必须还在。
    rerender(
      <AiPanel
        thinking={false}
        info={null}
        error={null}
        canRetry
        onRetry={onRetry}
        onDismissError={onDismissError}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('AI 欠着一手但还没报错时，也要给出重试入口', () => {
    const { onRetry } = setup({ canRetry: true })

    fireEvent.click(screen.getByRole('button', { name: '重试' }))

    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  /*
   * 「知道了」按下去就卸载，焦点掉到 `<body>`。AI 还欠着一手时落到「重试」——
   * 那是这块提示里剩下的唯一操作；不欠时整块提示消失，落回面板正文
   * （读屏接着念 AI 现在的状态）。
   */
  it('知道了之后 AI 还欠着一手：焦点落到「重试」', () => {
    const props: AiPanelProps = {
      thinking: false, info: null, error: 'Worker 挂了', canRetry: true,
      onRetry: vi.fn(), onDismissError: vi.fn(),
    }
    const { rerender } = render(<AiPanel {...props} />)

    const dismiss = screen.getByRole('button', { name: '知道了' })
    dismiss.focus()
    fireEvent.click(dismiss)
    rerender(<AiPanel {...props} error={null} />)

    expect(document.activeElement).not.toBe(document.body)
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '重试' }))
  })

  it('知道了之后整块提示消失：焦点落回面板正文', () => {
    const props: AiPanelProps = {
      thinking: false, info: INFO, error: 'Worker 挂了', canRetry: false,
      onRetry: vi.fn(), onDismissError: vi.fn(),
    }
    const { rerender } = render(<AiPanel {...props} />)

    const dismiss = screen.getByRole('button', { name: '知道了' })
    dismiss.focus()
    fireEvent.click(dismiss)
    rerender(<AiPanel {...props} error={null} />)

    expect(document.activeElement).not.toBe(document.body)
    expect(document.activeElement).toBe(screen.getByTestId('ai-panel-state'))
    expect(screen.getByTestId('ai-panel-state')).toContainElement(screen.getByTestId('ai-move'))
  })

  it('知道了只负责关掉提示', () => {
    const { onDismissError } = setup({ error: 'Worker 挂了', canRetry: true })

    fireEvent.click(screen.getByRole('button', { name: '知道了' }))

    expect(onDismissError).toHaveBeenCalledTimes(1)
  })
})

describe('AiPanel —— 句子里没有多余空格（F19）', () => {
  it('「……这一手。落点 H8。」：句号后紧接「落点」，只有「落点」与坐标之间一个空格', () => {
    setup({ info: INFO })

    const sentence = screen.getByTestId('ai-player-view').parentElement
    expect(sentence).toHaveTextContent(/^AI 按这一档的深度搜完，选了这一手。落点 H8。$/)
  })
})

describe('AiPanel —— 这一手的棋型事实（F12）', () => {
  const sentenceOf = () => screen.getByTestId('ai-player-view').parentElement

  it('没传 moveShape 或传 null：句子不变', () => {
    setup({ info: INFO })
    expect(sentenceOf()).toHaveTextContent(/落点 H8。$/)
    expect(screen.queryByTestId('ai-move-shape')).not.toBeInTheDocument()
  })

  it('两边都是 none：什么都不加', () => {
    setup({ info: INFO, moveShape: { attack: 'none', defense: 'none' } })

    expect(screen.queryByTestId('ai-move-shape')).not.toBeInTheDocument()
    expect(sentenceOf()).toHaveTextContent(/落点 H8。$/)
  })

  it('只有进攻：「这一手做成了活三。」', () => {
    setup({ info: INFO, moveShape: { attack: 'openThree', defense: 'none' } })

    expect(sentenceOf()).toHaveTextContent(/落点 H8。这一手做成了活三。$/)
  })

  // 防守那一半说的是「你在这一点试放一子能做成的棋型」，不是「你已经有」——旧句「挡住了你在这一点的冲四」会被读成后者。
  it('只有防守：「这一手占了你在这里本能做成冲四的点。」，不说「你在这一点的冲四」', () => {
    setup({ info: INFO, moveShape: { attack: 'none', defense: 'four' } })

    expect(sentenceOf()).toHaveTextContent(/落点 H8。这一手占了你在这里本能做成冲四的点。$/)
    expect(sentenceOf()).not.toHaveTextContent('你在这一点的')
  })

  it('两者都有：「这一手做成了活三，也占了你在这里本能做成冲四的点。」', () => {
    setup({ info: INFO, moveShape: { attack: 'openThree', defense: 'four' } })

    expect(screen.getByTestId('ai-move-shape')).toHaveTextContent(
      '这一手做成了活三，也占了你在这里本能做成冲四的点。',
    )
  })

  // F14：直接连成五子时默认层只说这一句，不再接「走了这条路线上的下一手」与「占了你在这里本能…」
  it('进攻就是成五：只说「AI 在 H8 连成五子。」，不接路线与防守那一串', () => {
    setup({
      info: { ...INFO, reason: 'win' },
      moveShape: { attack: 'five', defense: 'openFour' },
    })

    const sentence = screen.getByTestId('ai-player-view')
    expect(sentence.parentElement).toHaveTextContent(/^AI 在 H8 连成五子。$/)
    expect(screen.queryByText(/下一手/)).not.toBeInTheDocument()
    expect(screen.queryByText(/本能/)).not.toBeInTheDocument()
    expect(screen.queryByText(/落点/)).not.toBeInTheDocument()
    expect(screen.queryByTestId('ai-move-shape')).not.toBeInTheDocument()
  })

  it('防守就是成五：「本能连成五子的点」，不说「做成成五」', () => {
    setup({ info: INFO, moveShape: { attack: 'none', defense: 'five' } })

    expect(screen.getByTestId('ai-move-shape')).toHaveTextContent('这一手占了你在这里本能连成五子的点。')
    expect(screen.getByTestId('ai-move-shape')).not.toHaveTextContent('做成成五')
  })

  it('进攻与防守都有且防守是成五：两半各用各的说法', () => {
    setup({ info: INFO, moveShape: { attack: 'openFour', defense: 'five' } })

    expect(screen.getByTestId('ai-move-shape')).toHaveTextContent(
      '这一手做成了活四，也占了你在这里本能连成五子的点。',
    )
  })

  it('贪心兜底时棋型事实照样给（它是静态分析，与搜索深度无关）', () => {
    setup({
      info: { ...INFO, reason: 'timeout', confidence: 'fallback', depth: 0 },
      moveShape: { attack: 'openThree', defense: 'none' },
    })

    expect(screen.getByTestId('ai-move-shape')).toHaveTextContent('这一手做成了活三。')
  })
})

describe('describeAiMove —— 默认层那一句，供横屏布局复用（F14）', () => {
  it('没有 moveShape，或两边都没有棋型：null', () => {
    expect(describeAiMove(INFO, null)).toBeNull()
    expect(describeAiMove(INFO, undefined)).toBeNull()
    expect(describeAiMove(INFO, { attack: 'none', defense: 'none' })).toBeNull()
  })

  it('做成 / 占了', () => {
    expect(describeAiMove(INFO, { attack: 'openThree', defense: 'none' })).toBe('这一手做成了活三。')
    expect(describeAiMove(INFO, { attack: 'none', defense: 'four' })).toBe('这一手占了你在这里本能做成冲四的点。')
    expect(describeAiMove(INFO, { attack: 'openThree', defense: 'four' })).toBe(
      '这一手做成了活三，也占了你在这里本能做成冲四的点。',
    )
  })

  it('进攻成五：「AI 在 坐标 连成五子。」，坐标取 info.move', () => {
    const info = { ...INFO, move: { x: 0, y: 1 } }
    expect(describeAiMove(info, { attack: 'five', defense: 'none' })).toBe('AI 在 A14 连成五子。')
    expect(describeAiMove(info, { attack: 'five', defense: 'five' })).toBe('AI 在 A14 连成五子。')
  })

  it('只有防守成五时仍是「占了…」', () => {
    expect(describeAiMove(INFO, { attack: 'none', defense: 'five' })).toBe(
      '这一手占了你在这里本能连成五子的点。',
    )
  })
})

// JSX 里一段文字写成几行，换行会被折成一个半角空格：「置换表与 杀手着法」「层数—— 时间预算」。
describe('AiPanel —— 技术详情里的说明没有多余的空格', () => {
  it('说明段落读起来是连着的', () => {
    const { container } = setup({ info: INFO })
    openInfo()

    expect(container.textContent).toContain('置换表与杀手着法')
    expect(container.textContent).toContain('层数——时间预算')
  })
})
