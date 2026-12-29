import { DIFFICULTIES, DIFFICULTY_LABELS, DIFFICULTY_PARAMS } from '../../src/ai/difficulty'
import type { Difficulty } from '../../src/ai/types'
import type { Board } from '../../src/core/types'
import { runEngine } from './engine'
import { boardLinesOf, deriveGoal, judgeTacticCase, type EngineOutcome } from './goals'
import type { RunMeta } from './meta'
import { metaLines } from './meta'
import { TACTICS } from './tactics'
import type {
  DerivedGoal,
  EvalPosition,
  TacticCaseResult,
  TacticTierReport,
} from './types'
import { pointKey, pointLabel } from './types'

export interface SuiteEntry {
  readonly position: EvalPosition
  readonly board: Board
  readonly derived: DerivedGoal
}

export interface SuiteEntrySummary {
  readonly id: string
  readonly category: string
  readonly tags: readonly string[]
  readonly player: 1 | 2
  readonly formal: boolean
  readonly goal: EvalPosition['goal']
  readonly proofDepth: number
  readonly proofBasis: string
  readonly acceptedMoves: readonly string[]
  readonly proofNodes: number
  readonly proofLimited: boolean
  readonly source: string
  readonly note: string
  readonly lines: readonly string[]
}

export function buildSuite(positions: readonly EvalPosition[] = TACTICS): SuiteEntry[] {
  return positions.map((position) => {
    const board = boardLinesOf(position)
    return { position, board, derived: deriveGoal(position, board) }
  })
}

export function summarizeSuite(suite: readonly SuiteEntry[]): SuiteEntrySummary[] {
  return suite.map(({ position, derived }) => ({
    id: position.id,
    category: position.category,
    tags: position.tags,
    player: position.player,
    formal: derived.formal,
    goal: position.goal,
    proofDepth: derived.proofDepth,
    proofBasis: derived.basis,
    acceptedMoves: derived.accepted.map(pointKey),
    proofNodes: derived.nodes,
    proofLimited: derived.limited,
    source: position.source,
    note: position.note,
    lines: position.lines,
  }))
}

export interface TacticsRunOptions {
  readonly clock?: 'real' | 'fixed'
  readonly fixedDepth?: number
  readonly width?: number
  readonly threatPlies?: number
  readonly threatThrees?: boolean
  readonly transposition?: boolean
  /** 实验覆盖：显式关闭/开启威胁感知叶子评估；缺省沿用 `searchOptionsFor` 默认。 */
  readonly threatEval?: boolean
  /** 实验覆盖：显式关闭/开启部分根着法保留时间管理；缺省沿用默认。 */
  readonly retainPartialRoot?: boolean
  readonly budgetOverride?: number
}

export function runTacticsTier(
  entry: SuiteEntry,
  difficulty: Difficulty,
  options: TacticsRunOptions = {},
): TacticCaseResult {
  const { position, board, derived } = entry
  const params = DIFFICULTY_PARAMS[difficulty]
  const clock = options.clock ?? 'real'
  const budgetMs =
    clock === 'fixed' ? null : (options.budgetOverride ?? position.budgetMs ?? params.budgetMs)
  const outcome: EngineOutcome = runEngine(board, position.player, {
    difficulty,
    clock,
    ...(clock === 'fixed'
      ? { maxDepth: options.fixedDepth ?? params.depth }
      : { budgetMs: budgetMs ?? params.budgetMs }),
    ...(options.width === undefined ? {} : { width: options.width }),
    ...(options.threatPlies === undefined ? {} : { threatPlies: options.threatPlies }),
    ...(options.threatThrees === undefined ? {} : { threatThrees: options.threatThrees }),
    ...(options.transposition === undefined ? {} : { transposition: options.transposition }),
    ...(options.threatEval === undefined ? {} : { threatEval: options.threatEval }),
    ...(options.retainPartialRoot === undefined ? {} : { retainPartialRoot: options.retainPartialRoot }),
  })
  return {
    ...judgeTacticCase(position, board, derived, outcome),
    budgetMs,
    clock,
  }
}

export function aggregateTier(
  difficulty: Difficulty,
  budgetMs: number | null,
  cases: readonly TacticCaseResult[],
): TacticTierReport {
  const formalCases = cases.filter((item) => item.formal)
  return {
    difficulty,
    label: DIFFICULTY_LABELS[difficulty],
    budgetMs,
    cases,
    formal: formalCases.length,
    passed: formalCases.filter((item) => item.verdict === 'pass').length,
    strictPassed: formalCases.filter(
      (item) =>
        item.verdict === 'pass' &&
        item.timeoutClass !== 'timeout-fallback-depth0' &&
        item.timeoutClass !== 'search-depth0',
    ).length,
    failed: formalCases.filter((item) => item.verdict === 'fail').length,
    diagnostic: cases.filter((item) => item.verdict === 'diagnostic').length,
    legal: cases.filter((item) => item.legalMove).length,
    timeouts: cases.filter((item) => item.timedOut).length,
    timeoutCompletedDepth: cases.filter((item) => item.timeoutClass === 'timeout-completed-depth').length,
    timeoutFallbackDepth0: cases.filter((item) => item.timeoutClass === 'timeout-fallback-depth0').length,
  }
}

export function runAllTiers(
  suite: readonly SuiteEntry[],
  options: TacticsRunOptions = {},
): TacticTierReport[] {
  return DIFFICULTIES.map((difficulty) => {
    const params = DIFFICULTY_PARAMS[difficulty]
    const budgetMs =
      options.clock === 'fixed' ? null : (options.budgetOverride ?? params.budgetMs)
    const cases = suite.map((entry) => runTacticsTier(entry, difficulty, options))
    return aggregateTier(difficulty, budgetMs, cases)
  })
}

export interface TacticsPayload {
  readonly meta: RunMeta
  readonly suite: readonly SuiteEntrySummary[]
  readonly tiers: readonly TacticTierReport[]
}

const SYMBOL = { pass: '✓', fail: '✗', diagnostic: '·' } as const

function formatAccepted(keys: readonly string[]): string {
  if (keys.length === 0) return '—'
  const shown = keys.slice(0, 4).map((key) => `(${key})`)
  return keys.length > 4 ? `${shown.join(' ')} …（共 ${keys.length} 个）` : shown.join(' ')
}

function categoryTable(suite: readonly SuiteEntrySummary[]): string[] {
  const categories = [...new Set(suite.map((item) => item.category))]
  const lines: string[] = [
    '| 类别 | 题数 | 正式 | 诊断 | 证明深度（正式） | 示例 |',
    '| --- | --- | --- | --- | --- | --- |',
  ]
  for (const category of categories) {
    const list = suite.filter((item) => item.category === category)
    const formal = list.filter((item) => item.formal)
    const depths = [...new Set(formal.map((item) => item.proofDepth))].sort((a, b) => a - b)
    lines.push(
      `| ${category} | ${list.length} | ${formal.length} | ${list.length - formal.length} | ` +
        `${depths.length === 0 ? '—' : depths.map((d) => `${d} 手`).join(' / ')} | ` +
        `${list.map((item) => `\`${item.id}\``).join('、')} |`,
    )
  }
  return lines
}

function tierTable(tiers: readonly TacticTierReport[]): string[] {
  return [
    '| 档位 | 正式题 | 通过 | 严格通过（排除零层兜底） | 失败 | 诊断 | 合法着法 | 超时（完成层 / 兜底） | 预算 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...tiers.map(
      (tier) =>
        `| ${tier.label} | ${tier.formal} | ${tier.passed} | ${tier.strictPassed} | ${tier.failed} | ${tier.diagnostic} | ` +
        `${tier.legal}/${tier.cases.length} | ${tier.timeouts}（${tier.timeoutCompletedDepth} / ${tier.timeoutFallbackDepth0}） | ` +
        `${tier.budgetMs === null ? '固定深度' : `${tier.budgetMs} ms`} |`,
    ),
  ]
}

function categoryMatrix(
  suite: readonly SuiteEntrySummary[],
  tiers: readonly TacticTierReport[],
): string[] {
  const categories = [...new Set(suite.filter((item) => item.formal).map((item) => item.category))]
  const formalByCategory = new Map(
    categories.map((category) => [
      category,
      suite.filter((item) => item.formal && item.category === category).map((item) => item.id),
    ]),
  )
  const lines: string[] = [
    `| 档位 | ${categories.join(' | ')} |`,
    `| --- | ${categories.map(() => '---').join(' | ')} |`,
  ]
  for (const tier of tiers) {
    const byId = new Map(tier.cases.map((item) => [item.positionId, item]))
    lines.push(
      `| ${tier.label} | ${categories
        .map((category) => {
          const ids = formalByCategory.get(category) ?? []
          const cases = ids.map((id) => byId.get(id)!).filter((item) => item !== undefined)
          const pass = cases.filter((item) => item.verdict === 'pass').length
          return `${pass}/${cases.length}`
        })
        .join(' | ')} |`,
    )
  }
  return lines
}

function perPositionTable(
  suite: readonly SuiteEntrySummary[],
  tiers: readonly TacticTierReport[],
): string[] {
  const lines: string[] = [
    '| 题 | 类别 | 正式 | 目标/证明 | 可接受答案 | 证明节点 |',
    '| --- | --- | --- | --- | --- | --- |',
  ]
  for (const item of suite) {
    lines.push(
      `| \`${item.id}\` | ${item.category} | ${item.formal ? '是' : '否'} | ` +
        `${item.goal.kind}${item.formal ? ` · ${item.proofDepth} 手` : ''} | ` +
        `${formatAccepted(item.acceptedMoves)} | ${item.proofNodes}${item.proofLimited ? '（截断）' : ''} |`,
    )
  }
  lines.push('', '逐题矩阵（✓ 通过 / ✗ 失败 / · 诊断不计分）：', '')
  lines.push(`| 档位 | ${suite.map((item) => `\`${item.id}\``).join(' | ')} |`)
  lines.push(`| --- | ${suite.map(() => '---').join(' | ')} |`)
  for (const tier of tiers) {
    const byId = new Map(tier.cases.map((item) => [item.positionId, item]))
    lines.push(
      `| ${tier.label} | ${suite.map((item) => SYMBOL[byId.get(item.id)!.verdict]).join(' | ')} |`,
    )
  }
  return lines
}

export function renderTacticsMarkdown(payload: TacticsPayload): string {
  const { meta, suite, tiers } = payload
  const lines: string[] = [
    '# Phase 13A 战术评测结果',
    '',
    ...metaLines(meta),
    '',
    '## 题库覆盖',
    '',
    ...categoryTable(suite),
    '',
    '## 档位汇总',
    '',
    ...tierTable(tiers),
    '',
    '超时分类：`timeout-completed-depth` = 超时但保留了已完整搜完的层；`timeout-fallback-depth0` = 一层都没搜完，只有贪心兜底。',
    '',
    '## 分类正确率（正式题）',
    '',
    ...categoryMatrix(suite, tiers),
    '',
    '## 失败明细',
    '',
  ]

  const failures = tiers.flatMap((tier) =>
    tier.cases
      .filter((item) => item.verdict === 'fail')
      .map(
        (item) =>
          `- ${tier.label}｜\`${item.positionId}\`｜期望 ${item.expectedLabel}｜实际 ${
            item.move === null ? '无' : pointLabel(item.move)
          }｜${item.reason} / depth ${item.depth} / ${item.elapsedMs} ms`,
      ),
  )
  lines.push(...(failures.length === 0 ? ['无。'] : failures))

  lines.push('', '## 诊断题（不计正式正确率）', '')
  const diagnosticRows: string[] = [
    '| 档位 | 题 | 实际着法 | 合法 | 防守画像 / 备注 |',
    '| --- | --- | --- | --- | --- |',
  ]
  for (const tier of tiers) {
    for (const item of tier.cases.filter((tierCase) => !tierCase.formal)) {
      let note = ''
      if (item.defense !== undefined) {
        note =
          `对手成五点 ${item.defense.opponentImmediateThreats}，堵住 ${item.defense.blocksImmediateThreats}，` +
          `分类 ${item.defense.classification}`
      } else if (item.claimedForcedWin !== undefined) {
        note =
          `宣称必胜=${item.claimedForcedWin ? '是' : '否'}` +
          (item.proverLimited === true
            ? '（独立证明器节点上限截断，未能复核）'
            : item.unverifiedWinClaim === true
              ? '（独立证明器未证实）'
              : '')
      }
      diagnosticRows.push(
        `| ${tier.label} | \`${item.positionId}\` | ${
          item.move === null ? '无' : pointLabel(item.move)
        } | ${item.legalMove ? '是' : '否'} | ${note || '—'} |`,
      )
    }
  }
  lines.push(...diagnosticRows)

  lines.push('', '## 逐题答案与矩阵', '', ...perPositionTable(suite, tiers))
  lines.push(
    '',
    '## 局限',
    '',
    '- 一手术题不等于对局棋力；正式题只覆盖可被独立证明的有限层结论。',
    '- 证明器使用半径 4 的相关点与显式手数上界；超出证明深度的真解会被记作失败并需人工复核。',
    '- 真实时钟结果受机器负载影响；确定性结果需要在固定时钟模式下复跑。',
    '- 诊断题不计入通过率；必败题没有「正确着法」，只记录防守画像。',
    '',
  )
  return lines.join('\n')
}

