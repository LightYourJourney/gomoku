import { useEffect } from 'react'
import { create } from 'zustand'
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware'
import { applyBoardMaterial, isBoardMaterial, type BoardMaterial } from '../lib/board-material'
import { applyTheme, isThemePreference, resolveTheme, type ThemePreference } from '../lib/theme'

const SETTINGS_STORAGE_KEY = 'gomoku-lab:settings'

export interface PreferencesSnapshot {
  readonly theme: ThemePreference
  readonly showCoords: boolean
  readonly soundEnabled: boolean
}

/**
 * 只存在这台设备上的偏好：棋盘材质、落子前确认、对战页新手引导是否看过。
 *
 * 与上面三项存在同一份 localStorage 里，写失败的提示、跨标签页的合并都沿用同一套；
 * 但**不进 `PreferencesSnapshot`**——那个类型是完整备份格式的一部分（`persist/transfer`），
 * 往里加字段就是改备份格式。所以备份导出不带它们，`restorePreferences` 也不碰它们。
 */
export interface LocalPreferences {
  readonly boardMaterial: BoardMaterial
  readonly confirmMove: boolean
  /** 对战页的新手引导（提示面板空状态里的那句规则）看过了没有。落下第一颗子之后置 true，永不再出现。 */
  readonly battleIntroSeen: boolean
}

type StoredPreferences = PreferencesSnapshot & LocalPreferences

export interface SettingsStore {
  theme: ThemePreference
  showCoords: boolean
  soundEnabled: boolean
  boardMaterial: BoardMaterial
  /** 落子前确认：开了以后第一下只点出预览子，再点同一点才落（`Board` 的 `confirmMove`）。 */
  confirmMove: boolean
  battleIntroSeen: boolean
  /**
   * 最近一次写 localStorage 失败了（配额满、浏览器禁用存储）。**只是运行时信号**，
   * 不落盘：内存里的设置照常生效，只是刷新后会回到上次存下的值，界面要能说出来。
   */
  persistFailed: boolean
  setTheme(theme: ThemePreference): void
  setShowCoords(showCoords: boolean): void
  setSoundEnabled(soundEnabled: boolean): void
  setBoardMaterial(boardMaterial: BoardMaterial): void
  setConfirmMove(confirmMove: boolean): void
  /** 记下「新手引导看过了」。幂等；只存本机，不进备份。 */
  markBattleIntroSeen(): void
  /** 导入备份用：三项一起写；落盘校验失败时回滚并抛错。 */
  restorePreferences(next: PreferencesSnapshot): void
}

/**
 * 本页改过、却还没写进存储的那几项（写入失败期间攒下的）。
 *
 * 写入失败时存储落后于本页内存，但只落后在**这几项**上：其余各项存储里的才是最新的
 * （可能是另一页刚改的）。垫底与跨页跟随都按项分：这几项归本页，其余归存储。
 * 原先按整页的 `persistFailed` 一刀切——失败期间既不垫底也不跟随，写入恢复后下一次改动
 * 把整份旧内存写回去，另一页这期间改的那一项被盖掉（2026-12-01 第六次审查）。
 * 任何一次写成功都清空它：那一刻存储与本页内存一致。
 */
const unsaved = new Set<keyof StoredPreferences>()
let restoring = false
/**
 * 正在写一项**用户没有主动改**的偏好（对战页新手引导「看过了」）。
 * 它写不进存储只影响它自己——下次打开会再看一遍引导而已——不该弹出「设置没能保存」：
 * 用户什么都没改，提示又会在每次刷新后重来。别的偏好的失败提示不受影响。
 */
let quietWrite = false

/**
 * 写失败不往上抛的 localStorage。
 *
 * zustand 的 `persist` 在每次 `set` 之后**同步**调 `setItem`、不捕获异常：配额满时
 * `setTheme` 这类按钮回调会把 `QuotaExceededError` 抛进事件处理器——内存值已改、
 * 用户却什么提示都看不到。这里吞掉异常、改为置 `persistFailed`，成功一次就清掉。
 * `restorePreferences` 不受影响：它写完会**读回校验**，写不进去照样回滚并抛错，
 * 恢复期间写失败不置 `persistFailed`（那是恢复失败，调用方会报）。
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
    if (!failed) unsaved.clear()
    // 恢复备份时写不进去由 `restorePreferences` 自己回滚并抛错，不算「偏好没存上」；
    // 但那期间写成功了（比如回滚那一下），存储与内存照样一致，欠账照清。
    if (failed && restoring) return
    // 静默写同理只是不翻转；写成功时上面照常清欠账、下面照常把提示收掉（存储已与内存一致）。
    if (failed && quietWrite) return
    // 只在状态真的翻转时 set：`set` 会再触发一次 `setItem`，不加这道判断就是死循环。
    if (useSettingsStore.getState().persistFailed !== failed) {
      useSettingsStore.setState({ persistFailed: failed })
    }
  },
}

/** 逐字段校验一份读回来的偏好，只留合格的字段。水合（`merge`）与跨页同步共用。 */
function validPreferences(persisted: unknown): Partial<StoredPreferences> {
  if (typeof persisted !== 'object' || persisted === null) return {}
  const raw = persisted as Record<string, unknown>
  return {
    ...(isThemePreference(raw.theme) ? { theme: raw.theme } : {}),
    ...(typeof raw.showCoords === 'boolean' ? { showCoords: raw.showCoords } : {}),
    ...(typeof raw.soundEnabled === 'boolean' ? { soundEnabled: raw.soundEnabled } : {}),
    ...(isBoardMaterial(raw.boardMaterial) ? { boardMaterial: raw.boardMaterial } : {}),
    ...(typeof raw.confirmMove === 'boolean' ? { confirmMove: raw.confirmMove } : {}),
    ...(typeof raw.battleIntroSeen === 'boolean' ? { battleIntroSeen: raw.battleIntroSeen } : {}),
  }
}

/**
 * 存储里**此刻**的偏好（可能是另一个标签页刚写的），去掉本页还没存上的那几项。读不出来就是空对象。
 *
 * `persist` 每次 `set` 都把三项整份写回。两个标签页同时开着时，本页内存里的另外两项
 * 可能已经过期——照写就把另一页刚改的那一项盖回去了（2026-11-30 实测：A 页关掉
 * 「显示坐标」，B 页切主题，A 刷新后坐标又开了）。所以单项的 setter 先取存储里的
 * 最新值垫底，再盖上自己这一项：写出去的是「对方的最新值 + 我这次的改动」。
 */
function storedPreferences(): Partial<StoredPreferences> {
  let stored: Partial<StoredPreferences>
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY)
    if (raw === null) return {}
    stored = validPreferences((JSON.parse(raw) as { state?: unknown }).state)
  } catch {
    return {}
  }
  return Object.fromEntries(
    Object.entries(stored).filter(([key]) => !unsaved.has(key as keyof StoredPreferences)),
  )
}

/** 改一项：先记成「本页的」，再拿存储里其余各项垫底写出去；写成功就清掉记号。 */
function changeOne<K extends keyof StoredPreferences>(
  set: (partial: Partial<SettingsStore>) => void,
  key: K,
  value: StoredPreferences[K],
): void {
  unsaved.add(key)
  set({ ...storedPreferences(), [key]: value })
}

export const useSettingsStore = create<SettingsStore>()(
  persist(
    (set, get) => ({
      theme: 'system',
      showCoords: true,
      soundEnabled: true,
      boardMaterial: 'auto',
      confirmMove: false,
      battleIntroSeen: false,
      persistFailed: false,
      // 写入失败期间没存上的那几项不拿存储垫底（`unsaved`）：存储在那几项上落后于本页。
      setTheme: (theme) => changeOne(set, 'theme', theme),
      setShowCoords: (showCoords) => changeOne(set, 'showCoords', showCoords),
      setSoundEnabled: (soundEnabled) => changeOne(set, 'soundEnabled', soundEnabled),
      setBoardMaterial: (boardMaterial) => changeOne(set, 'boardMaterial', boardMaterial),
      setConfirmMove: (confirmMove) => changeOne(set, 'confirmMove', confirmMove),
      markBattleIntroSeen: () => {
        quietWrite = true
        try {
          changeOne(set, 'battleIntroSeen', true)
        } finally {
          quietWrite = false
        }
      },
      restorePreferences(next) {
        const previous = {
          theme: get().theme,
          showCoords: get().showCoords,
          soundEnabled: get().soundEnabled,
        }
        restoring = true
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
        } finally {
          restoring = false
        }
      },
    }),
    {
      name: SETTINGS_STORAGE_KEY,
      storage: createJSONStorage(() => guardedLocalStorage),
      // 只存偏好（进备份的三项 + 只存本机的三项）；`persistFailed` 是运行时信号，存进去就成了下次启动的假警报。
      partialize: ({ theme, showCoords, soundEnabled, boardMaterial, confirmMove, battleIntroSeen }) => ({
        theme,
        showCoords,
        soundEnabled,
        boardMaterial,
        confirmMove,
        battleIntroSeen,
      }),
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
    // 只跟随本页没动过的那几项：本页写入失败期间没存上的改动（`unsaved`）不被撤回。
    const next = storedPreferences()
    const changed = (Object.keys(next) as Array<keyof StoredPreferences>).some(
      (key) => next[key] !== current[key],
    )
    if (!changed) return
    // 本页没有欠账：走 `persist.rehydrate()`，它经 `merge` 校验后用底层的 set 并入，不经过写存储
    // 的那一层（两页互相回写会来回触发事件）。有欠账时要把「对方的 + 本页没存上的」写出去，
    // 写成功欠账就清了；对方收到这次写入时它自己没有欠账，只跟随、不回写，不会来回。
    if (unsaved.size === 0) void useSettingsStore.persist.rehydrate()
    else useSettingsStore.setState(next)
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

/** 把棋盘材质落到 <html> 上（`data-board`）。 */
export function useBoardMaterialEffect(): void {
  const material = useSettingsStore((state) => state.boardMaterial)

  useEffect(() => {
    applyBoardMaterial(material)
  }, [material])
}
