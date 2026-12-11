import { useId, useRef, useState } from 'react'
import type { AiInfo, SearchReason, ThreatKind } from '../../ai/types'
import { CONFIDENCE_LABELS, FALLBACK_WARNING } from '../../lib/confidence-labels'
import { formatPoint } from '../../lib/coords'
import { cx } from '../../lib/cx'
import { threatLabel } from '../../learn/shape-labels'
import { Button } from '../ui/Button'
import { InfoButton } from '../ui/InfoDisclosure'
import { Panel } from '../ui/Panel'
import { useFocusHandoff } from '../ui/useFocusHandoff'

/**
 * 「AI 为什么走了这一手」的**唯一**一张表，两个消费方共用：
 *
 * - `label` —— 技术详情里的短标签（原先的 `REASON_LABELS`）；
 * - `player` —— 默认层的自然语言。
 *
 * **合成一张表是有意的。** 拆成两份就是同一个 `SearchReason` 上的两套穷举映射，
 * 加一档只改一处、漏一处不会报错——那种错误要等到界面上两句话自相矛盾才被发现。
 *
 * `player` 这句话**只能由 `reason` 生成**，不许加任何引擎没说过的推断。
 * `reason` 的含义在 `src/ai/types.ts` 里逐条写着；任务书 §七 明令
 * 「禁止伪造胜率、精确度、绝对最佳着法或 AI 的自然语言推理过程」——
 * 所以这里没有「因为对手有活三」这类话，引擎没这么说，我们就不许这么写。
 */
const REASON_TEXT: Record<SearchReason, { label: string; player: string }> = {
  /*
   * `win` **不等于**「刚补成五子」。它有两个来源（`src/ai/search.ts` 的 `runSearch`）：
   *   1. 候选里这一步直接成五——对局当场结束，「补成五子」是实话；
   *   2. `findForcedWin`（算杀）返回的**取胜链首手**——那一手不必成五，
   *      对局也还没结束。
   * 实测过：盘面 `...BBB.........`（黑活三、无四）也返回 `reason: 'win'`。
   * 走的是哪条算杀路径、代价如何，以 `docs/AI_ENGINE.md` 的「算杀（VCF / VCT）」
   * 一节为准——**这里不复述**：初稿正是在五处复述它、五处一起写错。
   *
   * 所以文案要对**两种**都成立，且不许加引擎没说过的推断（任务书 §七
   * 「禁止伪造……AI 的自然语言推理过程」）。第一版写「补成了五子」对第 2 种是假话；
   * 第二版改的「走了它的**第一步**」对第 1 种是假话——那一手恰恰是**最后一步**。
   * 两版各对一半，合起来说明这条路径不该按「第几手」措辞。现在这句只说
   * **引擎算出了什么**，不承诺「棋盘上已经出现了什么」。
   *
   * `label` 原先是「直接取胜」，对第 2 种来源偏强（F-UI-23）。Phase 07 用
   * 最小修法关掉它：改成「算到必胜」——与 `player` 那句同一个承诺强度，不再
   * 暗示「这一手落下就赢」。原计划（`SearchResponse` 补 `plies`、按算杀手数
   * 分档）要给 `ai/` 加字段，超出 UI/UX 终审的范围，留给后续迭代。
   */
  win: { label: '算到必胜', player: 'AI 算出一条连成五子的必胜路线，走了这条路线上的下一手。' },
  block: { label: '必须防守', player: 'AI 在防守：你下一手能连成五子，它先堵住。' },
  /*
   * 不说「完整搜索」：入门档搜满的只有一层。说的是事实——这一档的深度搜完了。
   */
  search: { label: '搜索结果', player: 'AI 按这一档的深度搜完，选了这一手。' },
  opening: { label: '开局天元', player: '开局第一手，AI 占了天元。' },
  /*
   * `timeout` 只说「没搜满」，交出来的是什么要看深度（`confidenceOf`）：
   * 这一句是**搜完了若干层**的那种——迭代加深退回上一层的完整结果，不是兜底。
   * 一层都没搜完的那种另有一句（`FALLBACK_PLAYER_TEXT`）。
   * 两句都不写层数：默认层不出现搜索指标，层数在展开层的「搜索深度」里。
   */
  timeout: { label: '超时回退', player: '时间到了，AI 用的是已经搜完的那一层的结果。' },
  no_move: { label: '无棋可走', player: '棋盘已满，AI 没有可落子的位置。' },
}

const ENGINE_NOTE =
  '引擎跑在 Web Worker 里，用 Negamax + Alpha-Beta 迭代加深，配 Zobrist 置换表与杀手着法；' +
  '中级以上还会先跑一遍算杀（连续冲四）。「搜索深度」是已经完整搜完的层数——' +
  '时间预算不够时会退回上一层的结果，所以它不是固定的。'

/** 一层都没搜完时的玩家视图。它与警示条总是一起出现。 */
const FALLBACK_PLAYER_TEXT = '时间到了，AI 一层都没搜完，这一手只是粗略估计。'

export interface AiPanelProps {
  thinking: boolean
  info: AiInfo | null
  error: string | null
  /** AI 还没能落子。此时不给重试入口，玩家就只能重开或认输了。 */
  canRetry: boolean
  onRetry: () => void
  onDismissError: () => void
  /**
   * AI 这一手在**落子前**的盘面上的静态棋型：`attack` 是它这一手做成的，`defense` 是它挡住的、
   * 你在这一点本来能做出的。由调用方用提示同一套分析（`analyzePoint` + `dominantThreat`）算好传进来；
   * 不传或 `null` 就不说。双人模式没有这个面板，所以句子里的「你」成立。
   */
  moveShape?: { attack: ThreatKind; defense: ThreatKind } | null
}

/**
 * 这一手的棋型事实，一句话；两边都没有棋型时返回 `null`。
 *
 * 这与上面「`player` 只能由 `reason` 生成、不许加引擎没说过的推断」并不冲突：
 * 那条禁的是**编造理由**（「因为对手有活三」）。这一句不是理由，是对局面的**静态棋型分析结果**——
 * 这一点落下之后连成了什么、你在这一点本来能连成什么，是算得出、可复核的事实，
 * 而且只陈述「是什么」，不说「所以 AI 才这么走」。
 */
function moveShapeSentence(shape: { attack: ThreatKind; defense: ThreatKind }): string | null {
  const { attack, defense } = shape
  // 「做成了成五」「本能做成成五」读不通：成五就是连成五子
  const made = attack === 'five' ? '连成了五子' : `做成了${threatLabel(attack)}`
  /*
   * 防守那一半说的是「你在这一点**试放一子**能做成的棋型」（`defense` 是对方在这点的静态棋型），
   * 不是「你已经有一个」——所以写「占了你在这里本能做成 X 的点」，不写「挡住了你在这一点的 X」，
   * 后者会被读成盘上已经有一个 X。
   */
  const taken = `占了你在这里本能${defense === 'five' ? '连成五子' : `做成${threatLabel(defense)}`}的点`

  if (attack !== 'none' && defense !== 'none') return `这一手${made}，也${taken}。`
  if (attack !== 'none') return `这一手${made}。`
  if (defense !== 'none') return `这一手${taken}。`
  return null
}

/**
 * `numeric`：值是数字（深度、节点、耗时、评分）时才加等宽数字（`tabular-nums`）——
 * §3.1「等宽数字只用于数字与坐标」。它对中文没有效果，「判断」「结论」两格是中文，不挂这个类。
 */
function Stat({ label, value, numeric = false }: { label: string; value: string; numeric?: boolean }) {
  return (
    <div className="rounded-lg bg-surface-2 px-3 py-2">
      <div className="text-xs text-faint">{label}</div>
      <div className={cx('mt-1 text-xs text-fg', numeric && 'tabular-nums')}>{value}</div>
    </div>
  )
}

/**
 * AI 引擎面板。**两级信息**（任务书 §七）：
 *
 * - **默认层（玩家视图）**：一句人话，由真实的引擎输出（`reason` / `confidence`）生成，
 *   外加贪心兜底时必须出现的免责说明。不出现任何搜索指标。
 * - **展开层（技术详情）**：深度 / 节点 / 耗时 / 评分 / 判断 / 结论 + 算法说明，
 *   收在标题右侧的「?」后面，**展开状态不持久化**（`DESIGN.md` §7.4）。
 *
 * 为什么 `thinking` 那句改掉了「正在 Web Worker 中搜索」：§7.4 的禁用清单里
 * **第一个例子就是 Web Worker**，而任务书 §七 给默认层举的例是「AI 正在分析局面……」。
 * 实现细节本来就该在展开层。
 */
export function AiPanel({ thinking, info, error, canRetry, onRetry, onDismissError, moveShape }: AiPanelProps) {
  const [showInfo, setShowInfo] = useState(false)
  const infoId = useId()
  const hasResult = info !== null
  const shapeSentence = moveShape ? moveShapeSentence(moveShape) : null
  /*
   * 「知道了」按下去就卸载，焦点掉到 `<body>`。AI 还欠着一手时落到「重试」——
   * 那是这块提示里剩下的唯一操作；否则整块提示都没了，落回面板正文，
   * 读屏接着念 AI 现在的状态。
   */
  const handoff = useFocusHandoff()
  const retryRef = useRef<HTMLButtonElement>(null)
  const stateRef = useRef<HTMLDivElement>(null)

  return (
    <Panel
      title="AI 引擎"
      actions={
        // 没有结果就没什么可展开的——按钮跟着内容一起出现，不摆一个空壳
        hasResult ? (
          <InfoButton
            open={showInfo}
            onToggle={() => setShowInfo((value) => !value)}
            label="AI 引擎的技术详情"
            controls={showInfo ? infoId : undefined}
          />
        ) : undefined
      }
    >
      {/*
        重试入口的显隐只由 canRetry 决定，不能挂在「有没有错误消息」下面——
        玩家一点「知道了」，错误清了，可 AI 欠着的那一手还在，入口却跟着消失，
        对局就彻底卡死了。
      */}
      {(error !== null || canRetry) && (
        <div
          role="alert"
          className={cx(
            'mb-3 rounded-lg px-3 py-2 text-xs',
            error !== null ? 'bg-danger-soft text-danger' : 'bg-warn-soft text-warn',
          )}
        >
          <p className="break-words">{error ?? 'AI 还没落子，这一手需要重试。'}</p>
          {/*
            这两个是低权重操作，用 `ghost` 档。此前是裸 `<button>`＋下划线，
            命中区只有 24×16——**低于 WCAG 2.5.8 的 24px 下限**，
            而它们恰恰长在「出错了要恢复」这条路径上。
          */}
          <div className="mt-2 flex items-center gap-2">
            {canRetry && (
              <Button ref={retryRef} variant="ghost" size="sm" onClick={onRetry}>
                重试
              </Button>
            )}
            {error !== null && (
              <Button
                variant="ghost"
                size="sm"
                onClick={(event) => {
                  handoff(event.currentTarget, () => retryRef.current ?? stateRef.current)
                  onDismissError()
                }}
              >
                知道了
              </Button>
            )}
          </div>
        </div>
      )}

      <div ref={stateRef} tabIndex={-1} data-testid="ai-panel-state" className="outline-none">
        {thinking ? (
          <p className="py-2 text-body text-muted">AI 正在分析局面…</p>
        ) : info === null ? (
          <p className="py-2 text-xs text-faint">当前局面还没有 AI 的分析。</p>
        ) : (
          <div className="space-y-2">
            {/*
              落点单独成一句：任务书 §七 给玩家视图举的两个例子里就有一个是
              「推荐落点：H8」。

              这里**没有**「落点为空」的分支：`AiInfo.move` 的类型是 `Point`，
              `requestAiMove` 在写 `aiInfo` 之前就把 `no_move`（棋盘已满、`move: null`）
              挡掉了——所以这一句永远有坐标可报，不必防一个到不了的状态。
              守着这条不变量的用例在 `gameStore.test.ts`。
            */}
            <p className="text-body text-fg">
              <span data-testid="ai-player-view">
                {info.confidence === 'fallback' ? FALLBACK_PLAYER_TEXT : REASON_TEXT[info.reason].player}
              </span>
              落点{' '}
              <span data-testid="ai-move" className="font-semibold tabular-nums">
                {formatPoint(info.move)}
              </span>
              。
              {shapeSentence !== null && <span data-testid="ai-move-shape">{shapeSentence}</span>}
            </p>

            {/*
              贪心兜底的免责说明**恒在默认层**。任务书 §七：「禁止把启发式判断包装成确定性结论」。
              **只有 `fallback` 配它**——一层都没搜完、手里只有一步贪心的那种。
              超时但搜完了若干层（`partial`）不配：那是一次完整的浅一层搜索，此前把它也算进来，
              专家档约四成的着法都顶着这条警示。
            */}
            {info.confidence === 'fallback' && (
              <p className="rounded-lg bg-warn-soft px-3 py-2 text-xs text-warn">{FALLBACK_WARNING}</p>
            )}
          </div>
        )}
      </div>

      {hasResult && showInfo && (
        <div id={infoId} className="mt-3 space-y-3 border-t border-border pt-3">
          <div className="grid grid-cols-2 gap-2">
            <Stat label="判断" value={REASON_TEXT[info.reason].label} />
            <Stat label="结论" value={CONFIDENCE_LABELS[info.confidence]} />
            <Stat label="搜索深度" value={`${info.depth} 层`} numeric />
            <Stat label="搜索节点" value={String(info.nodes)} numeric />
            <Stat label="耗时" value={`${info.elapsedMs} ms`} numeric />
            <Stat label="局面评分" value={String(info.score)} numeric />
          </div>

          {/* 一个字符串而不是几行 JSX 文字：换行会被折成空格（「置换表与 杀手着法」） */}
          <p className="text-xs leading-relaxed text-faint">{ENGINE_NOTE}</p>
        </div>
      )}
    </Panel>
  )
}
