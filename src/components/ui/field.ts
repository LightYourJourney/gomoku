/**
 * 原生表单控件（`<select>`、文字类 `<input>`）的共用类名。规范见 `DESIGN_SYSTEM.md` §6.1。
 *
 * 只抽类名、不做组件：控件各自的 `value` / `onChange` / `aria-*` 差别很大，包一层组件只会多出一堆透传。
 * 此前编辑器、分享、分支弹窗各写各的，同一个面板里有 26px、36px、38px 三种高度。
 *
 * - `min-h-9`（36px）与 `Button` 的 `md` 同高，同排时对得齐；触屏上 `min-h-11`（44px）是真的加高，
 *   不像按钮那样用 `::after` 扩点击区——输入框的边框与底色就是它的外观，外观不到 44px 点击区也不该超出去。
 * - 焦点环不在这里写：沿用全站的 `:focus-visible`。
 * - 带 `w-full`：要定宽的（比如手数的数字框）在 `cx` 里用 `w-20!` 盖掉，或放进定宽的容器。
 */
export const FIELD_CLASS =
  'min-h-9 pointer-coarse:min-h-11 w-full rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm text-fg disabled:cursor-not-allowed disabled:opacity-40'
