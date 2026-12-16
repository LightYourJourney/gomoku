import { loadavg } from 'node:os'
import { test } from 'vitest'
import { candidateMoves } from '../../src/ai/candidates'
import { createIncrementalEvaluator } from '../../src/ai/incrementalEvaluate'
import { analyzeFast, threatScoreWith } from '../../src/ai/patterns'
import { createTranspositionTable } from '../../src/ai/transposition'
import { idx, opponentOf } from '../../src/core/board'
import type { Player } from '../../src/core/types'
import { buildPhase13bWorkloads, type Phase13bCategory } from '../eval/phase13b-baseline'
import { buildMeta, metaLines, writeExperiment } from '../eval/meta'
import { measureCpuUs, type CpuMeasurement } from './cpuMeasure'
import { measureRetained, measureUs, sink } from './measure'

/**
 * Phase 13B.0 独立微基准：验证 CPU Profile 的热点并补齐 Worker 通信/内存量级。
 *
 * 与 CPU Profile 分开运行；这里的单价只用于同进程内比较/解释占比，
 * 高负载机器上的绝对微秒数不能当干净基线。
 */

const OUT_DIR = process.env.PHASE13B_OUT_DIR ?? 'bench/profile/phase13b-results'
const BOARD_IDS = ['opening-adjacent', 'quiet-midgame', 'four-three-truncation', 'four-three-basic', 'nearly-full-8-holes'] as const

interface MicroRow {
  readonly board: string
  readonly category: Phase13bCategory
  readonly name: string
  readonly divisor: number
  readonly minUs: number
  readonly medianUs: number
  readonly maxUs: number
  readonly calls: number
  readonly note: string
}

function loadTriple(): [number, number, number] {
  const load = loadavg()
  return [load[0] ?? 0, load[1] ?? 0, load[2] ?? 0]
}

test('Phase 13B.0 微基准、分配量与 Worker 通信代理', () => {
  const startedAt = new Date()
  const loadAtStart = loadTriple()
  const workloads = buildPhase13bWorkloads()
  const selected = BOARD_IDS.map((id) => {
    const found = workloads.find((workload) => workload.id === id)
    if (found === undefined) throw new Error(`未知局面 ${id}`)
    return found
  })
  const rows: MicroRow[] = []

  for (const workload of selected) {
    const board = workload.board
    const player: Player = workload.player
    const opponent = opponentOf(player)
    const points = candidateMoves(board)
    const indices = points.slice(0, 24).map((point) => idx(point.x, point.y))

    const add = (
      name: string,
      measurement: CpuMeasurement,
      divisor: number,
      note: string,
    ): void => {
      rows.push({
        board: workload.id,
        category: workload.category,
        name,
        divisor,
        minUs: measurement.minUs / divisor,
        medianUs: measurement.medianUs / divisor,
        maxUs: measurement.maxUs / divisor,
        calls: measurement.calls,
        note,
      })
    }

    add(
      'candidateMoves',
      measureCpuUs(() => {
        sink.value += candidateMoves(board).length
      }, { warmup: 20, batches: 5, inner: 50 }),
      1,
      '每次调用（含新建 seen 与 Point 数组；CPU 时间）',
    )

    add(
      'analyzeFast（单点单方）',
      measureCpuUs(() => {
        for (const point of points) {
          sink.value += analyzeFast(board, point, player).winningPoints.length
          sink.value += analyzeFast(board, point, opponent).winningPoints.length
        }
      }, { warmup: 5, batches: 5, inner: 10 }),
      points.length * 2,
      '遍历全部候选、双方各一次（CPU 时间）',
    )

    add(
      'analyzeFast + threatScoreWith（单点单方）',
      measureCpuUs(() => {
        for (const point of points) {
          sink.value += threatScoreWith(board, point, player, analyzeFast(board, point, player))
          sink.value += threatScoreWith(board, point, opponent, analyzeFast(board, point, opponent))
        }
      }, { warmup: 3, batches: 5, inner: 5 }),
      points.length * 2,
      '含 analyzeRuns 的三/二便宜口径（CPU 时间）',
    )

    const targetEntry = workload
    add(
      '根排序打分 + sort（一次全部候选）',
      measureCpuUs(() => {
        const scored = candidateMoves(board).map((point) => {
          const own = threatScoreWith(board, point, player, analyzeFast(board, point, player))
          const opp = threatScoreWith(board, point, opponent, analyzeFast(board, point, opponent))
          return { point, score: own + opp }
        })
        scored.sort((a, b) => b.score - a.score)
        sink.value += scored[0]?.score ?? 0
      }, { warmup: 2, batches: 5, inner: 3 }),
      1,
      `候选数 ${targetEntry.candidateCount}；复刻根排序公式（CPU 时间）`,
    )

    add(
      '增量评估器初始化',
      measureCpuUs(() => {
        sink.value += createIncrementalEvaluator(board).score(player)
      }, { warmup: 3, batches: 5, inner: 10 }),
      1,
      '创建 evaluator 并取一次分（每次搜索一次；CPU 时间）',
    )

    const evaluator = createIncrementalEvaluator(board)
    add(
      '增量评估 place + score + undo',
      measureCpuUs(() => {
        for (const cell of indices) {
          evaluator.place(cell, player)
          sink.value += evaluator.score(player)
          evaluator.undo()
        }
      }, { warmup: 5, batches: 5, inner: 30 }),
      Math.max(1, indices.length),
      `每步生命周期（抽样 ${indices.length} 个候选点；CPU 时间）`,
    )
  }

  // Worker 通信代理：Node structuredClone 与浏览器 postMessage 同为结构化克隆语义，
  // 这里只量序列化下界，不含线程调度与 Worker 启动。
  const board = selected.find((item) => item.id === 'quiet-midgame')!.board
  const request = {
    requestId: 1,
    gameVersion: 1,
    board,
    player: 1 as const,
    difficulty: 'expert' as const,
    purpose: 'play' as const,
  }
  const response = {
    requestId: 1,
    gameVersion: 1,
    move: { x: 7, y: 7 },
    score: 0,
    depth: 6,
    nodes: 10000,
    elapsedMs: 1200,
    confidence: 'partial' as const,
    reason: 'timeout' as const,
    candidates: [],
    urgency: 'normal' as const,
  }
  const requestClone = measureUs(() => {
    const cloned = structuredClone(request)
    sink.value += cloned.board.length
  }, { warmup: 200, batches: 7, inner: 1000 })
  const responseClone = measureUs(() => {
    const cloned = structuredClone(response)
    sink.value += cloned.nodes
  }, { warmup: 200, batches: 7, inner: 1000 })

  // 内存量级：增量评估器实例与置换表。
  let retainedEvaluators: ReturnType<typeof createIncrementalEvaluator>[] = []
  const evalMemory = measureRetained(() => {
    retainedEvaluators = Array.from({ length: 200 }, () => createIncrementalEvaluator(board))
    sink.value += retainedEvaluators.length
  })
  retainedEvaluators = []

  let retainedTables: ReturnType<typeof createTranspositionTable>[] = []
  const tableMemory = measureRetained(() => {
    const table = createTranspositionTable()
    for (let i = 0; i < 20_000; i++) {
      const hi = Math.imul(i + 1, 0x9e3779b1) >>> 0
      table.store({ hi, lo: i }, { lo: i, depth: 4, score: i, flag: 'exact', move: { x: i % 15, y: 0 } })
    }
    retainedTables.push(table)
    sink.value += table.size
  })
  retainedTables = []

  const meta = buildMeta({
    kind: 'phase13b-micro-profiling',
    command: `PHASE13B_OUT_DIR=${OUT_DIR} yarn vitest run --config vitest.profile.config.ts bench/profile/phase13b-micro.profile.ts`,
    config: {
      boards: BOARD_IDS,
      measure: 'min / median / max of batch averages',
      workerClone: 'Node structuredClone proxy (excludes worker scheduling/startup)',
    },
    seed: null,
    sampleSize: rows.length + 4,
    startedAt,
    loadAtStart,
    notes: [
      '引擎函数单价使用 process.cpuUsage（CPU 时间，减少高负载调度噪声）；Worker 克隆使用墙钟微基准。',
      '独立微基准与 CPU Profile 分开运行；负载下只比较量级/比值。',
      'Worker 通信仅测 structuredClone 下界，未在真实浏览器线程间量 postMessage。',
    ],
  })

  const payload = {
    meta,
    rows,
    workerCommunication: {
      requestCloneUs: { ...requestClone },
      responseCloneUs: { ...responseClone },
      requestBytes: JSON.stringify(request).length,
      responseBytes: JSON.stringify(response).length,
    },
    memory: {
      evaluatorPerInstanceHeapBytes: evalMemory.heap / 200,
      evaluatorRetainedHeap: evalMemory.heap,
      evaluatorExternalDelta: evalMemory.external,
      evaluatorGcAvailable: evalMemory.gcAvailable,
      transpositionPerEntryHeapBytes: tableMemory.heap / 20_000,
      transpositionRetainedHeap: tableMemory.heap,
      transpositionExternalDelta: tableMemory.external,
      transpositionEntries: 20_000,
      transpositionGcAvailable: tableMemory.gcAvailable,
    },
  }

  const markdown = [
    '# Phase 13B.0 独立微基准与通信/内存量级',
    '',
    ...metaLines(meta),
    '',
    '## 热点函数单价（CPU µs，按 divisor 归一）',
    '',
    '| 局面 | 操作 | 归一后 min | 中位 | max | divisor | 说明 |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...rows.map(
      (row) =>
        `| \`${row.board}\` | ${row.name} | ${row.minUs.toFixed(3)} | ${row.medianUs.toFixed(3)} | ` +
        `${row.maxUs.toFixed(3)} | ${row.divisor} | ${row.note} |`,
    ),
    '',
    '## Worker 通信代理（Node `structuredClone`）',
    '',
    `- 请求对象（棋盘 ${request.board.length} 字节，JSON 近似 ${JSON.stringify(request).length} 字节）：` +
      `中位 ${requestClone.medianUs.toFixed(2)} µs / 次（min ${requestClone.minUs.toFixed(2)}）。`,
    `- 响应对象（JSON 近似 ${JSON.stringify(response).length} 字节）：中位 ${responseClone.medianUs.toFixed(2)} µs / 次。`,
    '- 这只是结构化克隆的下界，不含浏览器 Worker 线程调度、启动与序列化实现差异；相对 250–2600 ms 预算可忽略。',
    '',
    '## 内存量级（强制 GC 后 heapUsed 差值）',
    '',
    `- 增量评估器：200 个实例 heap 增量 ${evalMemory.heap} B，约 ${(evalMemory.heap / 200).toFixed(0)} B/实例` +
      `（external 差值为 ${evalMemory.external} B，受分配器/GC 噪声影响不稳定，不计入）。`,
    `- 置换表：20,000 条 heap 增量 ${tableMemory.heap} B，约 ${(tableMemory.heap / 20_000).toFixed(0)} B/条` +
      `（Map + 条目对象 + move 对象；external 差值为 ${tableMemory.external} B，不计入）。`,
    '',
  ].join('\n')

  const written = writeExperiment('phase13b-micro', payload, markdown, OUT_DIR)
  console.log('\n=== Phase 13B.0 独立微基准 ===')
  for (const row of rows) {
    console.log(
      `${row.board}\t${row.name}\tmin ${row.minUs.toFixed(2)} µs\tmedian ${row.medianUs.toFixed(2)} µs`,
    )
  }
  console.log(
    `Worker clone 中位：请求 ${requestClone.medianUs.toFixed(2)} µs，响应 ${responseClone.medianUs.toFixed(2)} µs`,
  )
  console.log(`结果：${written.jsonPath}\n      ${written.markdownPath}`)
}, 900_000)
