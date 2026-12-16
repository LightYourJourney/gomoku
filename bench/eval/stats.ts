/** 评测统计小工具：最近秩分位数与分布汇总。 */

export interface Distribution {
  readonly count: number
  readonly min: number
  readonly median: number
  readonly p50: number
  readonly p90: number
  readonly p95: number
  readonly max: number
  readonly mean: number
}

export function percentile(values: readonly number[], fraction: number): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const rank = Math.ceil(fraction * sorted.length) - 1
  return sorted[Math.min(sorted.length - 1, Math.max(0, rank))]!
}

export function distribution(values: readonly number[]): Distribution | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const p50 = percentile(sorted, 0.5)
  return {
    count: sorted.length,
    min: sorted[0]!,
    median: p50,
    p50,
    p90: percentile(sorted, 0.9),
    p95: percentile(sorted, 0.95),
    max: sorted[sorted.length - 1]!,
    mean: sorted.reduce((sum, value) => sum + value, 0) / sorted.length,
  }
}

export function mean(values: readonly number[]): number | null {
  if (values.length === 0) return null
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

export function rate(numerator: number, denominator: number): number | null {
  if (denominator === 0) return null
  return numerator / denominator
}

export function pct(value: number | null): string {
  if (value === null) return '—'
  return `${(value * 100).toFixed(1)}%`
}

export function num(value: number | null, digits = 1): string {
  if (value === null) return '—'
  return value.toFixed(digits)
}
