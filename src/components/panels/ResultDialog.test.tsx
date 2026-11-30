import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ResultDialog } from './ResultDialog'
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
