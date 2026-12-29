import { act, fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { EMPTY_PROGRESS, indexedDbProgress } from '../../persist/progress'
import { useLearnStore } from '../../store/learnStore'
import { useGameStore } from '../../store/useGameStore'
import { BattleScreen } from './BattleScreen'

it('冷启动还没读到上次的课程，已在棋盘落子：继续对战，刷新也不会跳回旧课', async () => {
  const stored = { ...EMPTY_PROGRESS, lastView: 'learn', lastVisited: { kind: 'lesson', id: 'rules' } } as const
  let release!: () => void
  const gate = new Promise<void>((resolve) => { release = resolve })
  vi.spyOn(indexedDbProgress, 'load').mockImplementationOnce(() => gate.then(() => stored))
  let saved = 'learn'
  vi.spyOn(indexedDbProgress, 'saveStrict').mockImplementation(async (progress) => {
    saved = progress.lastView
    return true
  })
  try {
    useGameStore.setState({ mode: 'pvp' })
    useLearnStore.getState().bootstrap()
    render(<BattleScreen />)
    fireEvent.click(screen.getByTestId('intersection-7-7'))
    expect(screen.getByTestId('stone-7-7')).toBeInTheDocument()
    await act(async () => {
      release()
      await gate
      await useLearnStore.getState().flush()
    })
    expect(window.location.pathname).toBe('/')
    expect(saved).toBe('battle')
  } finally {
    vi.restoreAllMocks()
  }
})
