import { renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/*
 * 「首屏挂过没有」是模块级的状态：每条用例重新载入模块，各自从「还没有任何一页挂载过」开始。
 */
async function load() {
  vi.resetModules()
  return (await import('./usePageEnter')).usePageEnter
}

describe('usePageEnter —— 站内换页才淡入', () => {
  let usePageEnter: Awaited<ReturnType<typeof load>>

  beforeEach(async () => {
    usePageEnter = await load()
  })

  it('首屏那一页不带动效类；之后挂载的每一页都带', () => {
    const first = renderHook(() => usePageEnter())
    expect(first.result.current).toBeUndefined()

    const second = renderHook(() => usePageEnter())
    expect(second.result.current).toBe('motion-page-in')
  })

  it('类名在挂载时定一次：首屏那一页重渲染也不会补播', () => {
    const first = renderHook(() => usePageEnter())
    renderHook(() => usePageEnter())
    first.rerender()
    expect(first.result.current).toBeUndefined()
  })

  it('载入占位不算一页：它自己不淡入，紧跟着的真页面仍按首屏算', () => {
    const placeholder = renderHook(() => usePageEnter(true))
    expect(placeholder.result.current).toBeUndefined()

    const real = renderHook(() => usePageEnter())
    expect(real.result.current).toBeUndefined()

    // 真页面挂过之后才算数；这之后再出现的占位照样不淡入
    expect(renderHook(() => usePageEnter()).result.current).toBe('motion-page-in')
    expect(renderHook(() => usePageEnter(true)).result.current).toBeUndefined()
  })
})
