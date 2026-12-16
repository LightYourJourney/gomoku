import { performance } from 'node:perf_hooks'
import { analyzeFast, threatScoreWith } from '../../src/ai/patterns'
import { candidateMoves } from '../../src/ai/candidates'
import { findForcedWin } from '../../src/ai/threat'
import { runEngine } from './engine'
import { judgeTacticCase } from './goals'
import { metaLines, type RunMeta } from './meta'
import { proveForcingWin } from './prover'
import { mean, num, pct, rate } from './stats'
import type { TacticCaseResult } from './types'
import { pointKey } from './types'
import type { SuiteEntry } from './tactics-run'

function selectEntries(suite: readonly SuiteEntry[], ids: readonly string[]): SuiteEntry[] {
  return ids.map((id) => {
    const found = suite.find((entry) => entry.position.id === id)
    if (found === undefined) throw new Error(`未知题：${id}`)
    return found
  })
}

export const SEARCH_QUALITY_IDS: readonly string[] = [
  'win-open-four-horizontal',
  'win-over-block',
  'block-single-horizontal',
  'open-three-to-open-four',
  'double-three-cross',
  'four-three-basic',
  'four-three-truncation',
  'double-four-cross',
  'defend-open-three',
  'quiet-midgame',
]

export interface LadderRow {
  readonly positionId: string
  readonly formal: boolean
  readonly depth: number
  readonly moveKey: string | null
  readonly correct: boolean | null
  readonly score: number
  readonly nodes: number
  readonly ttHits: number
  readonly reason: string
  readonly wallMs: number
  readonly acceptedMoves: readonly string[]
}

export interface LadderSummary {
  readonly depth: number
  readonly cases: number
  readonly formal: number
  readonly correct: number
  readonly accuracy: number | null
  readonly sameAsFinal: number
  readonly changedFromPrevious: number
  readonly meanNodes: number
  readonly meanTtHits: number
}

export interface DepthLadderResult {
  readonly ids: readonly string[]
  readonly depths: readonly number[]
  readonly config: { readonly width: number; readonly threatPlies: number; readonly transposition: boolean; readonly clock: 'fixed' }
  readonly rows: readonly LadderRow[]
  readonly summary: readonly LadderSummary[]
}

export function runDepthLadder(suite: readonly SuiteEntry[], ids = SEARCH_QUALITY_IDS, depths = [1, 2, 3, 4, 5]): DepthLadderResult {
  const selected = selectEntries(suite, ids)
  const config = { width: 8, threatPlies: 0, transposition: true, clock: 'fixed' as const }
  const rows: LadderRow[] = []

  for (const entry of selected) {
    for (const depth of depths) {
      const startedAt = performance.now()
      const outcome = runEngine(entry.board, entry.position.player, {
        difficulty: 'medium',
        clock: 'fixed',
        maxDepth: depth,
        width: config.width,
        threatPlies: config.threatPlies,
        transposition: config.transposition,
      })
      const wallMs = performance.now() - startedAt
      const ok = 'error' in outcome ? null : outcome.move
      const moveKey = ok === null ? null : pointKey(ok)
      const correct = entry.derived.formal
        ? moveKey !== null && entry.derived.accepted.some((point) => pointKey(point) === moveKey)
        : null
      rows.push({
        positionId: entry.position.id,
        formal: entry.derived.formal,
        depth,
        moveKey,
        correct,
        score: 'error' in outcome ? 0 : outcome.score ?? 0,
        nodes: 'error' in outcome ? 0 : outcome.nodes,
        ttHits: 'error' in outcome ? 0 : outcome.ttHits,
        reason: 'error' in outcome ? 'engine-error' : outcome.reason,
        wallMs,
        acceptedMoves: entry.derived.accepted.map(pointKey),
      })
    }
  }

  const finalDepth = depths[depths.length - 1]!
  const summary: LadderSummary[] = depths.map((depth) => {
    const atDepth = rows.filter((row) => row.depth === depth)
    const formalRows = atDepth.filter((row) => row.formal)
    const previousDepth = depth - 1
    const prevRows = rows.filter((row) => row.depth === previousDepth)
    let changed = 0
    let sameFinal = 0
    for (const row of atDepth) {
      const final = rows.find((item) => item.positionId === row.positionId && item.depth === finalDepth)
      if (final !== undefined && final.moveKey === row.moveKey) sameFinal++
      if (previousDepth >= 1) {
        const prev = prevRows.find((item) => item.positionId === row.positionId)
        if (prev !== undefined && prev.moveKey !== row.moveKey) changed++
      }
    }
    return {
      depth,
      cases: atDepth.length,
      formal: formalRows.length,
      correct: formalRows.filter((row) => row.correct === true).length,
      accuracy: rate(formalRows.filter((row) => row.correct === true).length, formalRows.length),
      sameAsFinal: sameFinal,
      changedFromPrevious: changed,
      meanNodes: mean(atDepth.map((row) => row.nodes)) ?? 0,
      meanTtHits: mean(atDepth.map((row) => row.ttHits)) ?? 0,
    }
  })

  return { ids, depths, config, rows, summary }
}

export interface WidthRow {
  readonly positionId: string
  readonly width: number
  readonly moveKey: string | null
  readonly correct: boolean | null
  readonly nodes: number
  readonly reason: string
  readonly error?: string
  readonly acceptedMoves: readonly string[]
}

export interface WidthSummary {
  readonly width: number
  readonly formal: number
  readonly correct: number
  readonly accuracy: number | null
  readonly wrongIds: readonly string[]
  readonly errors: number
}

export interface WidthSweepResult {
  readonly depth: number
  readonly widths: readonly number[]
  readonly ids: readonly string[]
  readonly rows: readonly WidthRow[]
  readonly summary: readonly WidthSummary[]
}

export function runWidthSweep(
  suite: readonly SuiteEntry[],
  options: { depths: readonly number[]; widths?: readonly number[]; ids?: readonly string[] },
): WidthSweepResult[] {
  const widths = options.widths ?? [4, 6, 8, 10, 12, 14, 20, 30]
  const selected =
    options.ids === undefined ? suite.filter((entry) => entry.derived.formal) : selectEntries(suite, options.ids)

  return options.depths.map((depth) => {
    const rows: WidthRow[] = []
    for (const entry of selected) {
      for (const width of widths) {
        const outcome = runEngine(entry.board, entry.position.player, {
          difficulty: 'medium',
          clock: 'fixed',
          maxDepth: depth,
          width,
          threatPlies: 0,
          transposition: true,
        })
        const isError = 'error' in outcome
        const move = isError ? null : outcome.move
        const moveKey = move === null ? null : pointKey(move)
        rows.push({
          positionId: entry.position.id,
          width,
          moveKey,
          correct: entry.derived.formal
            ? moveKey !== null && entry.derived.accepted.some((point) => pointKey(point) === moveKey)
            : null,
          nodes: isError ? 0 : outcome.nodes,
          reason: isError ? 'engine-error' : outcome.reason,
          ...(isError ? { error: outcome.error } : {}),
          acceptedMoves: entry.derived.accepted.map(pointKey),
        })
      }
    }
    const summary: WidthSummary[] = widths.map((width) => {
      const formalRows = rows.filter((row) => row.width === width && row.correct !== null)
      const correct = formalRows.filter((row) => row.correct === true).length
      return {
        width,
        formal: formalRows.length,
        correct,
        accuracy: rate(correct, formalRows.length),
        wrongIds: formalRows.filter((row) => row.correct === false).map((row) => row.positionId),
        errors: formalRows.filter((row) => row.reason === 'engine-error').length,
      }
    })
    return { depth, widths, ids: selected.map((entry) => entry.position.id), rows, summary }
  })
}

export interface TtRow {
  readonly positionId: string
  readonly transposition: boolean
  readonly moveKey: string | null
  readonly nodes: number
  readonly ttHits: number
  readonly wallMs: number
  readonly reason: string
  readonly error?: string
}

export interface TtSummary {
  readonly positionId: string
  readonly sameMove: boolean
  readonly nodesOn: number
  readonly nodesOff: number
  readonly nodeRatio: number | null
  readonly ttHitsOn: number
}

export interface TtResult {
  readonly depth: number
  readonly width: number
  readonly rows: readonly TtRow[]
  readonly summary: readonly TtSummary[]
}

export function runTtEffect(
  suite: readonly SuiteEntry[],
  ids: readonly string[] = [
    'open-three-to-open-four',
    'double-three-cross',
    'four-three-truncation',
    'defend-open-three',
    'quiet-midgame',
  ],
): TtResult {
  const depth = 4
  const width = 10
  const selected = selectEntries(suite, ids)
  const rows: TtRow[] = []
  for (const entry of selected) {
    for (const transposition of [true, false]) {
      const startedAt = performance.now()
      const outcome = runEngine(entry.board, entry.position.player, {
        difficulty: 'medium',
        clock: 'fixed',
        maxDepth: depth,
        width,
        threatPlies: 0,
        transposition,
      })
      const wallMs = performance.now() - startedAt
      const isError = 'error' in outcome
      rows.push({
        positionId: entry.position.id,
        transposition,
        moveKey: isError || outcome.move === null ? null : pointKey(outcome.move),
        nodes: isError ? 0 : outcome.nodes,
        ttHits: isError ? 0 : outcome.ttHits,
        wallMs,
        reason: isError ? 'engine-error' : outcome.reason,
        ...(isError ? { error: outcome.error } : {}),
      })
    }
  }
  const summary: TtSummary[] = selected.map((entry) => {
    const on = rows.find((row) => row.positionId === entry.position.id && row.transposition)!
    const off = rows.find((row) => row.positionId === entry.position.id && !row.transposition)!
    const bothOk = on.reason !== 'engine-error' && off.reason !== 'engine-error'
    return {
      positionId: entry.position.id,
      sameMove: bothOk && on.moveKey !== null && on.moveKey === off.moveKey,
      nodesOn: on.nodes,
      nodesOff: off.nodes,
      nodeRatio: off.nodes === 0 ? null : on.nodes / off.nodes,
      ttHitsOn: on.ttHits,
    }
  })
  return { depth, width, rows, summary }
}

export interface ThreatRow {
  readonly positionId: string
  readonly formal: boolean
  readonly maxPlies: number
  readonly budgetMs: number
  readonly found: boolean
  readonly outcome: 'found' | 'not-found' | 'deadline-exceeded'
  readonly moveKey: string | null
  readonly plies: number
  readonly nodes: number
  readonly elapsedMs: number
  readonly hitDeadline: boolean
  readonly inDerivedAccepted: boolean | null
  readonly proverConfirmed: boolean | null
  readonly proverLimited: boolean | null
  readonly derivedAccepted: readonly string[]
}

export interface ThreatResult {
  readonly configs: readonly { readonly maxPlies: number; readonly budgetMs: number }[]
  readonly rows: readonly ThreatRow[]
}

export function runThreatEffect(
  suite: readonly SuiteEntry[],
  configs: readonly { readonly maxPlies: number; readonly budgetMs: number }[] = [
    { maxPlies: 5, budgetMs: 1000 },
    { maxPlies: 9, budgetMs: 1000 },
    { maxPlies: 13, budgetMs: 1000 },
  ],
): ThreatResult {
  const rows: ThreatRow[] = []
  for (const entry of suite) {
    for (const config of configs) {
      const startedAt = performance.now()
      const deadline = startedAt + config.budgetMs
      const result = findForcedWin(entry.board, entry.position.player, {
        maxPlies: config.maxPlies,
        allowThrees: false,
        deadline,
        now: () => performance.now(),
      })
      const elapsedMs = performance.now() - startedAt
      const moveKey = result.move === null ? null : pointKey(result.move)
      const inAccepted =
        moveKey === null || !entry.derived.formal
          ? null
          : entry.derived.accepted.some((point) => pointKey(point) === moveKey)
      let proverConfirmed: boolean | null = null
      let proverLimited: boolean | null = null
      if (result.move !== null) {
        const proof = proveForcingWin(entry.board, entry.position.player, {
          maxPlies: config.maxPlies,
          requiredFirst: result.move,
          nodeLimit: 2_000_000,
        })
        proverLimited = proof.limited
        proverConfirmed = proof.limited ? null : proof.wins
      }
      const hitDeadline = elapsedMs >= config.budgetMs
      const outcome: ThreatRow['outcome'] =
        result.move !== null ? 'found' : hitDeadline ? 'deadline-exceeded' : 'not-found'
      rows.push({
        positionId: entry.position.id,
        formal: entry.derived.formal,
        maxPlies: config.maxPlies,
        budgetMs: config.budgetMs,
        found: result.move !== null,
        outcome,
        moveKey,
        plies: result.plies,
        nodes: result.nodes,
        elapsedMs,
        hitDeadline,
        inDerivedAccepted: inAccepted,
        proverConfirmed,
        proverLimited,
        derivedAccepted: entry.derived.accepted.map(pointKey),
      })
    }
  }
  return { configs, rows }
}

export interface BudgetRow {
  readonly difficulty: string
  readonly positionId: string
  readonly budgetMs: number
  readonly moveKey: string | null
  readonly legal: boolean
  readonly reason: string
  readonly depth: number
  readonly nodes: number
  readonly elapsedMs: number
  readonly timeoutClass: string
  readonly verdict: string
  readonly passed: boolean | null
}

export interface BudgetSweepResult {
  readonly ids: readonly string[]
  readonly budgets: readonly number[]
  readonly rows: readonly BudgetRow[]
}

export function runBudgetSweep(
  suite: readonly SuiteEntry[],
  ids: readonly string[] = ['quiet-midgame', 'double-three-cross', 'four-three-truncation'],
  budgets: readonly number[] = [1, 10, 50, 200, 1000],
): BudgetSweepResult {
  const rows: BudgetRow[] = []
  for (const entry of selectEntries(suite, ids)) {
    const id = entry.position.id
    for (const budgetMs of budgets) {
      const outcome = runEngine(entry.board, entry.position.player, {
        difficulty: 'expert',
        clock: 'real',
        budgetMs,
      })
      const judged: TacticCaseResult = judgeTacticCase(entry.position, entry.board, entry.derived, outcome)
      rows.push({
        difficulty: 'expert',
        positionId: id,
        budgetMs,
        moveKey: judged.moveKey,
        legal: judged.legalMove,
        reason: judged.reason,
        depth: judged.depth,
        nodes: judged.nodes,
        elapsedMs: judged.elapsedMs,
        timeoutClass: judged.timeoutClass,
        verdict: judged.verdict,
        passed: judged.correct,
      })
    }
  }
  return { ids, budgets, rows }
}

export interface RankingProbeTop {
  readonly moveKey: string
  readonly score: number
}

export interface RankingProbe {
  readonly positionId: string
  readonly player: 1 | 2
  readonly targetKey: string
  readonly targetScore: number
  readonly targetOwnScore: number
  readonly targetOpponentScore: number
  readonly candidateCount: number
  readonly rank: number
  readonly aboveCount: number
  readonly widths: readonly number[]
  readonly inWidth: Readonly<Record<string, boolean>>
  readonly top: readonly RankingProbeTop[]
}

/** 排序诊断（不参与答案判定）：记录指定目标的排序分、名次与宽度包含情况。 */
export function runRankingProbes(
  suite: readonly SuiteEntry[],
  targets: readonly { readonly id: string; readonly move: { readonly x: number; readonly y: number } }[] = [
    { id: 'four-three-truncation', move: { x: 5, y: 7 } },
    { id: 'four-three-basic', move: { x: 5, y: 7 } },
  ],
): RankingProbe[] {
  const widths = [6, 10, 12, 14, 20, 30, 40]
  const probes: RankingProbe[] = []
  for (const target of targets) {
    const entry = suite.find((item) => item.position.id === target.id)
    if (entry === undefined) continue
    const { position, board } = entry
    const opponent = position.player === 1 ? 2 : 1
    const rows = candidateMoves(board).map((point) => {
      const own = threatScoreWith(board, point, position.player, analyzeFast(board, point, position.player))
      const opp = threatScoreWith(board, point, opponent, analyzeFast(board, point, opponent))
      return { point, key: pointKey(point), own, opp, score: own + opp }
    })
    rows.sort((a, b) => b.score - a.score)
    const targetKey = pointKey(target.move)
    const index = rows.findIndex((row) => row.key === targetKey)
    if (index === -1) continue
    const row = rows[index]!
    const inWidth: Record<string, boolean> = {}
    for (const width of widths) inWidth[String(width)] = index + 1 <= width
    probes.push({
      positionId: target.id,
      player: position.player,
      targetKey,
      targetScore: row.score,
      targetOwnScore: row.own,
      targetOpponentScore: row.opp,
      candidateCount: rows.length,
      rank: index + 1,
      aboveCount: rows.filter((item) => item.score > row.score).length,
      widths,
      inWidth,
      top: rows.slice(0, 10).map((item) => ({ moveKey: item.key, score: item.score })),
    })
  }
  return probes
}

export interface SearchQualityPayload {
  readonly meta: RunMeta
  readonly depthLadder: DepthLadderResult
  readonly widthSweeps: readonly WidthSweepResult[]
  readonly ttEffect: TtResult
  readonly threatEffect: ThreatResult
  readonly budgetSweep: BudgetSweepResult
  readonly rankingProbes: readonly RankingProbe[]
}

export function renderSearchQualityMarkdown(payload: SearchQualityPayload): string {
  const { meta, depthLadder, widthSweeps, ttEffect, threatEffect, budgetSweep, rankingProbes } = payload
  const lines: string[] = [
    '# Phase 13A 搜索质量实验结果',
    '',
    ...metaLines(meta),
    '',
    '固定深度实验使用确定性时钟（`clock=fixed`），预算不构成约束；不同深度的着法差异直接反映搜索深度的影响。',
    '',
    '## 1. 固定深度阶梯（去掉算杀，宽度 8）',
    '',
    `题集（${depthLadder.ids.length} 题）：${depthLadder.ids.map((id) => `\`${id}\``).join('、')}`,
    '',
    '| 深度 | 正式题 | 正确 | 正确率 | 与最深结果一致 | 较上一层改变 | 平均节点 | 平均置换命中 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...depthLadder.summary.map(
      (row) =>
        `| ${row.depth} | ${row.formal} | ${row.correct} | ${pct(row.accuracy)} | ${row.sameAsFinal}/${row.cases} | ` +
        `${row.changedFromPrevious} | ${num(row.meanNodes)} | ${num(row.meanTtHits)} |`,
    ),
    '',
    '逐题（深度 → 着法与正确性）：',
    '',
    '| 题 | ' + depthLadder.depths.map((depth) => `深度 ${depth}`).join(' | ') + ' |',
    '| --- | ' + depthLadder.depths.map(() => '---').join(' | ') + ' |',
    ...depthLadder.ids.map((id) => {
      const cells = depthLadder.depths.map((depth) => {
        const row = depthLadder.rows.find((item) => item.positionId === id && item.depth === depth)
        if (row === undefined) return '—'
        const mark = row.correct === null ? '·' : row.correct ? '✓' : '✗'
        return `${row.moveKey === null ? '—' : `(${row.moveKey})`} ${mark}`
      })
      return `| \`${id}\` | ${cells.join(' | ')} |`
    }),
    '',
    '## 2. 宽度扫描（去掉算杀，固定深度）',
    '',
  ]

  for (const sweep of widthSweeps) {
    lines.push(
      `### 深度 ${sweep.depth}（${sweep.summary[0]?.formal ?? sweep.ids.length} 道正式题）`,
      '',
      '| 宽度 | 正确 | 正确率 | 错误题 | 引擎异常 |',
      '| --- | --- | --- | --- | --- |',
      ...sweep.summary.map(
        (row) =>
          `| ${row.width} | ${row.correct}/${row.formal} | ${pct(row.accuracy)} | ${
            row.wrongIds.length === 0 ? '—' : row.wrongIds.map((id) => `\`${id}\``).join('、')
          } | ${row.errors} |`,
      ),
      '',
    )
  }

  lines.push(
    '## 2.1 四三排序诊断（不参与答案判定）',
    '',
    '用引擎自己的排序分（`threatScoreWith` 攻防相加）给全部候选排序，只用于解释「为什么目标被截断」；' +
      '题目对错仍由独立证明器判定。',
    '',
    '| 题 | 目标 | 目标总分 | 己方分 | 对方分 | 候选数 | 名次 | 严格更高分候选 | 宽度包含 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rankingProbes.map(
      (probe) =>
        `| \`${probe.positionId}\` | (${probe.targetKey}) | ${probe.targetScore} | ${probe.targetOwnScore} | ` +
        `${probe.targetOpponentScore} | ${probe.candidateCount} | ${probe.rank} | ${probe.aboveCount} | ` +
        `${probe.widths.map((width) => `${width}:${probe.inWidth[String(width)] ? '含' : '截'}`).join(' ')} |`,
    ),
    '',
    ...rankingProbes.map(
      (probe) =>
        `- \`${probe.positionId}\` 前 10 名：` +
        probe.top.map((item) => `(${item.moveKey})=${item.score}`).join('、'),
    ),
    '',
  )

  lines.push(
    '## 3. 置换表效果（固定深度 4、宽度 10、无算杀）',
    '',
    '| 题 | 着法一致 | 开表节点 | 关表节点 | 节点比 | 开表命中 |',
    '| --- | --- | --- | --- | --- | --- |',
    ...ttEffect.summary.map(
      (row) =>
        `| \`${row.positionId}\` | ${row.sameMove ? '是' : '否'} | ${row.nodesOn} | ${row.nodesOff} | ` +
        `${row.nodeRatio === null ? '—' : row.nodeRatio.toFixed(2)} | ${row.ttHitsOn} |`,
    ),
    '',
    '## 4. 算杀（VCF）效果与误报检查',
    '',
    '预算 1000 ms / 次；`proverConfirmed` 用独立证明器的连续冲四模型复核引擎声称的杀棋首手。' +
      '若结果为空且耗尽了预算，记为“达预算边界/未完成”，不能当成“找不到杀”。',
    '',
  )
  for (const config of threatEffect.configs) {
    const rows = threatEffect.rows.filter((row) => row.maxPlies === config.maxPlies)
    const found = rows.filter((row) => row.found)
    const unconfirmed = found.filter((row) => row.proverConfirmed === false)
    lines.push(
      `### 算杀上界 ${config.maxPlies} 手`,
      '',
      `- 找到强制胜：${found.length}/${rows.length}；达预算边界未完成：${rows.filter((row) => row.outcome === 'deadline-exceeded').length}`,
      `- 找到但独立证明器未证实（连续冲四模型内）：${unconfirmed.length}` +
        (unconfirmed.length === 0
          ? ''
          : `：${unconfirmed.map((row) => `\`${row.positionId}\`→(${row.moveKey})`).join('、')}`),
      '',
      '| 题 | 结果 | 着法 | 手数 | 节点 | 耗时 ms | 在可接受集 | 证明器证实 |',
      '| --- | --- | --- | --- | --- | --- | --- | --- |',
      ...rows.map(
        (row) =>
          `| \`${row.positionId}\` | ${
            row.outcome === 'found'
              ? '找到'
              : row.outcome === 'deadline-exceeded'
                ? '达预算边界'
                : '无杀'
          } | ${row.moveKey === null ? '—' : `(${row.moveKey})`} | ${row.plies} | ${row.nodes} | ${row.elapsedMs.toFixed(1)} | ${
            row.inDerivedAccepted === null ? '—' : row.inDerivedAccepted ? '是' : '否'
          } | ${
            row.proverLimited === true
              ? '截断'
              : row.proverConfirmed === null
                ? '—'
                : row.proverConfirmed
                  ? '是'
                  : '否'
          } |`,
      ),
      '',
    )
  }

  lines.push(
    '## 5. 时间预算与超时兜底（专家档参数，真实时钟）',
    '',
    '| 题 | 预算 ms | 合法 | 原因 | 深度 | 节点 | 耗时 ms | 超时分类 | 判定 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...budgetSweep.rows.map(
      (row) =>
        `| \`${row.positionId}\` | ${row.budgetMs} | ${row.legal ? '是' : '否'} | ${row.reason} | ` +
        `${row.depth} | ${row.nodes} | ${row.elapsedMs} | ${row.timeoutClass} | ${
          row.passed === null ? '诊断' : row.passed ? '通过' : '失败'
        } |`,
    ),
    '',
    '## 局限',
    '',
    '- 固定深度阶梯只覆盖 10 个代表局面，不能代表所有局面；它回答的是这些局面上的决策如何随深度变化。',
    '- 算杀效果实验里的 `proverConfirmed` 仅限连续冲四模型；`false` 表示独立证明器在该模型内未证实，不自动等于引擎误报（还可能是证明层数不足）。',
    '- 真实时钟的预算实验受负载影响，1 ms 等极限预算的数字只作行为诊断。',
    '',
  )
  return lines.join('\n')
}
