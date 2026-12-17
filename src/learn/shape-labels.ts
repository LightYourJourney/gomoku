import type { ThreatKind } from '../ai/patterns'
import type { ShapeKind } from './types'

/**
 * 棋型的中文名。
 *
 * 一套词汇，两个消费方：AI 提示面板显示「进攻 活四 / 防守 冲四」，判题的理由
 * 显示「这一手做出的是冲四，题目要求活四」。**两处必须用同一套说法**——
 * 玩家在同一局里看到两个名字指同一种棋型，只会以为自己在看两种东西。
 *
 * `ShapeKind` 是 `ThreatKind` 加上活二与眠二（教学要讲，但引擎的威胁判断里
 * 用不到），所以这张表覆盖两者。
 */
export const SHAPE_LABELS: Record<ShapeKind, string> = {
  five: '成五',
  openFour: '活四',
  four: '冲四',
  openThree: '活三',
  three: '眠三',
  openTwo: '活二',
  two: '眠二',
}

/**
 * 供 `ThreatKind` 使用。
 *
 * `ThreatKind` 比 `ShapeKind` 多一个 `'none'`（引擎的威胁判断需要一个「什么都
 * 没做出」的取值），它不是一种棋型，所以不在这张表里。
 */
export function threatLabel(kind: ThreatKind): string {
  return kind === 'none' ? '无' : SHAPE_LABELS[kind]
}

/** 有名字、有定义的棋型：`ThreatKind` 去掉 `'none'`（「什么都没做出」不是一种棋型，没有定义可写）。 */
export type DefinedThreat = Exclude<ThreatKind, 'none'>

/**
 * 每种棋型的一句定义，以及讲它的那一节课。
 *
 * 提示面板的「?」用它回答「候选旁边那个『冲四』是什么意思」，并把人领到课程里去。
 * 定义的措辞**取自课程正文**（`lessons.ts` 里「活三与眠三」「冲四与活四」等几节），
 * 不另起一套说法——同一个词在提示里和在课里讲得不一样，学棋的人会以为是两种东西。
 * 课程 id 是否真实存在由 `shape-labels.test.ts` 对着 `LESSONS` 守着。
 *
 * 提示里的「防守 冲四」说的是**对方**在这一点试放一子能做出的棋型，定义本身与攻防无关，所以只写棋型是什么。

 * **定义要与引擎的判定一致，不能只照着课程的「连着的」例子写**：引擎（`ai/patterns.ts` 的 `analyzeDirection`）
 * 按「试放之后有几个成五点」判棋型，隔子型（`BBB.B`、`BB.B`）照样算冲四 / 活三 / 眠三，
 * 且活三要求下一手真能补成活四（贴着墙或离对方子太近，两端「空着」也可能只是眠三）。
 * `shape-labels.test.ts` 用真实的 `analyzeDirection` 钉着这几句里关于「隔一格」的说法。
 * 该怎么防，是 `defense` 那节课的内容，这里不重复。
 */
export const THREAT_GLOSSARY: Record<DefinedThreat, { definition: string; lessonId: string }> = {
  five: { definition: '五个或更多同色棋子连成一线，这一方立刻获胜。', lessonId: 'rules' },
  openFour: {
    definition: '四颗子连成一线，两端都能补成五子。对手若不能直接赢，就来不及堵住两头。',
    lessonId: 'four',
  },
  four: {
    definition: '四颗子在一条线上（中间可以隔一格），但只有一个点能补成五子。对手若不能直接赢，就得堵住这个点。',
    lessonId: 'four',
  },
  openThree: {
    definition:
      '三颗子在一条线上（中间可以隔一格），两端空着、有地方展开。下一手就能补成活四，所以也要当回事。',
    lessonId: 'three',
  },
  three: {
    definition:
      '三颗子在一条线上（中间可以隔一格），但一头被堵，或空间不够。下一手最多只能做成冲四，对手一堵就没了。',
    lessonId: 'three',
  },
}

/** 展示顺序：由强到弱，与 `ThreatKind` 的声明顺序一致。 */
export const DEFINED_THREATS: readonly DefinedThreat[] = ['five', 'openFour', 'four', 'openThree', 'three']
