import { DIFFICULTY_LABELS, DIFFICULTY_PARAMS } from '../../src/ai/difficulty'
import type { Difficulty } from '../../src/ai/types'
import { runExperiment } from '../strength/match'
import type { Engine, GameRecord, PairedGameSet } from '../strength/types'
import { searchStats, summarize, type SearchStats, type StrengthSummary } from '../strength/stats'
import { runEngine } from './engine'
import { metaLines, type RunMeta } from './meta'
import { num, pct } from './stats'
import { openingClass, type EvalOpening } from './openings'

export interface MatchEngineConfig {
  readonly id: string
  readonly label: string
  readonly difficulty: Difficulty
  readonly clock: 'real' | 'fixed'
  readonly maxDepth?: number
  readonly budgetMs?: number
  readonly width?: number
  readonly threatPlies?: number
  readonly threatThrees?: boolean
  readonly transposition?: boolean
  readonly threatEval?: boolean
  readonly extensionMaxPlies?: number
  readonly retainPartialRoot?: boolean
}

function createMatchEngine(config: MatchEngineConfig): Engine {
  if (config.clock === 'fixed' && config.maxDepth === undefined) {
    throw new Error(`引擎 ${config.id}：固定深度模式必须给 maxDepth`)
  }
  if (config.clock === 'real' && config.maxDepth !== undefined) {
    throw new Error(`引擎 ${config.id}：真实时钟模式不能覆盖 maxDepth`)
  }
  return {
    id: config.id,
    choose(board, player) {
      const outcome = runEngine(board, player, {
        difficulty: config.difficulty,
        clock: config.clock,
        ...(config.budgetMs === undefined ? {} : { budgetMs: config.budgetMs }),
        ...(config.clock === 'fixed' ? { maxDepth: config.maxDepth! } : {}),
        ...(config.width === undefined ? {} : { width: config.width }),
        ...(config.threatPlies === undefined ? {} : { threatPlies: config.threatPlies }),
        ...(config.threatThrees === undefined ? {} : { threatThrees: config.threatThrees }),
        ...(config.transposition === undefined ? {} : { transposition: config.transposition }),
        ...(config.threatEval === undefined ? {} : { threatEval: config.threatEval }),
        ...(config.extensionMaxPlies === undefined ? {} : { extensionMaxPlies: config.extensionMaxPlies }),
        ...(config.retainPartialRoot === undefined ? {} : { retainPartialRoot: config.retainPartialRoot }),
      })
      if ('error' in outcome) throw new Error(outcome.error)
      return { ...outcome }
    },
  }
}

export interface EvalMatchConfig {
  readonly a: MatchEngineConfig
  readonly b: MatchEngineConfig
  readonly openings: readonly EvalOpening[]
  readonly repeats: number
  readonly maxMoves: number
  readonly abortAfterMs?: number
  readonly seed?: number
}

export interface MatchPayload {
  readonly meta: RunMeta
  readonly a: MatchEngineConfig
  readonly b: MatchEngineConfig
  readonly openings: readonly EvalOpening[]
  readonly repeats: number
  readonly maxMoves: number
  readonly summary: StrengthSummary
  readonly search: { readonly a: SearchStats; readonly b: SearchStats }
  readonly games: readonly GameRecord[]
  readonly sets: readonly PairedGameSet[]
}

export function runEvalMatch(config: EvalMatchConfig): {
  readonly sets: PairedGameSet[]
  readonly summary: StrengthSummary
  readonly search: { readonly a: SearchStats; readonly b: SearchStats }
} {
  if (config.a.id === config.b.id) throw new Error('A 与 B 的 id 不能相同')
  if (config.a.clock !== config.b.clock) throw new Error('A 与 B 必须同为 real 或 fixed')
  if (config.openings.length === 0) throw new Error('开局集不能为空')
  if (new Set(config.openings.map((opening) => opening.id)).size !== config.openings.length) {
    throw new Error('开局 id 重复，若需重复对局请使用 repeats')
  }
  if (new Set(config.openings.map(openingClass)).size !== config.openings.length) {
    throw new Error('开局存在重复、旋转或镜像等价盘面，不能按独立开局计分')
  }
  const a = createMatchEngine(config.a)
  const b = createMatchEngine(config.b)
  const sets = runExperiment(a, b, {
    openings: config.openings,
    maxMoves: config.maxMoves,
    repeats: config.repeats,
    ...(config.abortAfterMs === undefined ? {} : { abortAfterMs: config.abortAfterMs }),
  })
  const summary = summarize(sets, config.a.id, config.b.id, {
    seed: config.seed ?? 0x9e3779b9,
  })
  const budgetOf = (spec: MatchEngineConfig): number | undefined => {
    if (spec.clock === 'fixed') return undefined
    return spec.budgetMs ?? DIFFICULTY_PARAMS[spec.difficulty].budgetMs
  }
  return {
    sets,
    summary,
    search: {
      a: searchStats(sets, config.a.id, budgetOf(config.a)),
      b: searchStats(sets, config.b.id, budgetOf(config.b)),
    },
  }
}

export function renderMatchMarkdown(payload: MatchPayload): string {
  const { meta, a, b, summary, search, openings, repeats, maxMoves } = payload
  const t = summary.tally
  const lines: string[] = [
    `# Phase 13A 配对赛：${a.id} vs ${b.id}`,
    '',
    ...metaLines(meta),
    '',
    '## 配置',
    '',
    '| 方 | 档位 | 模式 | 参数 |',
    '| --- | --- | --- | --- |',
    `| A | ${DIFFICULTY_LABELS[a.difficulty]} | ${a.clock}${a.clock === 'fixed' ? `（深度 ${a.maxDepth}）` : `（预算 ${a.budgetMs ?? DIFFICULTY_PARAMS[a.difficulty].budgetMs} ms）`} | ` +
      `宽度 ${a.width ?? DIFFICULTY_PARAMS[a.difficulty].width} · 算杀 ${a.threatPlies ?? DIFFICULTY_PARAMS[a.difficulty].threatPlies} 手 · 置换 ${a.transposition === false ? '关' : '开'} |`,
    `| B | ${DIFFICULTY_LABELS[b.difficulty]} | ${b.clock}${b.clock === 'fixed' ? `（深度 ${b.maxDepth}）` : `（预算 ${b.budgetMs ?? DIFFICULTY_PARAMS[b.difficulty].budgetMs} ms）`} | ` +
      `宽度 ${b.width ?? DIFFICULTY_PARAMS[b.difficulty].width} · 算杀 ${b.threatPlies ?? DIFFICULTY_PARAMS[b.difficulty].threatPlies} 手 · 置换 ${b.transposition === false ? '关' : '开'} |`,
    '',
    `开局 ${openings.length} 个 × 重复 ${repeats} 次 × 换色 2 局；手数上限 ${maxMoves}（达到上限记为 \`move-limit\`，不算和棋）。`,
    '',
    '开局：' + openings.map((o) => `\`${o.id}\``).join('、'),
    '',
    '## 结果',
    '',
    '| 指标 | 值 |',
    '| --- | --- |',
    `| 对局总数 | ${t.games} |`,
    `| 计分局 | ${t.scored} |`,
    `| A 胜 / B 胜 / 和 | ${t.aWins} / ${t.bWins} / ${t.draws} |`,
    `| **A 得分率** | **${pct(summary.scoreRate)}** |`,
    `| 95% 置信区间（按开局簇 Bootstrap） | ${
      summary.ci === null ? '样本不足' : `${pct(summary.ci.low)} – ${pct(summary.ci.high)}`
    }${summary.ci !== null && summary.ci.low === summary.ci.high ? '（退化：全部开局簇得分相同）' : ''} |`,
    `| 描述性 Elo 差（仅供参考） | ${summary.elo === null ? '—' : summary.elo.toFixed(0)} |`,
    '',
    '未完成 / 异常（不计入胜率）：' +
      `手数上限 ${t.moveLimit}、中止 ${t.aborted}、非法 ${t.illegalMove}、无着法 ${t.noMove}、` +
      `引擎异常 ${t.engineError}、环境错误 ${t.environmentError}。`,
    '',
    '### 先后手',
    '',
    '| 方 | 执 | 局数 | 胜 / 和 / 负 | 得分率 |',
    '| --- | --- | --- | --- | --- |',
    `| A | 黑 | ${summary.asBlack.games} | ${summary.asBlack.wins} / ${summary.asBlack.draws} / ${summary.asBlack.losses} | ${pct(summary.asBlack.scoreRate)} |`,
    `| A | 白 | ${summary.asWhite.games} | ${summary.asWhite.wins} / ${summary.asWhite.draws} / ${summary.asWhite.losses} | ${pct(summary.asWhite.scoreRate)} |`,
    `| B | 黑 | ${summary.bAsBlack.games} | ${summary.bAsBlack.wins} / ${summary.bAsBlack.draws} / ${summary.bAsBlack.losses} | ${pct(summary.bAsBlack.scoreRate)} |`,
    `| B | 白 | ${summary.bAsWhite.games} | ${summary.bAsWhite.wins} / ${summary.bAsWhite.draws} / ${summary.bAsWhite.losses} | ${pct(summary.bAsWhite.scoreRate)} |`,
    '',
    '### 逐开局',
    '',
    '| 开局 | 重复 | A 得分率 | A 执黑结局 | B 执黑结局 |',
    '| --- | --- | --- | --- | --- |',
    ...summary.perOpening.map(
      (row) =>
        `| ${row.opening} | ${row.repeats} | ${pct(row.aScoreRate)} | ${row.aBlackOutcomes} | ${row.bBlackOutcomes} |`,
    ),
    '',
    ...(summary.ci !== null && summary.ci.low === summary.ci.high
      ? [
          '',
          '> ⚠ 置信区间退化：所有开局簇的得分相同（例如全胜或全负），Bootstrap 不会给出不确定性上界。' +
            '小样本下请同时看局数，不要把 0%–0% 或 100%–100% 当作精确区间。',
        ]
      : []),
    '',
    '### 搜索指标',
    '',
    ...(a.clock === 'fixed' || b.clock === 'fixed'
      ? ['', '固定深度模式下时钟固定，耗时列恒为 0，不作性能解读。']
      : []),
    '',
    '| 方 | 着法 | 平均节点 | 中位节点 | 平均深度 | P50 ms | P90 ms | P95 ms | 超时率 | 捷径 | 置换命中 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...(
      [
        ['A', search.a],
        ['B', search.b],
      ] as const
    ).map(
      ([label, stats]) =>
        `| ${label} | ${stats.moves} | ${num(stats.avgNodes)} | ${stats.medianNodes} | ${num(stats.avgDepth, 2)} | ` +
        `${num(stats.medianElapsedMs)} | ${num(stats.p90ElapsedMs)} | ${num(stats.p95ElapsedMs)} | ` +
        `${pct(stats.timeoutRate)} | ${stats.shortcuts} | ${stats.ttHits} |`,
    ),
    '',
    '## 统计与局限',
    '',
    '- 得分率 = (胜 + 0.5×和) / 计分局；`move-limit`、`aborted` 与异常不计分。',
    '- 置信区间按开局簇 Bootstrap（2,000 次，种子固定）；同一开局的两局共享局面，不能按单局独立重采样。',
    '- 描述性 Elo 假设固定棋力差，小样本不能当客观等级；样本量小时区间会很宽。',
    '- 真实预算结果依赖机器与负载；固定深度结果不含时间预算，不能代表正式棋力。',
    '',
  ]
  return lines.join('\n')
}
