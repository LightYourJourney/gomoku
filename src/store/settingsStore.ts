import { useEffect } from 'react'
import { create } from 'zustand'
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware'
import { applyTheme, isThemePreference, resolveTheme, type ThemePreference } from '../lib/theme'

const SETTINGS_STORAGE_KEY = 'gomoku-lab:settings'

export interface PreferencesSnapshot {
  readonly theme: ThemePreference
  readonly showCoords: boolean
  readonly soundEnabled: boolean
}

export interface SettingsStore {
  theme: ThemePreference
  showCoords: boolean
  soundEnabled: boolean
  /**
   * 最近一次写 localStorage 失败了（配额满、浏览器禁用存储）。**只是运行时信号**，
   * 不落盘：内存里的设置照常生效，只是刷新后会回到上次存下的值，界面要能说出来。
   */
  persistFailed: boolean
  setTheme(theme: ThemePreference): void
  setShowCoords(showCoords: boolean): void
  setSoundEnabled(soundEnabled: boolean): void
  /** 导入备份用：三项一起写；落盘校验失败时回滚并抛错。 */
  restorePreferences(next: PreferencesSnapshot): void
}

/**
 * 写失败不往上抛的 localStorage。
 *
 * zustand 的 `persist` 在每次 `set` 之后**同步**调 `setItem`、不捕获异常：配额满时
 * `setTheme` 这类按钮回调会把 `QuotaExceededError` 抛进事件处理器——内存值已改、
 * 用户却什么提示都看不到。这里吞掉异常、改为置 `persistFailed`，成功一次就清掉。
 * `restorePreferences` 不受影响：它写完会**读回校验**，写不进去照样回滚并抛错。
 */
const guardedLocalStorage: StateStorage = {
  getItem: (name) => localStorage.getItem(name),
  removeItem: (name) => localStorage.removeItem(name),
  setItem: (name, value) => {
    let failed = false
    try {
      localStorage.setItem(name, value)
    } catch {
      failed = true
    }
    // 只在状态真的翻转时 set：`set` 会再触发一次 `setItem`，不加这道判断就是死循环。
    if (useSettingsStore.getState().persistFailed !== failed) {
      useSettingsStore.setState({ persistFailed: failed })
    }
  },
}

/** 逐字段校验一份读回来的偏好，只留合格的字段。水合（`merge`）与跨页同步共用。 */
function validPreferences(persisted: unknown): Partial<PreferencesSnapshot> {
  if (typeof persisted !== 'object' || persisted === null) return {}
  const raw = persisted as Record<string, unknown>
  return {
    ...(isThemePreference(raw.theme) ? { theme: raw.theme } : {}),
    ...(typeof raw.showCoords === 'boolean' ? { showCoords: raw.showCoords } : {}),
    ...(typeof raw.soundEnabled === 'boolean' ? { soundEnabled: raw.soundEnabled } : {}),
  }
}

/**
 * 存储里**此刻**的偏好（可能是另一个标签页刚写的）。读不出来就是空对象。
 *
 * `persist` 每次 `set` 都把三项整份写回。两个标签页同时开着时，本页内存里的另外两项
 * 可能已经过期——照写就把另一页刚改的那一项盖回去了（2026-11-30 实测：A 页关掉
 * 「显示坐标」，B 页切主题，A 刷新后坐标又开了）。所以单项的 setter 先取存储里的
 * 最新值垫底，再盖上自己这一项：写出去的是「对方的最新值 + 我这次的改动」。
 */
function storedPreferences(): Partial<PreferencesSnapshot> {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY)
    if (raw === null) return {}
    return validPreferences((JSON.parse(raw) as { state?: unknown }).state)
  } catch {
    return {}
  }
}

export const useSettingsStore = create<SettingsStore>()(
  persist(
    (set, get) => ({
      theme: 'system',
      showCoords: true,
      soundEnabled: true,
      persistFailed: false,
      // 写入一直失败时（`persistFailed`）不垫底：那时存储落后于本页内存，拿它垫底会把
      // 之前没存上的改动撤回去。
      setTheme: (theme) => set({ ...(get().persistFailed ? {} : storedPreferences()), theme }),
      setShowCoords: (showCoords) =>
        set({ ...(get().persistFailed ? {} : storedPreferences()), showCoords }),
      setSoundEnabled: (soundEnabled) =>
        set({ ...(get().persistFailed ? {} : storedPreferences()), soundEnabled }),
      restorePreferences(next) {
        const previous = {
          theme: get().theme,
          showCoords: get().showCoords,
          soundEnabled: get().soundEnabled,
        }
        try {
          set(next)
          const raw = localStorage.getItem(SETTINGS_STORAGE_KEY)
          if (raw === null) throw new Error('显示偏好写入失败')
          const stored = (JSON.parse(raw) as { state?: Record<string, unknown> }).state
          if (
            stored?.theme !== next.theme ||
            stored?.showCoords !== next.showCoords ||
            stored?.soundEnabled !== next.soundEnabled
          ) {
            throw new Error('显示偏好写入失败')
          }
        } catch {
          try {
            set(previous)
          } catch {
            // 存储仍不可用，至少保持内存回滚；由调用方显示失败。
          }
          throw new Error('显示偏好写入失败')
        }
      },
    }),
    {
      name: SETTINGS_STORAGE_KEY,
      storage: createJSONStorage(() => guardedLocalStorage),
      // 只存三项偏好；`persistFailed` 是运行时信号，存进去就成了下次启动的假警报。
      partialize: ({ theme, showCoords, soundEnabled }) => ({ theme, showCoords, soundEnabled }),
      /**
       * 逐字段校验读回来的设置，不合格的回落到当前值（水合时就是默认值）。
       *
       * 这是仓库里唯一用 `persist` 的持久化模块，也是唯一没有校验的——另外三个
       * （对局存档 / 学习进度 / 棋谱库）都有版本闸门 + 严格校验。少了它，
       * localStorage 里一个被改坏的 `theme` 会直接进 store：`THEME_LABELS[theme]`
       * 变 `undefined`，主题按钮的 title 显示「主题：undefined」。
       *
       * **刻意不给 `version`。** zustand 在版本不匹配且没有 `migrate` 时会**丢弃
       * 整份持久化状态**（`zustand/middleware` 的 version 分支只 `console.error`
       * 就往下走，最终 `migratedState` 是 `undefined`）。升一次版本号就等于把
       * 所有现有用户的设置重置——那是「改坏数据」，不是「修坏数据」。
       * 只加 `merge` 就够：它在每次水合时都会跑。
       */
      merge: (persisted, current) => ({ ...current, ...validPreferences(persisted) }),
    },
  ),
)

/*
 * 跨标签页同步：另一页改了偏好，本页立即跟上（主题也随之实时切换）。
 *
 * `storage` 事件只在**别的**标签页写入时触发，本页自己的写入不会收到，所以不会自激。
 * 这里只把存储里合格的字段并进内存，**不回写**——两页互相回写会来回触发事件。
 * 模块级注册而不是放进组件：偏好是全站状态，哪一页挂着都得同步。
 */
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    // `key === null` 是整个存储被清空（`localStorage.clear()`）：没有新值可跟，保持现状。
    if (event.key !== SETTINGS_STORAGE_KEY) return
    const current = useSettingsStore.getState()
    // 本页写不进存储（`persistFailed`）时，存储已落后于本页内存：跟随会把本页没存上的改动
    // 撤回（与 setter 此时不垫底同一口径）。本页按自己的内存继续，写入恢复后再同步。
    if (current.persistFailed) return
    const next = storedPreferences()
    const changed = (Object.keys(next) as Array<keyof PreferencesSnapshot>).some(
      (key) => next[key] !== current[key],
    )
    // 走 `persist.rehydrate()`：它经 `merge` 校验后用底层的 set 并入，不经过写存储的那一层。
    if (changed) void useSettingsStore.persist.rehydrate()
  })
}

/**
 * 把主题偏好落到 <html> 上。
 * 选「跟随系统」时要跟着系统设置实时变，所以订阅 matchMedia 的变化。
 */
export function useThemeEffect(): void {
  const theme = useSettingsStore((state) => state.theme)

  useEffect(() => {
    const media =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-color-scheme: dark)')
        : null

    const update = (): void => {
      applyTheme(resolveTheme(theme, media?.matches ?? false))
    }

    update()

    if (theme !== 'system' || media === null) return

    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [theme])
}
