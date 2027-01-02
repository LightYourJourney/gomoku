import { describe, expect, it, vi } from 'vitest'
import { applyTheme, resolveTheme } from './theme'

describe('resolveTheme', () => {
  it('跟随系统时取决于系统偏好', () => {
    expect(resolveTheme('system', true)).toBe('dark')
    expect(resolveTheme('system', false)).toBe('light')
  })

  it('显式指定时忽略系统偏好', () => {
    expect(resolveTheme('dark', false)).toBe('dark')
    expect(resolveTheme('light', true)).toBe('light')
  })
})

describe('applyTheme', () => {
  it('深色主题给根元素加上 dark 类', () => {
    const root = document.createElement('div')

    applyTheme('dark', root)

    expect(root.classList.contains('dark')).toBe(true)
    expect(root.style.colorScheme).toBe('dark')
  })

  it('切回浅色会摘掉 dark 类', () => {
    const root = document.createElement('div')
    applyTheme('dark', root)

    applyTheme('light', root)

    expect(root.classList.contains('dark')).toBe(false)
    expect(root.style.colorScheme).toBe('light')
  })

  it('同步 meta theme-color——否则深色主题下手机地址栏还是浅色（F-UI-17）', () => {
    const meta = document.createElement('meta')
    meta.setAttribute('name', 'theme-color')
    meta.setAttribute('content', '#eef0eb')
    document.head.append(meta)
    const root = document.createElement('div')

    try {
      applyTheme('dark', root)
      expect(meta.getAttribute('content')).toBe('#0e1211')

      applyTheme('light', root)
      expect(meta.getAttribute('content')).toBe('#eef0eb')
    } finally {
      meta.remove()
    }
  })
})

describe('applyTheme —— 换主题时的交叉淡化', () => {
  /** 给 document 装一个假的 View Transitions：记下调用，立刻执行回调。 */
  function withViewTransitions(run: (start: ReturnType<typeof vi.fn>) => void): void {
    const start = vi.fn((update: () => void) => {
      update()
      // 真的 `ViewTransition` 一定带 `ready`；过渡正常开始时它兑现。
      return { ready: Promise.resolve() }
    })
    Object.defineProperty(document, 'startViewTransition', { configurable: true, value: start })
    try {
      run(start)
    } finally {
      Reflect.deleteProperty(document, 'startViewTransition')
    }
  }

  it('主题真的变了：交给 View Transitions 去换', () => {
    withViewTransitions((start) => {
      const root = document.createElement('div')
      applyTheme('light', root)
      start.mockClear()

      applyTheme('dark', root)

      expect(start).toHaveBeenCalledTimes(1)
      expect(root.classList.contains('dark')).toBe(true)
    })
  })

  it('第一次落主题不过渡：首屏不该先画一套颜色再淡成另一套', () => {
    withViewTransitions((start) => {
      const root = document.createElement('div')

      applyTheme('dark', root)

      expect(start).not.toHaveBeenCalled()
      expect(root.classList.contains('dark')).toBe(true)
    })
  })

  it('解析出来的主题没变（「跟随系统」换成同色的「浅色」）：不白放一次', () => {
    withViewTransitions((start) => {
      const root = document.createElement('div')
      applyTheme('light', root)
      start.mockClear()

      applyTheme('light', root)

      expect(start).not.toHaveBeenCalled()
    })
  })

  it('页面在后台（另一个标签页改了主题）：直接换', () => {
    withViewTransitions((start) => {
      const root = document.createElement('div')
      applyTheme('light', root)
      start.mockClear()
      const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)

      try {
        applyTheme('dark', root)
      } finally {
        hidden.mockRestore()
      }

      expect(start).not.toHaveBeenCalled()
      expect(root.classList.contains('dark')).toBe(true)
    })
  })

  it('过渡被浏览器跳过（切到后台、视口变了）：`ready` 的拒绝有人接，不留一条未处理的拒绝', async () => {
    // 被跳过时 `ViewTransition.ready` 以 AbortError 拒绝；回调照常执行、主题照样换过去。
    // 没人接的话，控制台多一条「Uncaught (in promise) AbortError: Transition was skipped」。
    const ready = Promise.reject(new DOMException('Transition was skipped', 'AbortError'))
    const handled = vi.spyOn(ready, 'catch')
    Object.defineProperty(document, 'startViewTransition', {
      configurable: true,
      value: (update: () => void) => {
        update()
        return { ready }
      },
    })
    try {
      const root = document.createElement('div')
      applyTheme('light', root)

      applyTheme('dark', root)

      expect(root.classList.contains('dark')).toBe(true)
      expect(handled).toHaveBeenCalledTimes(1)
    } finally {
      Reflect.deleteProperty(document, 'startViewTransition')
      // 撤掉修复时这条断言先红；这里兜一下，别让那次拒绝再以「未处理」的身份把整轮测试带红。
      await ready.catch(() => {})
    }
  })

  it('过渡还没开始画就又换了一次：最后画出来的是最后要的那个，不是先排上的那个', () => {
    // View Transitions 的回调晚一两帧才跑。期间再换主题时，页面上还是旧的样子——
    // 拿页面当前的样子去比，会把「换回去」误判成「没变」，然后被先排上的那次回调盖掉。
    const queued: Array<() => void> = []
    Object.defineProperty(document, 'startViewTransition', {
      configurable: true,
      value: vi.fn((update: () => void) => {
        queued.push(update)
        return { ready: Promise.resolve() }
      }),
    })
    try {
      const root = document.createElement('div')
      applyTheme('dark', root)

      applyTheme('light', root)
      applyTheme('dark', root)
      for (const update of queued) update()

      expect(root.classList.contains('dark')).toBe(true)
      expect(root.style.colorScheme).toBe('dark')
    } finally {
      Reflect.deleteProperty(document, 'startViewTransition')
    }
  })

  /*
   * WebKit 要先把旧画面截下来才跑回调，这期间整页不出帧；忙的时候会拖上几秒（它自己的上限是 4 秒）。
   * CI 上恢复备份里的深色，5 秒没换过去。
   */
  it.each([
    ['回调 300 毫秒还没跑：不等了，跳过过渡直接换', false, 1],
    ['回调按时跑了：过渡照常，不去跳过', true, 0],
  ])('%s', (_, onTime, skips) => {
    vi.useFakeTimers()
    let update = (): void => {}
    // 与浏览器一样：跳过之后回调照常跑
    const skipTransition = vi.fn(() => update())
    Object.defineProperty(document, 'startViewTransition', {
      configurable: true,
      value: (run: () => void) => {
        update = run
        return { ready: Promise.resolve(), skipTransition }
      },
    })
    try {
      const root = document.createElement('div')
      applyTheme('light', root)
      applyTheme('dark', root)
      if (onTime) update()

      vi.advanceTimersByTime(299)
      expect(root.classList.contains('dark')).toBe(onTime)
      vi.advanceTimersByTime(1)

      expect(root.classList.contains('dark')).toBe(true)
      expect(skipTransition).toHaveBeenCalledTimes(skips)
    } finally {
      vi.useRealTimers()
      Reflect.deleteProperty(document, 'startViewTransition')
    }
  })
})
