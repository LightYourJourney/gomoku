/**
 * 动效类名。
 *
 * **降级不在这里判**：`prefers-reduced-motion` 由 `index.css` 的媒体查询兜底
 * （`animation: none`）。用 JS 判 `matchMedia` 有两个坑——用户中途改系统设置时
 * 分支不会更新；jsdom 里 `matchMedia` 缺失，靠它判定会让测试与真实行为脱节。
 * 所以这里恒返回类名，是否播动画留给 CSS，也留给了浏览器。
 */
export const MOTION = {
  /** 刚落下的那颗子。只加给最新一手——225 颗每颗都播会让整盘闪。 */
  stoneDrop: 'motion-stone-drop',
  /** 最后一手的反色点（Phase 03 之前是朱砂环）。 */
  lastMovePulse: 'motion-last-move-pulse',
  /** 弹窗淡入。 */
  panelIn: 'motion-panel-in',
  /** 判题反馈条滑入。 */
  bannerIn: 'motion-banner-in',
  /** 胜利连线从第一子画到第五子。 */
  winLine: 'motion-win-line',
  /** 胜利环依次点出（延时由 `Board` 写在 `animation-delay` 上）。 */
  winRing: 'motion-win-ring',
  /** 棋盘标记点出：提示的 1 / 2 / 3、判题的对错、回放的新编号。 */
  markIn: 'motion-mark-in',
  /** 弹窗遮罩淡入。 */
  scrimIn: 'motion-scrim-in',
  /** 被拿掉的子（悔棋、回放后退、重开）提起、淡出。 */
  stoneLift: 'motion-stone-lift',
  /** 折叠面板被点开时，内容落下来（只在用户点开的那一下，默认展开的不播）。 */
  panelExpand: 'motion-panel-expand',
  /** 站内换页：新页面的正文淡入（首屏不播）。 */
  pageIn: 'motion-page-in',
  /** 按住瞄准：十字线与放大镜出现（消失直接没有）。 */
  aimIn: 'motion-aim-in',
  leave: 'motion-leave',
} as const

export type MotionKey = keyof typeof MOTION

export function motionClass(key: MotionKey): string {
  return MOTION[key]
}

/**
 * 节奏（毫秒）。动画、声音与「什么时候说结果」得对得上拍子，所以数值只写在这一处。
 * 先后关系：最后一子落定（180，`--dur-stone`）→ 五个圈每 90 一个，末一个 540 出现、680 画完 → 700 说谁赢了。
 */
/** 你的子落下之后，对方的子至少过这么久才落。 */
export const REPLY_PAUSE_MS = 400
/** 连成五子之后，从落子算起过这么久才开始圈。 */
export const WIN_RING_START_MS = 180
/** 五个圈（与五下敲击）之间的间隔。 */
export const WIN_RING_STEP_MS = 90
/** 连成五子到说出谁赢了。 */
export const RESULT_PAUSE_MS = 700
