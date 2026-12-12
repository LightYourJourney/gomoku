import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ResultDialog, type ResultDialogProps } from './ResultDialog'
import type { GameStatusDescriptor } from './StatusPill'

const WIN: GameStatusDescriptor = { label: '黑棋获胜', player: 1, tone: 'result' }

function renderDialog(saveState: 'idle' | 'saving' | 'saved' | 'session' | 'failed' | 'absent') {
  return render(
    <ResultDialog
      open
      status={WIN}
      moves={9}
      saveState={saveState}
      onRestart={vi.fn()}
      onClose={vi.fn()}
    />,
  )
}

describe('ResultDialog 的棋谱保存提示', () => {
  it('保存中显示进行时文案', () => {
    renderDialog('saving')
    expect(screen.getByText(/正在存入棋谱库/)).toBeInTheDocument()
  })

  it('存上了如实说已存入', () => {
    renderDialog('saved')
    expect(screen.getByText(/这局已存入棋谱库/)).toBeInTheDocument()
  })

  /*
   * 只存进内存兜底时，说「已存入本次会话」还不够：玩家会以为存住了。要带上寿命——刷新就没了。
   * 「已存入本次会话」这七个字不能动：界面探针 bench/ui.probe.mjs 用它等状态。
   * 文案长度由 e2e/battle.spec.ts 在六档视口量弹窗是否遮住获胜子，这里只管内容。
   */
  it('只存进本次会话时说清「刷新后会丢失」，且保留探针等待的那七个字', () => {
    renderDialog('session')
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveTextContent('已存入本次会话')
    expect(dialog).toHaveTextContent('刷新后会丢失')
  })

  it('没存上如实说失败，不假装成功', () => {
    renderDialog('failed')
    expect(screen.getByText(/没能保存这局/)).toBeInTheDocument()
  })

  it('恢复出的终局确认不在库里时明说，不沉默', () => {
    renderDialog('absent')
    expect(screen.getByText(/这局不在棋谱库/)).toBeInTheDocument()
  })

  it('没有入库动作时不显示任何保存文案', () => {
    renderDialog('idle')
    expect(screen.queryByText(/棋谱库/)).not.toBeInTheDocument()
    expect(screen.queryByText(/没能保存/)).not.toBeInTheDocument()
  })
})

/*
 * 2026-12-01 审查（所有者裁定修）：弹窗打开时存档状态多半是「正在存入…」，之后变成
 * 「已存入本次会话，刷新后会丢失」或「没能保存」——弹窗正文不是 live region，读屏听不到
 * 这句丢失提醒。弹窗里加一个常驻的 status 节点，只念**打开之后**才落定的结果。
 */
describe('ResultDialog 的存档结果播报', () => {
  function dialog(saveState: 'idle' | 'saving' | 'saved' | 'session' | 'failed' | 'absent') {
    return <ResultDialog open status={WIN} moves={9} saveState={saveState} onRestart={vi.fn()} onClose={vi.fn()} />
  }

  it('打开后才落定的结果念出来；节点常驻，不跟着结果重新挂载', () => {
    const { rerender } = render(dialog('saving'))
    const status = screen.getByRole('status')
    expect(status).toBeEmptyDOMElement()

    rerender(dialog('session'))
    expect(screen.getByRole('status')).toBe(status)
    expect(status).toHaveTextContent('只存进了本次会话，刷新后会丢失')
    // 与正文那句不逐字相同：按文字找「已存入本次会话」的探针与测试只会找到看得见的那一处
    expect(screen.getAllByText(/已存入本次会话/)).toHaveLength(1)

    rerender(dialog('failed'))
    expect(status).toHaveTextContent('这一局没有存上')
  })

  it('打开时已经落定的结果不重复念（弹窗描述里已经有）', () => {
    render(dialog('absent'))
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })

  // 第六次审查：恢复对局时弹窗先以 idle 打开，「这局在不在库里」的查询随后才落定——那时会念。
  it('从 idle 打开、随后查到不在棋谱库：念出来', () => {
    const { rerender } = render(dialog('idle'))
    rerender(dialog('absent'))
    expect(screen.getByRole('status')).toHaveTextContent('这一局不在棋谱库')
  })

  // 第六次审查：播报节点原先在正文里，`aria-describedby` 指向正文，描述把同一件事说两遍。
  it('播报节点不在弹窗描述里：描述只有正文那一句', () => {
    const { rerender } = render(dialog('saving'))
    rerender(dialog('session'))
    const description = screen.getByRole('dialog').getAttribute('aria-describedby')!
    const body = document.getElementById(description)!
    expect(body).not.toContainElement(screen.getByRole('status'))
    expect(body.textContent).not.toContain('存档结果')
  })
})

/*
 * 终局弹窗的「复盘这一局」（F3 / F15）：一屏只许一颗主按钮；次要在前、主操作在后。
 *
 * 弹窗常以 `saving`（棋谱还在入库）打开、存完才拿到入库编号。按钮若等拿到编号才冒出来，
 * 主按钮会在手指下换位——所以有可能复盘（`pending`）就从一开始渲染，存完才启用。
 */
describe('ResultDialog 的复盘按钮', () => {
  type Review = ResultDialogProps['review']
  const READY = (onReview: () => void = vi.fn()): Review => ({ state: 'ready', onReview })

  function dialogOf(props: { review?: Review; reviewPrimary?: boolean; onRestart?: () => void }) {
    return (
      <ResultDialog
        open
        status={WIN}
        moves={9}
        saveState="saved"
        onRestart={props.onRestart ?? vi.fn()}
        onClose={vi.fn()}
        review={props.review}
        reviewPrimary={props.reviewPrimary}
      />
    )
  }
  const withReview = (props: Parameters<typeof dialogOf>[0]) => render(dialogOf(props))
  // 主按钮 = 带 `bg-accent` 这一整个类名（次要按钮的 `aria-pressed:bg-accent-soft` 不算）
  const isPrimary = (el: HTMLElement) => el.className.split(' ').includes('bg-accent')
  const footerButtons = () => within(screen.getByRole('dialog')).getAllByRole('button')

  it('没传 review：只有两颗按钮，「再来一局」是主按钮', () => {
    withReview({})
    expect(footerButtons().map((b) => b.textContent)).toEqual(['看看棋盘', '再来一局'])
    expect(screen.queryByRole('button', { name: '复盘这一局' })).not.toBeInTheDocument()
    expect(isPrimary(screen.getByRole('button', { name: '再来一局' }))).toBe(true)
  })

  it('ready：多一颗可用的「复盘这一局」，点它调 onReview；「再来一局」仍是主按钮', async () => {
    const onReview = vi.fn()
    withReview({ review: READY(onReview) })
    expect(footerButtons().map((b) => b.textContent)).toEqual(['看看棋盘', '复盘这一局', '再来一局'])

    const restart = screen.getByRole('button', { name: '再来一局' })
    const review = screen.getByRole('button', { name: '复盘这一局' })
    expect(review).toBeEnabled()
    expect(isPrimary(restart)).toBe(true)
    expect(isPrimary(review)).toBe(false)
    await userEvent.click(review)
    expect(onReview).toHaveBeenCalledTimes(1)
  })

  it('pending：按钮从一开始就在，但禁用；点它什么也不发生', async () => {
    const onRestart = vi.fn()
    withReview({ review: { state: 'pending' }, onRestart })

    const review = screen.getByRole('button', { name: '复盘这一局' })
    expect(review).toBeDisabled()
    expect(footerButtons().map((b) => b.textContent)).toEqual(['看看棋盘', '复盘这一局', '再来一局'])
    await userEvent.click(review)
    expect(onRestart).not.toHaveBeenCalled()
  })

  it('reviewPrimary：复盘是主按钮、再来一局退成常规，主操作仍排在最后——pending 时也是', () => {
    const { rerender } = withReview({ review: { state: 'pending' }, reviewPrimary: true })
    expect(footerButtons().map((b) => b.textContent)).toEqual(['看看棋盘', '再来一局', '复盘这一局'])
    expect(isPrimary(screen.getByRole('button', { name: '复盘这一局' }))).toBe(true)
    expect(isPrimary(screen.getByRole('button', { name: '再来一局' }))).toBe(false)

    // 存完之后主次不变：它不随存档状态换位
    rerender(dialogOf({ review: READY(), reviewPrimary: true }))
    expect(footerButtons().map((b) => b.textContent)).toEqual(['看看棋盘', '再来一局', '复盘这一局'])
    expect(isPrimary(screen.getByRole('button', { name: '复盘这一局' }))).toBe(true)
  })

  it('一屏只有一颗主按钮', () => {
    withReview({ review: READY(), reviewPrimary: true })
    expect(footerButtons().filter(isPrimary)).toHaveLength(1)
  })

  it('没传 review 时 reviewPrimary 不生效（没有复盘就谈不上主次）', () => {
    withReview({ reviewPrimary: true })
    expect(isPrimary(screen.getByRole('button', { name: '再来一局' }))).toBe(true)
  })

  it('点「再来一局」仍调 onRestart', async () => {
    const onRestart = vi.fn()
    withReview({ review: READY(), reviewPrimary: true, onRestart })
    await userEvent.click(screen.getByRole('button', { name: '再来一局' }))
    expect(onRestart).toHaveBeenCalledTimes(1)
  })

  /*
   * 状态变化时不重新挂载：手指（或键盘焦点）正落在某颗按钮上，它被卸载重建，
   * 焦点就掉到 `<body>`。fragment ↔ div 的切换、按钮顺序的重排都会重建节点。
   */
  describe('状态变化时按钮不重新挂载、焦点不丢', () => {
    it('pending → ready：三颗按钮是同一批节点，复盘键启用，焦点还在原处', () => {
      const { rerender } = withReview({ review: { state: 'pending' } })
      const [close, review, restart] = footerButtons()
      restart!.focus()

      rerender(dialogOf({ review: READY() }))

      const after = footerButtons()
      expect(after[0]).toBe(close)
      expect(after[1]).toBe(review)
      expect(after[2]).toBe(restart)
      expect(review).toBeEnabled()
      expect(document.activeElement).toBe(restart)
    })

    it('pending → 没有（存失败 / 不在库里）：复盘键去掉，另两颗是同一批节点，焦点还在原处', () => {
      const { rerender } = withReview({ review: { state: 'pending' } })
      const [close, , restart] = footerButtons()
      close!.focus()

      rerender(dialogOf({}))

      expect(footerButtons().map((b) => b.textContent)).toEqual(['看看棋盘', '再来一局'])
      expect(footerButtons()[0]).toBe(close)
      expect(footerButtons()[1]).toBe(restart)
      expect(document.activeElement).toBe(close)
    })

    it('没有 → pending：只是多出一颗，原来两颗是同一批节点', () => {
      const { rerender } = withReview({})
      const [close, restart] = footerButtons()
      restart!.focus()

      rerender(dialogOf({ review: { state: 'pending' } }))

      expect(footerButtons().map((b) => b.textContent)).toEqual(['看看棋盘', '复盘这一局', '再来一局'])
      expect(footerButtons()[0]).toBe(close)
      expect(footerButtons()[2]).toBe(restart)
      expect(document.activeElement).toBe(restart)
    })
  })
})

describe('ResultDialog 的悔棋说明（F17）', () => {
  const NOTE = '想重下哪一步可以悔棋，再下完时棋谱库里这一局会换成新的结果。'

  /*
   * 说不说由调用方判（`undoNote`：有入库编号且悔得了棋），不再看存档状态：
   * 刷新恢复出的终局存档状态是 saved 但没有编号，悔棋重下会多出一条而不是替换，说「换成新的结果」是假话。
   */
  function renderWithNote(saveState: Parameters<typeof renderDialog>[0], undoNote?: boolean) {
    return render(
      <ResultDialog
        open
        status={WIN}
        moves={9}
        saveState={saveState}
        undoNote={undoNote}
        onRestart={vi.fn()}
        onClose={vi.fn()}
      />,
    )
  }

  it('调用方说成立（undoNote）：说一句悔棋会换掉这局的结果', () => {
    renderWithNote('saved', true)
    expect(screen.getByRole('dialog')).toHaveTextContent(NOTE)
  })

  it.each(['idle', 'saving', 'saved', 'session', 'failed', 'absent'] as const)(
    '没传 undoNote（存档 %s）：不显示',
    (state) => {
      renderWithNote(state)
      expect(screen.getByRole('dialog')).not.toHaveTextContent('想重下哪一步')
    },
  )
})
