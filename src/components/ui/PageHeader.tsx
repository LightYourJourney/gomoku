import type { ReactNode } from 'react'

export interface PageHeaderProps {
  title: string
  /** 标题右侧的计数或状态，例如「已完成 5 / 8 节」。 */
  meta?: ReactNode
  /** 标题下方的一段说明。 */
  description?: ReactNode
  /** 标题行右端的页面级入口（复盘页的「局面研究」）。窄屏放不下时折到标题下面。 */
  action?: ReactNode
}

/**
 * 页面标题区。教学 / 残局 / 复盘三个列表页共用。
 *
 * **必须 `flex-wrap`**：标题与右侧说明挤在同一行时，`flex` 会把标题压缩——
 * 复盘页原先就是「复」「盘」各占一行，两个字被拆成竖排。
 * 换行是这里唯一正确的降级方式，截断或缩小字号都会让页面标题失去意义。
 */
export function PageHeader({ title, meta, description, action }: PageHeaderProps) {
  return (
    <header className="mb-5">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        {/* 列表页的标题比详情页工具栏里的（20px）大一档：这里它是整页的题目，那边它挤在一行工具里 */}
        <h1 className="font-title text-2xl font-semibold tracking-tight text-fg">{title}</h1>
        {meta !== undefined && <span className="text-xs text-faint">{meta}</span>}
        {action !== undefined && <div className="ml-auto self-center">{action}</div>}
      </div>
      {description !== undefined && <p className="mt-2 text-body text-muted">{description}</p>}
    </header>
  )
}
