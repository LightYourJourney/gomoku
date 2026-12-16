/**
 * Phase 13B.0 专用：用进程 CPU 时间（`process.cpuUsage`）量微基准。
 *
 * 高负载机器上墙钟会被调度空档拉长；CPU 时间反映当前进程实际消耗的
 * user+system 时间。它仍然是诊断性量级，不是干净基线。
 */

export interface CpuMeasurement {
  readonly minUs: number
  readonly medianUs: number
  readonly maxUs: number
  readonly calls: number
}

export interface MeasureCpuOptions {
  readonly warmup?: number
  readonly batches?: number
  readonly inner?: number
}

export function cpuNowUs(): number {
  const usage = process.cpuUsage()
  return usage.user + usage.system
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]!
}

export function measureCpuUs(fn: () => void, options: MeasureCpuOptions = {}): CpuMeasurement {
  const warmup = options.warmup ?? 50
  const batches = options.batches ?? 7
  const inner = options.inner ?? 50

  for (let i = 0; i < warmup; i++) fn()

  const perCall: number[] = []
  for (let batch = 0; batch < batches; batch++) {
    const startedAt = cpuNowUs()
    for (let i = 0; i < inner; i++) fn()
    const elapsedUs = cpuNowUs() - startedAt
    perCall.push(elapsedUs / inner)
  }

  return {
    minUs: Math.min(...perCall),
    medianUs: median(perCall),
    maxUs: Math.max(...perCall),
    calls: batches * inner,
  }
}
