import { useEffect, useState } from 'react'

/** 露出多少算「看得见」：过半。只露一条边、或只露出标题与第一组控件，都还要靠这个入口滚过去。 */
const MIN_RATIO = 0.5

/**
 * 页面上 `id` 那个元素此刻在不在视口里。`enabled` 为假、元素不存在、或环境没有
 * `IntersectionObserver`（jsdom、很老的浏览器）都是 `false`——调用方拿它决定「要不要多给一个入口」，
 * 不知道就当看不见，多给总比少给安全。
 */
export function useInView(id: string, enabled: boolean): boolean {
  const [seen, setSeen] = useState(false)

  useEffect(() => {
    const target = enabled ? document.getElementById(id) : null
    if (target === null || typeof IntersectionObserver === 'undefined') return
    // `threshold` 必须给：默认只在「露出 / 完全移出」那一刻回调，露出多少够不够就没人再算了
    const observer = new IntersectionObserver(
      (entries) => {
        const last = entries[entries.length - 1]
        if (last !== undefined) setSeen(last.isIntersecting && last.intersectionRatio >= MIN_RATIO)
      },
      { threshold: MIN_RATIO },
    )
    observer.observe(target)
    return () => {
      observer.disconnect()
      setSeen(false)
    }
  }, [id, enabled])

  return enabled && seen
}
