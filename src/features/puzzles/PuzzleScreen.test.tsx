import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { EMPTY_PROGRESS } from '../../persist/progress'
import { useLearnStore } from '../../store/learnStore'
import { useNavigationStore } from '../../store/navigationStore'
import { PuzzleScreen } from './PuzzleScreen'

describe('PuzzleScreen —— 换题时重建', () => {
  // 「进入时是否已通过」是 `PuzzleView` 挂载时取的快照：换题不重建就会串到下一题。
  it('从一道已通过的题点「下一题」，新题做对后说的是「第一次做对」', async () => {
    useLearnStore.setState({
      progress: { ...EMPTY_PROGRESS, solvedPuzzles: ['win-h'] },
      loaded: true,
    })
    useNavigationStore.getState().navigate({ page: 'puzzles', puzzle: 'win-h' }, { replace: true })
    render(<PuzzleScreen />)
    expect(screen.getByText('这一题已经通过。')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '下一题 →' }))
    expect(screen.getByRole('heading', { level: 1, name: '斜向补满' })).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('intersection-7-6'))

    expect(await screen.findByText('第一次做对这道题。')).toBeInTheDocument()
    expect(screen.queryByText('这一题已经通过。')).not.toBeInTheDocument()
  })
})
