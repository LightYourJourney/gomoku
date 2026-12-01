import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useGameStore } from '../../store/useGameStore'
import { useLearnStore } from '../../store/learnStore'
import { useSettingsStore } from '../../store/settingsStore'
import { AppHeader } from './AppHeader'
import { NoticeAnnouncer } from './NoticeAnnouncer'

/*
 * 2026-12-01 审查：学习进度失败的 alert 原先长在每一页的顶栏里，换页（以及复盘页列表 ↔ 棋谱）
 * 节点重建，读屏把同一句再念一遍。播报挪到页面之外，顶栏重建时它不动。
 */
describe('NoticeAnnouncer', () => {
  afterEach(() => {
    act(() => {
      useLearnStore.setState({ persistState: 'idle' })
      useSettingsStore.setState({ persistFailed: false })
      useGameStore.setState({ sessionError: null, sessionSaveFailed: false })
    })
  })

  // 第六次审查：对局存档的两条提示也挪到页面之外播报，回到对战页不再重念。
  it('对局存档没存上、上次对局没恢复：页面之外各一条 alert，平时没有', () => {
    const { container } = render(<NoticeAnnouncer />)
    expect(container).toBeEmptyDOMElement()

    act(() => useGameStore.setState({ sessionError: '存档损坏', sessionSaveFailed: true }))
    const alerts = screen.getAllByRole('alert')
    expect(alerts.map((node) => node.textContent)).toEqual([
      expect.stringContaining('上次对局没能恢复：存档损坏'),
      expect.stringContaining('当前对局没能自动保存'),
    ])
  })

  it('顶栏随换页重建时，播报节点是同一个，不重新插入', () => {
    useLearnStore.setState({ persistState: 'failed' })
    // 偏好的失败要真写一次失败才会置上（成功写入会把它清回 false）
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    try {
      useSettingsStore.getState().setTheme('dark')
    } finally {
      setItem.mockRestore()
    }
    expect(useSettingsStore.getState().persistFailed).toBe(true)
    const { rerender } = render(
      <>
        <NoticeAnnouncer />
        <AppHeader key="battle" />
      </>,
    )
    const alert = screen.getByRole('alert')
    const status = screen.getByRole('status')
    expect(alert).toHaveTextContent('学习进度未能保存')
    expect(status).toHaveTextContent('设置没能保存到浏览器')

    rerender(
      <>
        <NoticeAnnouncer />
        <AppHeader key="review" />
      </>,
    )

    expect(screen.getByRole('alert')).toBe(alert)
    expect(screen.getByRole('status')).toBe(status)
    // 页面上只有这一处播报：看得见的两条不自带 live region
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    expect(screen.getAllByRole('status')).toHaveLength(1)
  })

  it('重试进行中播报不撤，写成功才撤；没失败时什么也不渲染', () => {
    useLearnStore.setState({ persistState: 'failed' })
    const { container } = render(<NoticeAnnouncer />)
    const alert = screen.getByRole('alert')

    act(() => useLearnStore.setState({ persistState: 'retrying' }))
    expect(screen.getByRole('alert')).toBe(alert)

    act(() => useLearnStore.setState({ persistState: 'idle' }))
    expect(container).toBeEmptyDOMElement()
  })
})
