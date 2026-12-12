import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useInView } from './useInView'

function Probe({ enabled = true }: { enabled?: boolean }) {
  const seen = useInView('target', enabled)
  return (
    <>
      <div id="target" />
      <output>{seen ? '可见' : '不可见'}</output>
    </>
  )
}

type Entry = { isIntersecting: boolean; intersectionRatio: number }
type Callback = (entries: Entry[]) => void

describe('useInView', () => {
  const original = globalThis.IntersectionObserver
  let callbacks: Callback[]
  let disconnected: number

  beforeEach(() => {
    callbacks = []
    disconnected = 0
    class Fake {
      constructor(callback: Callback) {
        callbacks.push(callback)
      }
      observe() {}
      disconnect() {
        disconnected += 1
      }
    }
    globalThis.IntersectionObserver = Fake as unknown as typeof IntersectionObserver
  })
  afterEach(() => {
    globalThis.IntersectionObserver = original
  })

  it('露出过半才算可见；不到一半或移出就是不可见', () => {
    render(<Probe />)
    expect(screen.getByText('不可见')).toBeInTheDocument()

    act(() => callbacks[0]!([{ isIntersecting: true, intersectionRatio: 0.5 }]))
    expect(screen.getByText('可见')).toBeInTheDocument()

    act(() => callbacks[0]!([{ isIntersecting: true, intersectionRatio: 0.49 }]))
    expect(screen.getByText('不可见')).toBeInTheDocument()
  })

  it('没有 IntersectionObserver：一直是不可见，不抛错', () => {
    // @ts-expect-error 模拟环境里没有这个全局
    delete globalThis.IntersectionObserver
    render(<Probe />)

    expect(screen.getByText('不可见')).toBeInTheDocument()
  })

  it('enabled 为假时不观察；卸载时断开', () => {
    const off = render(<Probe enabled={false} />)
    expect(callbacks).toHaveLength(0)
    off.unmount()

    const on = render(<Probe />)
    expect(callbacks).toHaveLength(1)
    on.unmount()
    expect(disconnected).toBe(1)
  })
})
