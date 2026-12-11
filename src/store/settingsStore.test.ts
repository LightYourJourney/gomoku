import { act, renderHook } from '@testing-library/react'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { useBoardMaterialEffect, useSettingsStore, useThemeEffect } from './settingsStore'

// jsdom 没有 matchMedia，本文件用一个桩顶上。**用完必须还回去**——
// 不还原的话，同文件里将来新增的用例会以为 matchMedia 一定存在。
const originalMatchMedia = window.matchMedia

afterAll(() => {
  if (originalMatchMedia === undefined) Reflect.deleteProperty(window, 'matchMedia')
  else window.matchMedia = originalMatchMedia
})

function stubMatchMedia(initialMatches: boolean) {
  const listeners = new Set<(event: MediaQueryListEvent) => void>()
  const query = {
    matches: initialMatches,
    media: '(prefers-color-scheme: dark)',
    addEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) => {
      listeners.add(listener)
    },
    removeEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) => {
      listeners.delete(listener)
    },
  }

  window.matchMedia = (() => query) as unknown as typeof window.matchMedia

  return {
    setMatches(value: boolean) {
      query.matches = value
      for (const listener of listeners) listener({ matches: value } as MediaQueryListEvent)
    },
    get listenerCount(): number {
      return listeners.size
    },
  }
}

beforeEach(() => {
  document.documentElement.className = ''
  useSettingsStore.setState({
    theme: 'system',
    showCoords: true,
    soundEnabled: true,
    boardMaterial: 'auto',
    confirmMove: false,
    battleIntroSeen: false,
  })
})

describe('useThemeEffect', () => {
  it('显式选深色时给根元素加上 dark 类', () => {
    stubMatchMedia(false)
    useSettingsStore.setState({ theme: 'dark' })

    renderHook(() => useThemeEffect())

    expect(document.documentElement.classList.contains('dark')).toBe(true)
  })

  it('显式选浅色时不加 dark 类', () => {
    stubMatchMedia(true)
    useSettingsStore.setState({ theme: 'light' })

    renderHook(() => useThemeEffect())

    expect(document.documentElement.classList.contains('dark')).toBe(false)
  })

  it('跟随系统时按系统偏好决定', () => {
    stubMatchMedia(true)

    renderHook(() => useThemeEffect())

    expect(document.documentElement.classList.contains('dark')).toBe(true)
  })

  it('跟随系统时能实时响应系统主题变化', () => {
    const media = stubMatchMedia(false)
    renderHook(() => useThemeEffect())
    expect(document.documentElement.classList.contains('dark')).toBe(false)

    act(() => media.setMatches(true))

    expect(document.documentElement.classList.contains('dark')).toBe(true)
  })

  it('显式指定主题时不去订阅系统变化', () => {
    const media = stubMatchMedia(false)
    useSettingsStore.setState({ theme: 'dark' })

    renderHook(() => useThemeEffect())

    expect(media.listenerCount).toBe(0)
  })
})

/**
 * 设置是**唯一**没有 schema 版本与校验的持久化模块（另外三个：对局存档 /
 * 学习进度 / 棋谱库，都有版本闸门 + 逐字段严格校验），而它是唯一用
 * zustand `persist` 的。localStorage 里被改坏的值过去会**直接进 store**：
 * `THEME_LABELS[theme]` 变 undefined，主题按钮的 title 显示「主题：undefined」。
 */
describe('useSettingsStore —— 导入偏好', () => {
  it('写入失败时回滚并抛错', () => {
    useSettingsStore.setState({ theme: 'light', showCoords: true, soundEnabled: true })
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota')
    })
    try {
      expect(() =>
        useSettingsStore.getState().restorePreferences({
          theme: 'dark',
          showCoords: false,
          soundEnabled: false,
        }),
      ).toThrow('显示偏好写入失败')
      expect(useSettingsStore.getState()).toMatchObject({
        theme: 'light',
        showCoords: true,
        soundEnabled: true,
      })
    } finally {
      setItem.mockRestore()
    }
  })
})

describe('useSettingsStore —— 日常写入失败', () => {
  it('写不进 localStorage 时不抛错，并如实标出 persistFailed；恢复后清掉', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    try {
      expect(() => useSettingsStore.getState().setTheme('dark')).not.toThrow()
      expect(useSettingsStore.getState().theme).toBe('dark')
      expect(useSettingsStore.getState().persistFailed).toBe(true)
    } finally {
      setItem.mockRestore()
    }

    useSettingsStore.getState().setShowCoords(false)
    expect(useSettingsStore.getState().persistFailed).toBe(false)
  })

  it('persistFailed 只是运行时信号，不写进存储', () => {
    useSettingsStore.getState().setSoundEnabled(false)
    const stored = JSON.parse(localStorage.getItem('gomoku-lab:settings') ?? '{}') as { state?: object }
    expect(stored.state).not.toHaveProperty('persistFailed')
  })
})

describe('useSettingsStore —— 持久化的坏数据', () => {
  const KEY = 'gomoku-lab:settings'

  beforeEach(() => {
    localStorage.clear()
  })

  it('版本相同但字段值非法时，逐字段回落到默认值', async () => {
    // version 必须与当前一致（0），否则走的是「版本不匹配」那条路——
    // 那样即使不加校验，断言也会因为 zustand 丢弃整份状态而变绿，
    // 等于什么都没测。
    localStorage.setItem(
      KEY,
      JSON.stringify({ state: { theme: 'foo', showCoords: 'yes', soundEnabled: 'nope' }, version: 0 }),
    )

    await useSettingsStore.persist.rehydrate()

    const state = useSettingsStore.getState()
    expect(state.theme).toBe('system')
    expect(state.showCoords).toBe(true)
    expect(state.soundEnabled).toBe(true)
  })

  it('合法字段照常读回，不做无差别重置', async () => {
    localStorage.setItem(
      KEY,
      JSON.stringify({ state: { theme: 'dark', showCoords: false, soundEnabled: false }, version: 0 }),
    )

    await useSettingsStore.persist.rehydrate()

    const state = useSettingsStore.getState()
    expect(state.theme).toBe('dark')
    expect(state.showCoords).toBe(false)
    expect(state.soundEnabled).toBe(false)
  })

  it('整个 state 不是对象时也回落到默认值，不抛错', async () => {
    localStorage.setItem(KEY, JSON.stringify({ state: 'garbage', version: 0 }))

    await expect(useSettingsStore.persist.rehydrate()).resolves.not.toThrow()

    const state = useSettingsStore.getState()
    expect(state.theme).toBe('system')
    expect(state.showCoords).toBe(true)
    expect(state.soundEnabled).toBe(true)
  })
})

/*
 * 2026-11-30 全量审查（真实浏览器实测）：两个标签页同时开着时偏好互相覆盖。
 * A 页关掉「显示坐标」；B 页内存里还是旧值，随后切主题——`persist` 每次整份写三项，
 * 于是把 A 刚改的那一项盖回去，A 刷新后坐标又开了。两页之间主题也不实时同步。
 * 所有者裁定：写入时只覆盖这次改动的那一项，并监听 `storage` 事件跨页同步。
 */
describe('偏好 —— 多个标签页', () => {
  const KEY = 'gomoku-lab:settings'
  const otherTabWrites = (state: Record<string, unknown>): void => {
    // 另一个标签页的写入：本页的 localStorage 变了，但本页的 store 不知道。
    localStorage.setItem(KEY, JSON.stringify({ state }))
  }

  it('另一页改了别的偏好之后，本页改主题不把它盖回去', () => {
    useSettingsStore.getState().setShowCoords(true)
    otherTabWrites({ theme: 'system', showCoords: false, soundEnabled: true })

    useSettingsStore.getState().setTheme('light')

    const stored = JSON.parse(localStorage.getItem(KEY)!).state
    expect(stored).toEqual({ theme: 'light', showCoords: false, soundEnabled: true, boardMaterial: 'auto', confirmMove: false, battleIntroSeen: false })
    // 本页内存也跟上了另一页的那一项，界面与存储一致。
    expect(useSettingsStore.getState().showCoords).toBe(false)
  })

  // 三个 setter 各走一遍：原先只钉了主题，撤掉音效 setter 的垫底测试仍绿（2026-12-01 审查）。
  it('改坐标、改音效同样不把另一页改的那一项盖回去', () => {
    useSettingsStore.getState().setTheme('system')
    otherTabWrites({ theme: 'dark', showCoords: true, soundEnabled: true })
    useSettingsStore.getState().setShowCoords(false)
    expect(JSON.parse(localStorage.getItem(KEY)!).state).toEqual({ theme: 'dark', showCoords: false, soundEnabled: true, boardMaterial: 'auto', confirmMove: false, battleIntroSeen: false })

    otherTabWrites({ theme: 'light', showCoords: false, soundEnabled: true })
    useSettingsStore.getState().setSoundEnabled(false)
    expect(JSON.parse(localStorage.getItem(KEY)!).state).toEqual({ theme: 'light', showCoords: false, soundEnabled: false, boardMaterial: 'auto', confirmMove: false, battleIntroSeen: false })
  })

  it('另一页写进来的坏值不采纳：只取校验过得去的字段', () => {
    useSettingsStore.getState().setSoundEnabled(true)
    otherTabWrites({ theme: 'neon', showCoords: 'yes', soundEnabled: false })

    useSettingsStore.getState().setShowCoords(false)

    const state = useSettingsStore.getState()
    expect(state.theme).not.toBe('neon')
    expect(state.showCoords).toBe(false)
    expect(state.soundEnabled).toBe(false)
  })

  it('收到 storage 事件：另一页改了偏好，本页立即跟上，且不回写', async () => {
    useSettingsStore.getState().setTheme('light')
    otherTabWrites({ theme: 'dark', showCoords: false, soundEnabled: false })
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    try {
      window.dispatchEvent(new StorageEvent('storage', { key: KEY, storageArea: localStorage }))
      await vi.waitFor(() => expect(useSettingsStore.getState().theme).toBe('dark'))
      expect(useSettingsStore.getState().showCoords).toBe(false)
      expect(useSettingsStore.getState().soundEnabled).toBe(false)
      // 跟随对方的值不该再写一遍存储：两页互相回写会来回触发事件。
      expect(setItem).not.toHaveBeenCalled()
    } finally {
      setItem.mockRestore()
    }
  })

  it('本页写入一直失败时不拿存储里的旧值垫底：之前没存上的改动不被撤回', () => {
    useSettingsStore.getState().setShowCoords(true)
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    try {
      useSettingsStore.getState().setShowCoords(false)
      expect(useSettingsStore.getState().persistFailed).toBe(true)
      // 存储里还是 true；再改主题时若拿它垫底，刚关掉的坐标会自己开回来。
      useSettingsStore.getState().setTheme('dark')
      expect(useSettingsStore.getState().showCoords).toBe(false)
    } finally {
      setItem.mockRestore()
      useSettingsStore.setState({ persistFailed: false })
    }
  })

  // 2026-12-01 审查（真浏览器实测）：A 页写不进存储时关掉坐标，B 页改音效，A 的坐标自己开回来了。
  it('本页写入一直失败时不跟随另一页：没存上的改动不被另一页的写入撤回', async () => {
    useSettingsStore.getState().setShowCoords(true)
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    try {
      useSettingsStore.getState().setShowCoords(false)
      expect(useSettingsStore.getState().persistFailed).toBe(true)
    } finally {
      setItem.mockRestore()
    }
    try {
      otherTabWrites({ theme: 'system', showCoords: true, soundEnabled: false })
      window.dispatchEvent(new StorageEvent('storage', { key: KEY, storageArea: localStorage }))
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(useSettingsStore.getState().showCoords).toBe(false)
    } finally {
      useSettingsStore.setState({ persistFailed: false })
    }
  })

  /*
   * 2026-12-01 第六次审查：写入失败期间本页既不跟随也不垫底，写入恢复后下一次改动把整份旧内存
   * 写回去——另一页在这期间改的那一项被盖掉，另一页再跟随回来。只有本页没存上的那几项归本页。
   */
  function failOnce(change: () => void): void {
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    try {
      change()
      expect(useSettingsStore.getState().persistFailed).toBe(true)
    } finally {
      setItem.mockRestore()
    }
  }

  it('写入恢复后的下一次改动：本页没存上的那项留着，另一页这期间改的那项也不被盖掉', () => {
    useSettingsStore.getState().setTheme('system')
    useSettingsStore.getState().setShowCoords(true)
    useSettingsStore.getState().setSoundEnabled(true)
    failOnce(() => useSettingsStore.getState().setShowCoords(false))
    // 存储腾出空间后，另一页改了主题（它那份里坐标还是开的）。
    otherTabWrites({ theme: 'dark', showCoords: true, soundEnabled: true })

    useSettingsStore.getState().setSoundEnabled(false)

    expect(JSON.parse(localStorage.getItem(KEY)!).state).toEqual({ theme: 'dark', showCoords: false, soundEnabled: false, boardMaterial: 'auto', confirmMove: false, battleIntroSeen: false })
    expect(useSettingsStore.getState().theme).toBe('dark')
    expect(useSettingsStore.getState().persistFailed).toBe(false)
  })

  it('写入失败期间收到另一页的改动：跟上本页没动过的那几项，本页没存上的那项不撤回', async () => {
    useSettingsStore.getState().setTheme('system')
    useSettingsStore.getState().setShowCoords(true)
    failOnce(() => useSettingsStore.getState().setShowCoords(false))
    otherTabWrites({ theme: 'dark', showCoords: true, soundEnabled: true })

    window.dispatchEvent(new StorageEvent('storage', { key: KEY, storageArea: localStorage }))
    await vi.waitFor(() => expect(useSettingsStore.getState().theme).toBe('dark'))
    expect(useSettingsStore.getState().showCoords).toBe(false)
  })

  it('写入失败期间收到另一页的改动：跟上本页没动过的那几项，本页没存上的那项不撤回且保持欠账', async () => {
    useSettingsStore.getState().setTheme('system')
    useSettingsStore.getState().setShowCoords(true)
    failOnce(() => useSettingsStore.getState().setShowCoords(false))
    otherTabWrites({ theme: 'dark', showCoords: true, soundEnabled: true })

    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    try {
      window.dispatchEvent(new StorageEvent('storage', { key: KEY, storageArea: localStorage }))
      await vi.waitFor(() => expect(useSettingsStore.getState().theme).toBe('dark'))
      expect(useSettingsStore.getState().showCoords).toBe(false)
      expect(useSettingsStore.getState().persistFailed).toBe(true)
    } finally {
      setItem.mockRestore()
      useSettingsStore.getState().setSoundEnabled(true)
    }
  })

  it('restorePreferences 写失败回滚后，不让全局 persistFailed 假警报卡死为 true', () => {
    useSettingsStore.getState().setTheme('light')
    expect(useSettingsStore.getState().persistFailed).toBe(false)

    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    try {
      expect(() =>
        useSettingsStore.getState().restorePreferences({ theme: 'dark', showCoords: false, soundEnabled: false }),
      ).toThrow('显示偏好写入失败')
      expect(useSettingsStore.getState().theme).toBe('light')
      expect(useSettingsStore.getState().persistFailed).toBe(false)
    } finally {
      setItem.mockRestore()
    }
  })

  it('restorePreferences 先写失败、回滚那一下写成功：存储与内存一致，旧欠账一并清掉', () => {
    useSettingsStore.getState().setTheme('light')
    failOnce(() => useSettingsStore.getState().setShowCoords(false))

    let calls = 0
    const original = Storage.prototype.setItem
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      calls += 1
      if (calls === 1) throw new DOMException('full', 'QuotaExceededError')
      original.call(this, key, value)
    })
    try {
      expect(() =>
        useSettingsStore.getState().restorePreferences({ theme: 'dark', showCoords: true, soundEnabled: false }),
      ).toThrow('显示偏好写入失败')
      expect(useSettingsStore.getState().theme).toBe('light')
      expect(useSettingsStore.getState().persistFailed).toBe(false)
    } finally {
      setItem.mockRestore()
    }
  })

  it('别的键的 storage 事件不理会', async () => {
    useSettingsStore.getState().setTheme('light')
    otherTabWrites({ theme: 'dark', showCoords: true, soundEnabled: true })
    window.dispatchEvent(new StorageEvent('storage', { key: 'gomoku-lab:session', storageArea: localStorage }))
    await Promise.resolve()
    expect(useSettingsStore.getState().theme).toBe('light')
  })
})

/*
 * 棋盘材质与落子前确认：只存这台设备（`LocalPreferences`）。它们与另外三项同住一份 localStorage，
 * 所以写失败提示、跨标签页垫底这些既有行为对它们同样成立；但不属于备份格式，恢复备份时不被触碰。
 */
describe('只存本机的偏好 —— 棋盘材质、落子前确认', () => {
  const KEY = 'gomoku-lab:settings'
  const stored = (): Record<string, unknown> => JSON.parse(localStorage.getItem(KEY)!).state

  it('默认是「跟随主题」与「不确认」；改了就写进存储', () => {
    expect(useSettingsStore.getState().boardMaterial).toBe('auto')
    expect(useSettingsStore.getState().confirmMove).toBe(false)

    useSettingsStore.getState().setBoardMaterial('slate')
    useSettingsStore.getState().setConfirmMove(true)

    expect(stored()).toMatchObject({ boardMaterial: 'slate', confirmMove: true })
  })

  it('存储里的坏值不采纳，回落到当前值', async () => {
    localStorage.setItem(
      KEY,
      JSON.stringify({ state: { theme: 'dark', boardMaterial: 'marble', confirmMove: 'yes' } }),
    )
    await useSettingsStore.persist.rehydrate()

    expect(useSettingsStore.getState().theme).toBe('dark')
    expect(useSettingsStore.getState().boardMaterial).toBe('auto')
    expect(useSettingsStore.getState().confirmMove).toBe(false)
  })

  it('恢复备份只写那三项：本机的两项原样留着，存储里也还在', () => {
    useSettingsStore.getState().setBoardMaterial('walnut')
    useSettingsStore.getState().setConfirmMove(true)

    useSettingsStore.getState().restorePreferences({ theme: 'dark', showCoords: false, soundEnabled: false })

    expect(useSettingsStore.getState()).toMatchObject({ theme: 'dark', boardMaterial: 'walnut', confirmMove: true })
    expect(stored()).toEqual({
      theme: 'dark',
      showCoords: false,
      soundEnabled: false,
      boardMaterial: 'walnut',
      confirmMove: true,
      battleIntroSeen: false,
    })
  })

  it('恢复备份写不进去而回滚时，本机的两项也原样留着', () => {
    useSettingsStore.getState().setTheme('light')
    useSettingsStore.getState().setBoardMaterial('slate')
    useSettingsStore.getState().setConfirmMove(true)
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota')
    })
    try {
      expect(() =>
        useSettingsStore.getState().restorePreferences({ theme: 'dark', showCoords: false, soundEnabled: false }),
      ).toThrow('显示偏好写入失败')
    } finally {
      setItem.mockRestore()
    }
    expect(useSettingsStore.getState()).toMatchObject({ theme: 'light', boardMaterial: 'slate', confirmMove: true })
    expect(stored()).toMatchObject({ theme: 'light', boardMaterial: 'slate', confirmMove: true })
  })

  it('收到 storage 事件：另一页改了材质与落子前确认，本页跟上，且不回写', async () => {
    useSettingsStore.getState().setTheme('light')
    localStorage.setItem(
      KEY,
      JSON.stringify({
        state: { theme: 'light', showCoords: true, soundEnabled: true, boardMaterial: 'walnut', confirmMove: true },
      }),
    )
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    try {
      window.dispatchEvent(new StorageEvent('storage', { key: KEY, storageArea: localStorage }))
      await vi.waitFor(() => expect(useSettingsStore.getState().boardMaterial).toBe('walnut'))
      expect(useSettingsStore.getState().confirmMove).toBe(true)
      expect(setItem).not.toHaveBeenCalled()
    } finally {
      setItem.mockRestore()
    }
  })

  it('另一页改了材质之后，本页改主题不把它盖回去；反过来也一样', () => {
    useSettingsStore.getState().setTheme('system')
    localStorage.setItem(
      KEY,
      JSON.stringify({
        state: { theme: 'system', showCoords: true, soundEnabled: true, boardMaterial: 'slate', confirmMove: false },
      }),
    )
    useSettingsStore.getState().setTheme('dark')
    expect(stored()).toMatchObject({ theme: 'dark', boardMaterial: 'slate' })
    expect(useSettingsStore.getState().boardMaterial).toBe('slate')

    localStorage.setItem(
      KEY,
      JSON.stringify({
        state: { theme: 'light', showCoords: true, soundEnabled: true, boardMaterial: 'slate', confirmMove: false },
      }),
    )
    useSettingsStore.getState().setConfirmMove(true)
    expect(stored()).toMatchObject({ theme: 'light', confirmMove: true })
  })

  it('写不进存储时照样置 persistFailed（顶栏的提示条靠它）', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    try {
      useSettingsStore.getState().setBoardMaterial('kaya')
      expect(useSettingsStore.getState().boardMaterial).toBe('kaya')
      expect(useSettingsStore.getState().persistFailed).toBe(true)
    } finally {
      setItem.mockRestore()
    }
    // 下一次写成功就清掉
    useSettingsStore.getState().setBoardMaterial('auto')
    expect(useSettingsStore.getState().persistFailed).toBe(false)
  })
})

/*
 * 对战页新手引导「看过了」：同样只存本机（`LocalPreferences`）。备份导出的偏好段是
 * `ReviewScreen` 逐字段取的三项，不带它；`restorePreferences` 也不碰它。
 */
describe('只存本机的偏好 —— 新手引导已看过', () => {
  const KEY = 'gomoku-lab:settings'
  const stored = (): Record<string, unknown> => JSON.parse(localStorage.getItem(KEY)!).state

  it('默认没看过；markBattleIntroSeen 之后为 true 并写进存储', () => {
    expect(useSettingsStore.getState().battleIntroSeen).toBe(false)

    useSettingsStore.getState().markBattleIntroSeen()

    expect(useSettingsStore.getState().battleIntroSeen).toBe(true)
    expect(stored()).toMatchObject({ battleIntroSeen: true })
  })

  it('重复标记是幂等的', () => {
    useSettingsStore.getState().markBattleIntroSeen()
    useSettingsStore.getState().markBattleIntroSeen()
    expect(useSettingsStore.getState().battleIntroSeen).toBe(true)
  })

  it('存储里的坏值不采纳，回落到默认 false；好值读得回来', async () => {
    localStorage.setItem(KEY, JSON.stringify({ state: { battleIntroSeen: 'yes' } }))
    await useSettingsStore.persist.rehydrate()
    expect(useSettingsStore.getState().battleIntroSeen).toBe(false)

    localStorage.setItem(KEY, JSON.stringify({ state: { battleIntroSeen: true } }))
    await useSettingsStore.persist.rehydrate()
    expect(useSettingsStore.getState().battleIntroSeen).toBe(true)
  })

  // 「不在备份的偏好段里」由真实的导出路径守：`features/review/review.test.tsx` 的「完整备份的偏好段」。
  // 这里原先自己解构三个键再断言它们不含第四个键，恒真，已删。

  it('恢复备份不会把它改掉（true 与 false 都原样留着）', () => {
    useSettingsStore.getState().markBattleIntroSeen()
    useSettingsStore.getState().restorePreferences({ theme: 'dark', showCoords: false, soundEnabled: false })
    expect(useSettingsStore.getState().battleIntroSeen).toBe(true)
    expect(stored()).toMatchObject({ theme: 'dark', battleIntroSeen: true })

    useSettingsStore.setState({ battleIntroSeen: false })
    useSettingsStore.getState().restorePreferences({ theme: 'light', showCoords: true, soundEnabled: true })
    expect(useSettingsStore.getState().battleIntroSeen).toBe(false)
  })

  it('收到 storage 事件：另一页看过了，本页跟上，且不回写', async () => {
    localStorage.setItem(
      KEY,
      JSON.stringify({
        state: { theme: 'system', showCoords: true, soundEnabled: true, boardMaterial: 'auto', confirmMove: false, battleIntroSeen: true },
      }),
    )
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    try {
      window.dispatchEvent(new StorageEvent('storage', { key: KEY, storageArea: localStorage }))
      await vi.waitFor(() => expect(useSettingsStore.getState().battleIntroSeen).toBe(true))
      expect(setItem).not.toHaveBeenCalled()
    } finally {
      setItem.mockRestore()
    }
  })

  it('另一页改了别的偏好之后，本页标记看过不把它盖回去', () => {
    useSettingsStore.getState().setTheme('system')
    localStorage.setItem(
      KEY,
      JSON.stringify({
        state: { theme: 'system', showCoords: true, soundEnabled: true, boardMaterial: 'slate', confirmMove: true, battleIntroSeen: false },
      }),
    )
    useSettingsStore.getState().markBattleIntroSeen()
    expect(stored()).toMatchObject({ boardMaterial: 'slate', confirmMove: true, battleIntroSeen: true })
  })
})

describe('useBoardMaterialEffect', () => {
  it('材质落在根元素的 data-board 上；「跟随主题」时不带这个属性', () => {
    renderHook(() => useBoardMaterialEffect())
    expect(document.documentElement.dataset.board).toBeUndefined()

    act(() => useSettingsStore.getState().setBoardMaterial('slate'))
    expect(document.documentElement.dataset.board).toBe('slate')

    act(() => useSettingsStore.getState().setBoardMaterial('auto'))
    expect(document.documentElement.dataset.board).toBeUndefined()
  })
})

/*
 * 「新手引导看过了」是用户没有主动做的设置：它写不进存储时，不该冒出「设置没能保存」——
 * 用户什么都没改，而且每次刷新都会再来一次。只影响这一项，其余偏好的失败提示照旧。
 */
describe('只存本机的偏好 —— 新手引导写失败不惊动用户', () => {
  function failWrites() {
    return vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
  }

  it('存储写不进时 markBattleIntroSeen 不翻 persistFailed，内存里的值照样是 true', () => {
    useSettingsStore.setState({ persistFailed: false })
    const setItem = failWrites()
    try {
      expect(() => useSettingsStore.getState().markBattleIntroSeen()).not.toThrow()
      expect(useSettingsStore.getState().battleIntroSeen).toBe(true)
      expect(useSettingsStore.getState().persistFailed).toBe(false)
    } finally {
      setItem.mockRestore()
    }
  })

  it('改别的偏好写不进时照旧置 persistFailed', () => {
    useSettingsStore.setState({ persistFailed: false })
    const setItem = failWrites()
    try {
      useSettingsStore.getState().setTheme('dark')
      expect(useSettingsStore.getState().persistFailed).toBe(true)
    } finally {
      setItem.mockRestore()
    }
  })

  it('别的偏好已经写失败时，引导这一项再失败不把提示清掉；写成功才清', () => {
    useSettingsStore.setState({ persistFailed: false })
    const setItem = failWrites()
    try {
      useSettingsStore.getState().setTheme('dark')
      useSettingsStore.getState().markBattleIntroSeen()
      expect(useSettingsStore.getState().persistFailed).toBe(true)
    } finally {
      setItem.mockRestore()
    }
    useSettingsStore.getState().markBattleIntroSeen()
    expect(useSettingsStore.getState().persistFailed).toBe(false)
  })

  it('静默只限这一次调用：之后改别的偏好写失败照样提示', () => {
    useSettingsStore.setState({ persistFailed: false })
    const setItem = failWrites()
    try {
      useSettingsStore.getState().markBattleIntroSeen()
      useSettingsStore.getState().setShowCoords(false)
      expect(useSettingsStore.getState().persistFailed).toBe(true)
    } finally {
      setItem.mockRestore()
    }
  })
})
