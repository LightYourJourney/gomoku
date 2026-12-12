import { useId, useState, type RefObject } from 'react'
import { HINT_BUDGET_MS } from '../../ai/difficulty'
import type { Confidence, MoveSuggestion, ThreatKind, Urgency } from '../../ai/types'
import { formatPoint } from '../../lib/coords'
import { CONFIDENCE_LABELS } from '../../lib/confidence-labels'
import { cx } from '../../lib/cx'
import { DEFINED_THREATS, THREAT_GLOSSARY, threatLabel, type DefinedThreat } from '../../learn/shape-labels'
import { Button } from '../ui/Button'
import { InfoButton } from '../ui/InfoDisclosure'
import { Panel } from '../ui/Panel'
import { useFocusHandoff } from '../ui/useFocusHandoff'

const URGENCY_LABELS: Record<Urgency, { label: string; tone: string }> = {
  win: { label: '必胜', tone: 'bg-accent-soft text-accent' },
  mustBlock: { label: '必须防守', tone: 'bg-danger-soft text-danger' },
  danger: { label: '危险', tone: 'bg-warn-soft text-warn' },
  // 没事就不抢眼：只留弱色文字，不带底色
  normal: { label: '无紧急威胁', tone: 'text-faint' },
}

/** 展示多少个候选。与引擎侧的候选上限一致。 */
const MAX_SHOWN = 3

export interface HintPanelProps {
  /** 按推荐度降序。null 表示还没求过提示。 */
  candidates: readonly MoveSuggestion[] | null
  urgency: Urgency | null
  /** 这份提示（第一个候选）是怎么来的：捷径、搜满、限时内搜完若干层，还是贪心兜底。 */
  confidence: Confidence | null
  thinking: boolean
  error: string | null
  onClear: () => void
  /**
   * 「收起」之后焦点去哪。「收起」会连同候选一起卸载，焦点随之掉到 `<body>`；
   * 它收起的是「求提示」要来的东西，所以调用方把工具栏上那颗「求提示」传进来。
   */
  focusAfterClear?: RefObject<HTMLElement | null>
  /**
   * 「?」里每种棋型旁的「去学这一课」。参数是课程 id（`learn/lessons.ts`）。
   * 不传就不渲染按钮——定义照给，只是没有出口。
   */
  onOpenLesson?: (lessonId: string) => void
  /**
   * 第一次打开时的引导。非空、且没有候选、不在计算、没有错误时，空状态换成一句规则加「去教学」。
   * 「是不是第一次」由调用方判（它得读偏好），面板不关心；传 `null` / 不传就是原来的空状态。
   */
  intro?: { onOpenLearn: () => void } | null
  /**
   * 对局已结束。结束后「求提示」是禁用的，空状态就不再教它怎么用（也不放首访引导）；
   * 已有的候选照常显示。默认 `false`。
   */
  gameOver?: boolean
}

/** 候选行右侧的来源标签：第 1 个是引擎这次搜索选中的那一手，后两个是按棋型静态分排出的备选。 */
const SOURCE_LABELS = { engine: '引擎选择', fallback: '按棋型补充' } as const

/**
 * 「怎么求提示」那两句，引导与旧空状态共用。写成一个字符串而不是 JSX 里两行文字：
 * JSX 把换行折成一个半角空格，句号后就多出「。 」。
 */
const HOW_TO_HINT = '用棋盘下方的「求提示」让引擎给出三个推荐着法，棋盘上会用编号标出。提示只做分析，不会替你落子。'

const CIRCLED_DIGITS = ['①', '②', '③'] as const

/** 候选行右侧的来源标签。补充候选两边都没有棋型时直说，不叫「补充」。 */
function sourceLabel(rank: number, { attack, defense }: MoveSuggestion): string {
  if (rank === 1) return SOURCE_LABELS.engine
  return attack === 'none' && defense === 'none' ? '此处还没有棋型' : SOURCE_LABELS.fallback
}

function Candidate({ suggestion, rank }: { suggestion: MoveSuggestion; rank: number }) {
  const { move, attack, defense } = suggestion

  return (
    <li
      data-testid={`hint-candidate-${move.x}-${move.y}`}
      className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-surface-2 px-3 py-2"
    >
      <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-accent text-xs font-bold text-accent-fg">
        {rank}
      </span>
      <span className="text-sm font-semibold tabular-nums text-fg">
        {formatPoint(move)}
      </span>
      <span className="flex flex-wrap gap-1 text-xs">
        {attack !== 'none' && (
          <span className="rounded-md bg-accent-soft px-2 py-0.5 text-accent">
            进攻 {threatLabel(attack)}
          </span>
        )}
        {defense !== 'none' && (
          <span className="rounded-md bg-warn-soft px-2 py-0.5 text-warn">
            防守 {threatLabel(defense)}
          </span>
        )}
      </span>
      {/* 原始分数不在默认层：它是棋型静态分，不是搜索结论，放在这里会被读成「引擎的评分」（F2）。 */}
      <span className="ml-auto text-xs text-faint">
        {sourceLabel(rank, suggestion)}
      </span>
    </li>
  )
}

/** 候选里出现过的棋型（进攻或防守，`none` 除外），由强到弱、每种只出现一次。 */
function shapesIn(suggestions: readonly MoveSuggestion[]): DefinedThreat[] {
  const seen = new Set<ThreatKind>()
  for (const { attack, defense } of suggestions) {
    seen.add(attack)
    seen.add(defense)
  }
  return DEFINED_THREATS.filter((kind) => seen.has(kind))
}

/**
 * 提示的**结果**面板。
 *
 * **入口不在这里。** 「求提示」是棋盘下方工具栏上的一颗按钮（`ControlBar`）：
 * 任务书 §四 要求把常用操作收到棋盘附近，同时「不得导致同一请求被多个入口重复触发」。
 * 所以本面板只展示候选、紧急度，以及一个「收起」；结论、静态分、棋型定义都在「?」后面。
 *
 * 默认层只放玩家决策要用的东西：候选与来源、紧急度，以及**需要提醒**的结论
 * （`partial` / `fallback`）。`complete` / `shortcut` 没什么要提醒的，进「?」。
 */
export function HintPanel({
  candidates,
  urgency,
  confidence,
  thinking,
  error,
  onClear,
  focusAfterClear,
  onOpenLesson,
  intro,
  gameOver = false,
}: HintPanelProps) {
  const [showInfo, setShowInfo] = useState(false)
  const handoff = useFocusHandoff()
  const infoId = useId()
  const shown = (candidates ?? []).slice(0, MAX_SHOWN)
  const badge = urgency === null ? null : URGENCY_LABELS[urgency]
  const showConfidence = confidence !== null && shown.length > 0
  const confidenceNeedsNotice = confidence === 'partial' || confidence === 'fallback'
  const shapes = shapesIn(shown)
  const scoresAllEqual = shown.length > 1 && shown.every((suggestion) => suggestion.score === shown[0]!.score)

  const confidenceLine =
    confidence === null ? null : (
      <p
        data-testid="hint-confidence"
        className={cx(
          'rounded-lg px-3 py-2 text-sm',
          confidence === 'fallback' ? 'bg-warn-soft text-warn' : 'bg-surface-2 text-muted',
        )}
      >
        {/* 不带层数：层数这类搜索指标不在提示里出现。只有贪心兜底要警示。 */}
        结论：{CONFIDENCE_LABELS[confidence]}
        {confidence === 'fallback' && '，不保证最优'}
      </p>
    )

  return (
    <Panel
      title="AI 提示"
      bodyClassName="space-y-3"
      actions={
        <>
          {/* 紧急度徽章在标题行、「?」左边（F11）；没有候选就没有紧急度可说 */}
          {shown.length > 0 && badge !== null && (
            <span
              data-testid="hint-urgency"
              className={cx('rounded-full px-3 py-1 text-xs font-medium', badge.tone)}
            >
              {badge.label}
            </span>
          )}
          {/* 与 AI 引擎面板同一条规矩：没有候选就没有可展开的东西，不摆空壳 */}
          {showConfidence && (
            <InfoButton
              open={showInfo}
              onToggle={() => setShowInfo((value) => !value)}
              label="提示是怎么算出来的"
              controls={showInfo ? infoId : undefined}
            />
          )}
        </>
      }
    >

      {/* 不设 `role="alert"`：失败由对战页的棋盘播报区念（`BoardAnnouncer`），这里再念一遍就重复了。 */}
      {error !== null && (
        <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}

      {thinking ? (
        <p className="text-sm text-muted">正在计算提示…</p>
      ) : shown.length === 0 ? (
        error === null &&
        !gameOver &&
        (intro ? (
          <div className="space-y-2 text-sm text-muted">
            <p>黑先，横、竖、斜任一方向连成五子即胜，不设禁手。</p>
            <p>{HOW_TO_HINT}</p>
            <Button variant="secondary" onClick={intro.onOpenLearn}>
              去教学
            </Button>
          </div>
        ) : (
          <p className="text-sm text-faint">{HOW_TO_HINT}</p>
        ))
      ) : (
        <ul className="space-y-2">
          {shown.map((suggestion, index) => (
            <Candidate
              key={`${suggestion.move.x},${suggestion.move.y}`}
              suggestion={suggestion}
              rank={index + 1}
            />
          ))}
        </ul>
      )}

      {/* 只有需要提醒的结论留在默认层；其余的在「?」里。 */}
      {showConfidence && confidenceNeedsNotice && confidenceLine}

      {/*
        「收起」排在候选之后（F20）：它是读完之后的动作，放在最前面既抢在内容前被读到、
        也把候选推离标题。焦点交接（`useFocusHandoff`）与位置无关，不变。
      */}
      {shown.length > 0 && (
        <div className="flex">
          <Button
            variant="ghost"
            size="sm"
            onClick={(event) => {
              handoff(event.currentTarget, () => focusAfterClear?.current ?? null)
              onClear()
            }}
            aria-label="收起提示"
          >
            收起
          </Button>
        </div>
      )}

      {/*
        「?」里的内容。其中**预算毫秒数**一句，是 `DESIGN.md` §7.4 的禁用清单点名的
        「内部参数（预算毫秒数、候选宽度）」——原先无条件挂在面板底部；
        Phase 02 把它收成「只在真有候选时出现」，Phase 03 收进「?」。
      */}
      {showConfidence && showInfo && (
        <div id={infoId} className="space-y-3 border-t border-border pt-3 text-sm leading-relaxed text-faint">
          {!confidenceNeedsNotice && confidenceLine}

          {/* 几个分数一模一样时这一行没有信息量，不显示（F12） */}
          {!scoresAllEqual && (
            <p data-testid="hint-scores">
              棋型静态分：
              {shown.map((suggestion, index) => `${CIRCLED_DIGITS[index]} ${suggestion.score}`).join(' ')}
              。只按棋型算，不是搜索结论。
            </p>
          )}

          {shapes.length > 0 && (
            <div className="space-y-2">
              <p className="font-medium text-muted">本次出现的棋型</p>
              <ul className="space-y-2">
                {shapes.map((kind) => {
                  const { definition, lessonId } = THREAT_GLOSSARY[kind]
                  return (
                    <li key={kind} data-testid={`hint-glossary-${kind}`} className="flex flex-col items-start gap-1">
                      <span>
                        <span className="font-medium text-muted">{threatLabel(kind)}</span>：{definition}
                      </span>
                      {onOpenLesson !== undefined && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => onOpenLesson(lessonId)}
                          aria-label={`去学这一课：${threatLabel(kind)}`}
                        >
                          去学这一课
                        </Button>
                      )}
                    </li>
                  )
                })}
              </ul>
            </div>
          )}

          {/* 一个字符串：JSX 里分两行写的文字，换行会被折成一个半角空格（「互不占用。 它只是建议」） */}
          <p>
            {`提示用 ${HINT_BUDGET_MS} ms 的短预算单独算一遍，与 AI 正式走子的搜索互不占用。它只是建议，不保证最优；局面一变（落子、悔棋、重开）标记就会自动清空。`}
          </p>
          <p>焦点在棋盘上时，按 H 求提示、U 悔棋。</p>
        </div>
      )}
    </Panel>
  )
}
