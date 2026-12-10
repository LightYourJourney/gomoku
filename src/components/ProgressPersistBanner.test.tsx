import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ProgressPersistBanner } from './ProgressPersistBanner'

describe('ProgressPersistBanner', () => {
  it('失败时显示错误条，重试按钮可点', () => {
    const retry = vi.fn()
    render(<ProgressPersistBanner failed onRetry={retry} />)
    expect(screen.getByTestId('progress-persist-error')).toHaveTextContent('学习进度未能保存')
    // 播报不在这里：提示条挂载、卸载都会触发 alert，原先随顶栏换页重建、每换一页念一遍；播报统一由 `NoticeAnnouncer` 念。
    expect(screen.queryByRole('alert')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    expect(retry).toHaveBeenCalledOnce()
  })

  it('未失败时不渲染', () => {
    const { container } = render(<ProgressPersistBanner failed={false} onRetry={vi.fn()} />)
    expect(container).toBeEmptyDOMElement()
  })
})
