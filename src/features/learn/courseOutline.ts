import type { Lesson } from '../../learn/types'
import type { LearningProgress } from '../../persist/progress'

/**
 * 课程的分阶段展示。
 *
 * **这是展示层的分组，不是内容层的事实。** 所以它住在 `features/learn/` 而不是
 * `learn/lessons.ts`：内容层由 `content.test.ts` 守着，往里加一个「这课属于哪一组」
 * 就等于让内容替界面表态（`AGENTS.md` 的依赖方向也是这么分的：
 * `features → learn` 单向）。
 *
 * 分组的依据是**课程实际讲什么**（任务书 §二 也要求以现有内容为准）：
 * 规则与二 → 三与四 → 双威胁与防守 → 组合与算杀。**不改写任何课程事实来迁就分组。**
 */
export interface Stage {
  readonly id: string
  readonly title: string
  readonly lessonIds: readonly string[]
}

export const STAGES: readonly Stage[] = [
  { id: 'basics', title: '基础入门', lessonIds: ['rules', 'two'] },
  { id: 'shapes', title: '棋型进阶', lessonIds: ['three', 'four'] },
  { id: 'tactics', title: '攻防策略', lessonIds: ['double', 'defense'] },
  { id: 'combat', title: '综合实战', lessonIds: ['combo', 'vcf'] },
]

/**
 * 「继续学习」指向谁：**第一节还没做完的**；全做完了就是 `allDone`。
 *
 * **这里刻意不看 `lastVisited`**。「接着上次那节」由 `navigationStore` 负责：点顶栏进教学
 * 直接展开那节课，从课里回到列表则把它清成 `null`。列表页带着一个有效的 `lastVisited`
 * 出现只剩直达 / 刷新 `/learn` 这类情形——地址说要看列表，推荐照旧只看谁没做完。
 *
 * 顺带这也意味着推荐稳定：**复习已完成的课时，顶部不会推荐那节已经做完的课**——
 * 「看谁没做完」天然排除了它。
 */
export type NextUp = { readonly kind: 'lesson'; readonly id: string } | { readonly kind: 'allDone' }

export function resolveNext(lessons: readonly Lesson[], progress: LearningProgress): NextUp {
  const done = new Set(progress.completedLessons)
  const firstOpen = lessons.find((lesson) => !done.has(lesson.id))

  return firstOpen === undefined ? { kind: 'allDone' } : { kind: 'lesson', id: firstOpen.id }
}
