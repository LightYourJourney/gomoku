import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Practice } from '../../learn/types'
import { formatPoint } from '../../lib/coords'
import { PracticeBoard } from './PracticeBoard'

/** 黑棋四连横排，两端都能成五——故意留两个解，好验证「判定看棋谱不看坐标」。 */
const WIN_IN_ONE: Practice = {
  prompt: '补上一点，连成五子。',
  board: {
    lines: [
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '....W..........',
      '.....BBBB......',
      '....W..........',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
    ],
  },
  player: 1,
  goal: { kind: 'win' },
  hints: ['看这一排的两头。', '两端都能成五。'],
  solution: '在四子的任意一端补子，连成五子。',
}

function setup(overrides: Partial<Practice> = {}) {
  const onSolved = vi.fn()
  const practice = { ...WIN_IN_ONE, ...overrides }

  return { onSolved, ...render(<PracticeBoard practice={practice} onSolved={onSolved} />) }
}

const play = (x: number, y: number): void => {
  fireEvent.click(screen.getByTestId(`intersection-${x}-${y}`))
}

describe('PracticeBoard —— 判定', () => {
  it('走对了给出通过反馈与解法说明', () => {
    const { onSolved } = setup()

    play(4, 7)

    const feedback = screen.getByTestId('feedback')
    expect(feedback).toHaveAttribute('data-ok', 'true')
    expect(feedback).toHaveTextContent(WIN_IN_ONE.solution)
    expect(onSolved).toHaveBeenCalledTimes(1)
  })

  it('两端都能成五时，两边都算对', () => {
    // 判定是局面谓词而不是答案表，多解是自然结果。
    const { onSolved } = setup()

    play(9, 7)

    expect(screen.getByTestId('feedback')).toHaveAttribute('data-ok', 'true')
    expect(onSolved).toHaveBeenCalledTimes(1)
  })

  it('走错了给出理由，并在那一手的位置打上标记', () => {
    const { onSolved } = setup()

    play(10, 10)

    const feedback = screen.getByTestId('feedback')
    expect(feedback).toHaveAttribute('data-ok', 'false')
    expect(feedback.textContent!.length).toBeGreaterThan(6)
    expect(screen.getByTestId('board-mark-10-10')).toHaveAttribute('data-tone', 'bad')
    expect(onSolved).not.toHaveBeenCalled()
  })

  it('走错之后锁盘：再点别的交叉点不会有反应', () => {
    const { onSolved } = setup()

    play(10, 10)
    play(4, 7)

    expect(screen.getByTestId('feedback')).toHaveAttribute('data-ok', 'false')
    expect(onSolved).not.toHaveBeenCalled()
  })

  it('点「重试」清掉反馈与标记，可以重新走', () => {
    const { onSolved } = setup()

    play(10, 10)
    fireEvent.click(screen.getByRole('button', { name: '重试' }))

    expect(screen.queryByTestId('feedback')).not.toBeInTheDocument()
    expect(screen.queryByTestId('board-mark-10-10')).not.toBeInTheDocument()

    play(4, 7)
    expect(onSolved).toHaveBeenCalledTimes(1)
  })

  it('走对之后不再允许落子，也不显示重试', () => {
    setup()

    play(4, 7)

    expect(screen.queryByRole('button', { name: '重试' })).not.toBeInTheDocument()
    play(9, 7)
    expect(screen.getByTestId('feedback')).toHaveAttribute('data-ok', 'true')
  })
})

describe('PracticeBoard —— 三级提示', () => {
  it('没点之前不显示提示', () => {
    setup()

    expect(screen.queryByTestId('hint')).not.toBeInTheDocument()
  })

  it('第一级给题目自带的点拨', () => {
    setup()

    fireEvent.click(screen.getByRole('button', { name: '要提示' }))

    expect(screen.getByTestId('hint')).toHaveTextContent(WIN_IN_ONE.hints[0]!)
    expect(screen.queryByTestId(/^board-mark-/)).not.toBeInTheDocument()
  })

  it('第二级给更具体的点拨，仍然不出坐标', () => {
    setup()

    fireEvent.click(screen.getByRole('button', { name: '要提示' }))
    fireEvent.click(screen.getByRole('button', { name: /再具体一点/ }))

    expect(screen.getByTestId('hint')).toHaveTextContent(WIN_IN_ONE.hints[1]!)
    expect(screen.queryByTestId(/^board-mark-/)).not.toBeInTheDocument()
  })

  it('第三级才在棋盘上标出点位，并且之后再点也没用了', () => {
    setup()

    const hintButton = () => screen.getByRole('button', { name: /提示|再具体一点/ })
    fireEvent.click(hintButton())
    fireEvent.click(hintButton())
    fireEvent.click(hintButton())

    // 点位由引擎算出，不写死在题目里
    const marks = screen.getAllByTestId(/^board-mark-/)
    expect(marks).toHaveLength(1)
    expect(['board-mark-4-7', 'board-mark-9-7']).toContainEqual(
      marks[0]!.getAttribute('data-testid'),
    )
    expect(hintButton()).toBeDisabled()
  })

  // 棋盘上的「解」标记是 `aria-hidden`，格子名里也没有它：读屏只能从提示文字里拿坐标。
  it('第三级提示的文字里带解法点坐标（只给读屏），与棋盘上的标记是同一点', () => {
    setup()

    const hintButton = screen.getByTestId('ask-hint')
    fireEvent.click(hintButton)
    fireEvent.click(hintButton)
    expect(screen.getByTestId('hint')).not.toHaveTextContent('解法点')
    fireEvent.click(hintButton)

    const [x, y] = screen
      .getByTestId(/^board-mark-/)
      .getAttribute('data-testid')!
      .replace('board-mark-', '')
      .split('-')
      .map(Number)
    const spoken = screen.getByText(`解法点：${formatPoint({ x: x!, y: y! })}。`)
    expect(spoken).toHaveClass('sr-only')
    expect(screen.getByTestId('hint')).toContainElement(spoken)
  })

  /*
   * 第三级提示之后按钮原生 `disabled`，而按下去的那一刻它正握着焦点——
   * 真浏览器会把焦点丢到 body，键盘用户得从页面开头重新 Tab。
   * 用 `useFocusHandoff` 把焦点交给刚展开的提示文字（jsdom 里禁用按钮仍是
   * activeElement，所以断言落点，而不只是「不是 body」）。
   */
  it('提示用满三级、按钮自我禁用后，焦点交给提示文字', () => {
    setup()

    const hintButton = screen.getByTestId('ask-hint')
    hintButton.focus()
    fireEvent.click(hintButton)
    fireEvent.click(hintButton)
    fireEvent.click(hintButton)

    expect(hintButton).toBeDisabled()
    expect(document.activeElement).not.toBe(document.body)
    expect(document.activeElement).toBe(screen.getByTestId('hint'))
  })

  /*
   * 判错之后棋盘锁住（`interactive=false`），提示文字却还说「走上去试试」——
   * 文字与状态对不上，玩家会以为棋盘没响应。锁盘时改说「先点重试」。
   */
  it('判错锁盘后第三级说明改口，重试之后恢复', () => {
    setup()

    const hintButton = () => screen.getByRole('button', { name: /提示|再具体一点/ })
    fireEvent.click(hintButton())
    fireEvent.click(hintButton())
    fireEvent.click(hintButton())

    play(0, 0)

    expect(screen.getByText('棋盘上标出了一种解法，先点「重试」再走。')).toBeInTheDocument()
    expect(screen.queryByText('棋盘上标出了一种解法，走上去试试。')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    expect(screen.getByText('棋盘上标出了一种解法，走上去试试。')).toBeInTheDocument()
  })

  /*
    第三级那句说明是**所有题共用的固定文案**，所以它只能说对每道题都成立的话。
    原先写着「判定看的是棋型，别的走法同样算对」：23 题里 14 题只有一个正确点，
    算杀题（forcedWin）判的是能不能算出杀、不是棋型——对多数题这是假话。
  */
  it('第三级的说明只说对每道题都成立的话：不许诺「别的走法同样算对」', () => {
    setup()

    const hintButton = () => screen.getByRole('button', { name: /提示|再具体一点/ })
    fireEvent.click(hintButton())
    fireEvent.click(hintButton())
    fireEvent.click(hintButton())

    expect(screen.getByText('棋盘上标出了一种解法，走上去试试。')).toBeInTheDocument()
    expect(screen.queryByText(/别的走法|判定看的是棋型/)).not.toBeInTheDocument()
  })

  /**
   * **无解的题，第三级也不能说「棋盘上标出了」。**
   *
   * 那种情况下 `solveMove` 返回 null，棋盘上一个标记都没有——这句话若只按
   * **提示级数**显示，又成了「文字在一处、标记在另一处」，正是本阶段在修的那类毛病
   * （两轴审查指出：当时的条件确实只看级数）。现在它绑在 `solution` 上，
   * 与标记用的是同一个变量。
   *
   * 题库自检（`content.test.ts`）钉住 15 道题都有解，所以这条路径今天不可达；
   * 但**内容可以增删**，而「不可达所以不管」的缺口本仓吃过好几次
   * （`no_move`、`resolveNext` 的优先分支都是同类）。
   */
  it('题目无解时，第三级也不说「棋盘上标出了」', () => {
    setup({
      // 黑棋只有三个孤子，连四连都没有 —— 任何一手都成不了五，`solveMove` 返回 null
      board: {
        lines: [
          '...............',
          '...............',
          '...............',
          '...............',
          '...............',
          '...............',
          '...............',
          '...B.B.B.......',
          '...............',
          '...............',
          '...............',
          '...............',
          '...............',
          '...............',
          '...............',
        ],
      },
      goal: { kind: 'win' },
    })

    const hintButton = () => screen.getByRole('button', { name: /提示|再具体一点/ })
    fireEvent.click(hintButton())
    fireEvent.click(hintButton())
    fireEvent.click(hintButton())

    expect(screen.queryByText(/棋盘上标出了/)).not.toBeInTheDocument()
    expect(screen.queryAllByTestId(/^board-mark-/)).toHaveLength(0)
  })

  it('标出点位不等于替玩家通关', () => {
    const { onSolved } = setup()

    const hintButton = () => screen.getByRole('button', { name: /提示|再具体一点/ })
    fireEvent.click(hintButton())
    fireEvent.click(hintButton())
    fireEvent.click(hintButton())

    expect(onSolved).not.toHaveBeenCalled()
    expect(screen.queryByTestId('feedback')).not.toBeInTheDocument()
  })
})

/**
 * 另一道题：黑棋在**竖线**上四连（x=7、y=3..6），成五点是 (7,2) 与 (7,7)。
 * 与 `WIN_IN_ONE` 的成五点完全不重合，而且 (7,7) 在 `WIN_IN_ONE` 的盘面上
 * 是一颗**已有的黑子**——两道题互换时不会互相蒙对。
 */
const VERTICAL_FOUR: Practice = {
  prompt: '竖线上补满五子。',
  board: {
    lines: [
      '...............',
      '...............',
      '...............',
      '.......B.......',
      '.......B.......',
      '.......B.......',
      '.......B.......',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
    ],
  },
  player: 1,
  goal: { kind: 'win' },
  hints: ['看这一列。', '上方那一格。'],
  solution: '在四子的任意一端补子。',
}

/**
 * 换题时**组件自己**必须复位，不能把正确性寄托在调用方换 `key` 上。
 *
 * 两个生产调用点（`LessonView` / `PuzzleScreen`）目前都靠 `key` 强制重建，
 * 所以这条路径在生产里走不到——但那是调用方的写法，不是组件的保证。
 * 这里直接用新 `practice` 重渲染（**不换 key**）来走通它。
 */
describe('PracticeBoard —— 换题时复位', () => {
  it('换题清掉上一题的判定结果', () => {
    const onSolved = vi.fn()
    const { rerender } = render(<PracticeBoard practice={WIN_IN_ONE} onSolved={onSolved} />)

    play(0, 0) // 在上一题上做错一次，制造一条反馈
    expect(screen.getByTestId('feedback')).toHaveAttribute('data-ok', 'false')

    rerender(<PracticeBoard practice={VERTICAL_FOUR} onSolved={onSolved} />)

    expect(screen.queryByTestId('feedback')).not.toBeInTheDocument()
  })

  it('换题清掉上一题的提示级数', () => {
    const onSolved = vi.fn()
    const { rerender } = render(<PracticeBoard practice={WIN_IN_ONE} onSolved={onSolved} />)

    fireEvent.click(screen.getByRole('button', { name: /要提示/ }))
    expect(screen.getByTestId('hint')).toBeInTheDocument()

    rerender(<PracticeBoard practice={VERTICAL_FOUR} onSolved={onSolved} />)

    expect(screen.queryByTestId('hint')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /要提示/ })).toBeInTheDocument()
  })

  it('上一题做对之后换题，新题做对仍然会回调 onSolved', () => {
    const onSolved = vi.fn()
    const { rerender } = render(<PracticeBoard practice={WIN_IN_ONE} onSolved={onSolved} />)

    play(4, 7) // 上一题的成五点之一
    expect(onSolved).toHaveBeenCalledTimes(1)

    rerender(<PracticeBoard practice={VERTICAL_FOUR} onSolved={onSolved} />)
    play(7, 7) // 新题的成五点之一

    // `reported` 这道闸门如果没被复位，这里会停在 1——新题做对了却不上报
    expect(onSolved).toHaveBeenCalledTimes(2)
  })
})

/**
 * F-UI-12：判题标记必须带**含义明确的符号**。
 *
 * 此前它只给 `tone` 不给 `label`，`Board` 于是走 `String(index + 1)` 的兜底——
 * 棋盘上出现一个写着「**1**」、含义不明的红/绿圆。
 * 那个兜底是给回放编号用的（那里的序号就是含义），判题反馈不该搭便车。
 */
describe('PracticeBoard —— 判题标记（F-UI-12）', () => {
  it('走对了写「对」，不是一个含义不明的序号', () => {
    setup()

    play(4, 7) // 四连的左端，成五

    const mark = screen.getByTestId('board-mark-4-7')
    expect(mark).toHaveTextContent('对')
    expect(mark).toHaveAttribute('data-tone', 'good')
    expect(mark).not.toHaveTextContent('1')
  })

  it('走错了写「错」', () => {
    setup()

    play(0, 0) // 离四连十万八千里

    const marks = screen.getAllByTestId(/^board-mark-/)
    expect(marks).toHaveLength(1)
    expect(marks[0]).toHaveTextContent('错')
    expect(marks[0]).toHaveAttribute('data-tone', 'bad')
  })

  /**
   * **判错之后「解」不许跟着消失。**
   *
   * 原先写成 `else if`：一落子就撤掉解法标记，而提示面板上还写着
   * 「棋盘上标出了其中一种解法」——文字在一处、标记在另一处。
   * 这条钉的就是那个一致性（任务书 §六）。
   */
  it('用满三级提示之后走错：解法标记仍然在棋盘上', () => {
    setup()

    const hintButton = () => screen.getByRole('button', { name: /提示|再具体一点/ })
    fireEvent.click(hintButton())
    fireEvent.click(hintButton())
    fireEvent.click(hintButton())

    const solutionId = screen.getAllByTestId(/^board-mark-/)[0]!.getAttribute('data-testid')!

    play(0, 0) // 走一个跟解法无关的地方

    expect(screen.getByTestId('board-mark-0-0')).toHaveTextContent('错')
    expect(screen.getByTestId(solutionId)).toHaveTextContent('解')
    expect(screen.getAllByTestId(/^board-mark-/)).toHaveLength(2)
  })

  /**
   * **满级提示之后走「另一头」**——`win-h` 两端都能成五，这是最常见的走法之一。
   *
   * 这一条是两轴审查指出的：标记那侧判的是「有解 **且** 还没判对」，文案那侧
   * 曾经只看前半句。于是走另一头判对之后，棋盘上只剩「对」，而面板还写着
   * 「棋盘上标出了其中一种解法」——**棋盘上没有那个标记**。
   * 两处现在共用 `solutionMark` 一个值，这条钉的就是它们不许再分叉。
   */
  it('满级提示之后走另一头：判对，而且那句「标出了」跟着消失', () => {
    setup()

    const hintButton = () => screen.getByRole('button', { name: /提示|再具体一点/ })
    fireEvent.click(hintButton())
    fireEvent.click(hintButton())
    fireEvent.click(hintButton())

    // 提示标出的是两端之一；**故意走另一头**（这一题两端都能成五）
    const marked = screen.getAllByTestId(/^board-mark-/)[0]!.getAttribute('data-testid')!
    const other = marked === 'board-mark-4-7' ? 'board-mark-9-7' : 'board-mark-4-7'
    const [, x, y] = /board-mark-(\d+)-(\d+)/.exec(other)!
    play(Number(x), Number(y))

    expect(screen.getByTestId('feedback')).toHaveAttribute('data-ok', 'true')

    const marks = screen.getAllByTestId(/^board-mark-/)
    expect(marks).toHaveLength(1)
    expect(marks[0]).toHaveTextContent('对')

    expect(screen.queryByText(/棋盘上标出了/)).not.toBeInTheDocument()
  })

  it('走对了就只剩「对」——那时解法点与落子点是同一个，两个标记只会叠在一起', () => {
    setup()

    const hintButton = () => screen.getByRole('button', { name: /提示|再具体一点/ })
    fireEvent.click(hintButton())
    fireEvent.click(hintButton())
    fireEvent.click(hintButton())

    const solutionId = screen.getAllByTestId(/^board-mark-/)[0]!.getAttribute('data-testid')!
    const [, x, y] = /board-mark-(\d+)-(\d+)/.exec(solutionId)!
    play(Number(x), Number(y))

    const marks = screen.getAllByTestId(/^board-mark-/)
    expect(marks).toHaveLength(1)
    expect(marks[0]).toHaveTextContent('对')
  })
})

/** 黑棋活三补一端成活四：强制取胜题，判题要跑算杀，可以用假时钟逼它超时。 */
const FORCED_WIN: Practice = {
  prompt: '找出强制取胜的第一手。',
  board: {
    lines: [
      '...............',
      '...............',
      '...............',
      '...............',
      '...BBB.........',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
    ],
  },
  player: 1,
  goal: { kind: 'forcedWin', maxPlies: 5 },
  hints: ['活三补一端。', '补成活四。'],
  solution: '补成活四，对手堵不过来。',
}

/**
 * 判题超时是「**未定**」，不是「错」。
 *
 * 判定器在预算用光时说的是「没法确认对错」；界面若仍打「错」标记、用 bad 色调，
 * 等于替它下了一个它没下的结论。
 */
describe('PracticeBoard —— 判题超时', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('超时：棋盘不写「错」、反馈条不说「还不对」也不用 bad 色调，仍可重试', () => {
    // 每读一次时钟就前进 1e6 毫秒：判题一开始的截止时间（+2000ms）随即越过。
    // 不按调用序号硬编码，React 自己读时钟也不会打乱它。
    let tick = 0
    vi.spyOn(Date, 'now').mockImplementation(() => (tick += 1e6))
    const onSolved = vi.fn()
    render(<PracticeBoard practice={FORCED_WIN} onSolved={onSolved} />)

    play(2, 4)

    const feedback = screen.getByTestId('feedback')
    expect(feedback).toHaveAttribute('data-ok', 'false')
    expect(feedback).toHaveAttribute('data-inconclusive', 'true')
    expect(feedback).toHaveTextContent(/没算完|超时/)
    expect(feedback).not.toHaveTextContent('还不对')
    expect(feedback.className).not.toMatch(/danger/)

    const mark = screen.getByTestId('board-mark-2-4')
    expect(mark).not.toHaveAttribute('data-tone', 'bad')
    expect(mark).not.toHaveTextContent('错')
    expect(mark).toHaveTextContent('?')

    expect(onSolved).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    expect(screen.queryByTestId('feedback')).not.toBeInTheDocument()
  })

  it('普通判错不带「未定」标记', () => {
    setup()

    play(10, 10)

    expect(screen.getByTestId('feedback')).not.toHaveAttribute('data-inconclusive')
  })
})

/**
 * live region 必须**先于内容**存在。
 *
 * `role="status"` 若随反馈条一起挂载，部分读屏软件不会播报第一次的判题结果——
 * 它们只监听已经在树里的 live region 的**变化**。
 */
describe('PracticeBoard —— 反馈的播报区', () => {
  it('还没落子时 status 区域已经在，而且是空的；判题之后反馈出现在它里面', () => {
    setup()

    const region = screen.getByRole('status')
    expect(region).toBeEmptyDOMElement()

    play(10, 10)

    expect(screen.getByRole('status')).toBe(region)
    expect(region).toContainElement(screen.getByTestId('feedback'))
  })

  it('重试之后播报区仍在，只是清空', () => {
    setup()

    play(10, 10)
    fireEvent.click(screen.getByRole('button', { name: '重试' }))

    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })
})

/**
 * 键盘判题之后棋盘变只读，原先拿着焦点的那一格不再可聚焦——焦点掉到 body，
 * 键盘用户得从页面开头重新 Tab。判题后把焦点接到反馈条上。
 */
describe('PracticeBoard —— 键盘判题后的焦点', () => {
  it('回车落子判错后，焦点落在反馈条上', () => {
    setup()

    const cell = screen.getByTestId('intersection-10-10')
    cell.focus()
    fireEvent.keyDown(cell, { key: 'Enter' })

    expect(screen.getByTestId('feedback')).toHaveAttribute('data-ok', 'false')
    expect(document.activeElement).toBe(screen.getByTestId('feedback'))
  })

  it('回车落子判对后，焦点同样落在反馈条上', () => {
    setup()

    const cell = screen.getByTestId('intersection-4-7')
    cell.focus()
    fireEvent.keyDown(cell, { key: 'Enter' })

    expect(screen.getByTestId('feedback')).toHaveAttribute('data-ok', 'true')
    expect(document.activeElement).toBe(screen.getByTestId('feedback'))
  })

  it('焦点已经在别的控件上时不抢', () => {
    setup()

    const hint = screen.getByTestId('ask-hint')
    hint.focus()
    play(10, 10)

    expect(document.activeElement).toBe(hint)
  })

  it('判错后点「重试」按钮卸载，焦点交接给题面而不是掉到 body', () => {
    setup()

    play(10, 10)
    const retryBtn = screen.getByRole('button', { name: '重试' })
    retryBtn.focus()
    fireEvent.click(retryBtn)

    expect(screen.queryByRole('button', { name: '重试' })).not.toBeInTheDocument()
    expect(document.activeElement).not.toBe(document.body)
  })
})
