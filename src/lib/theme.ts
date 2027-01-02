export type ThemePreference = 'system' | 'light' | 'dark'
export type ResolvedTheme = 'light' | 'dark'

export const THEME_PREFERENCES: readonly ThemePreference[] = ['system', 'light', 'dark']

export const THEME_LABELS: Record<ThemePreference, string> = {
  system: '跟随系统',
  light: '浅色',
  dark: '深色',
}

export function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'system' || value === 'light' || value === 'dark'
}

/** 把「跟随系统」偏好与实际生效的主题分开，纯函数，便于测试。 */
export function resolveTheme(preference: ThemePreference, prefersDark: boolean): ResolvedTheme {
  if (preference === 'system') return prefersDark ? 'dark' : 'light'
  return preference
}

/** 主题只体现在 <html> 的一个类上，组件的样式全部来自 CSS 变量。 */
function paintTheme(theme: ResolvedTheme, root: HTMLElement): void {
  root.classList.toggle('dark', theme === 'dark')
  root.style.colorScheme = theme
  /*
   * 移动端浏览器的地址栏 / 状态栏取这个值。`index.html` 里写死的是浅色，
   * 深色主题下不更新它，手机会一直挂一条浅色横条（F-UI-17）。
   * 两个值与 `index.css` 里 `--c-bg` 的两套令牌同源；`index.html` 的初始
   * `content` 是第三处副本（JS 执行前只能写死）。改色时三处一起改。
   * 从 `root` 的 ownerDocument 取，测试可以传任意根元素。
   */
  root.ownerDocument
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', theme === 'dark' ? '#0e1211' : '#eef0eb')
}

/**
 * 把主题落到根元素上。会写 DOM，不是纯函数。
 *
 * 用户换主题时整页交叉淡化（View Transitions，时长在 `index.css`），而不是硬切。以下情况直接换：
 * - **第一次落主题**（`colorScheme` 还没写过）：首屏不该先画一套颜色再淡成另一套；
 * - **解析出来的主题没变**：从「跟随系统」换到同色的「浅色」，没有东西可过渡；
 * - **页面在后台**：另一个标签页改了主题，这边没人看；
 * - 浏览器不支持。
 *
 * 减少动态由 CSS 负责（把过渡的动画关掉），这里不判 `matchMedia`。
 */
/** 回调最多等这么久。平时一两帧就到；再久，点了主题却几秒不变，比没有淡化更糟 */
const MAX_WAIT_MS = 300

/** 已经交给 View Transitions、回调还没跑的那一次要换成什么。每个根元素各记各的 */
const queued = new WeakMap<HTMLElement, ResolvedTheme>()

export function applyTheme(
  theme: ResolvedTheme,
  root: HTMLElement = document.documentElement,
): void {
  /*
   * 过渡的回调晚一两帧才跑。这期间再换主题，页面上还是旧的样子——
   * 所以「现在是什么」要先看排着的那一次，没有才看页面；
   * 排着的时候不再起一次过渡，只把目标改掉，回调画的永远是最后要的那个。
   */
  const pending = queued.get(root)
  if (pending !== undefined) {
    queued.set(root, theme)
    return
  }

  const doc = root.ownerDocument
  const first = root.style.colorScheme === ''
  const unchanged = root.classList.contains('dark') === (theme === 'dark')

  if (first || unchanged || doc.hidden || typeof doc.startViewTransition !== 'function') {
    paintTheme(theme, root)
    return
  }

  queued.set(root, theme)
  // WebKit 要先截完旧画面才跑回调，这期间整页不出帧，忙的时候能拖上几秒：等不及就跳过过渡，跳过之后回调立刻跑
  const late = setTimeout(() => transition.skipTransition(), MAX_WAIT_MS)
  const transition = doc.startViewTransition(() => {
    clearTimeout(late)
    const latest = queued.get(root) ?? theme
    queued.delete(root)
    paintTheme(latest, root)
  })
  // 过渡被浏览器跳过（页面转后台、视口变了）时回调照常跑、主题照样换，只是 `ready` 以 AbortError 拒绝；
  // 没人接就是控制台里一条「Uncaught (in promise)」。
  void transition.ready.catch(() => {})
}
