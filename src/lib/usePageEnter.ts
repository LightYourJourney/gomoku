import { useEffect, useState } from 'react'
import { motionClass } from './motion'

/**
 * 首屏那一次挂载过了没有。模块级的一个布尔量：第一块正文挂载之后翻成 true，再不回头。
 */
let firstPageMounted = false

/**
 * 站内换页时给新页面正文的动效类（`pageIn`：120ms 淡入）。
 *
 * **首屏不播**：首屏淡入只会让第一眼更慢。之后每换一页、或在页内从列表进到详情
 * （那也是一块新的正文挂载），才返回类名。类名在挂载时定一次，重渲染不变——
 * 否则首屏那块正文会在第一次重渲染时补播一遍。
 *
 * `placeholder`：这块正文只是「正在载入…」的占位（`PageLoading`）。它不淡入，也不算首屏已经挂过。
 */
export function usePageEnter(placeholder = false): string | undefined {
  const [className] = useState(() => (firstPageMounted && !placeholder ? motionClass('pageIn') : undefined))
  useEffect(() => {
    // 分块还在路上时的占位不算「一页」：它算的话，直接打开教学 / 残局 / 复盘地址的那一次首屏
    // 会因为占位先挂载而被当成换页，真页面出来时照样淡入
    if (!placeholder) firstPageMounted = true
  }, [placeholder])
  return className
}
