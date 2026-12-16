import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { arch, cpus, loadavg, platform, release } from 'node:os'
import { join, relative, resolve } from 'node:path'
import { ENGINE_VERSION } from '../../src/ai/version'

/** 所有实验共用的可追溯元数据。 */
export interface RunMeta {
  readonly schemaVersion: 'phase13a/eval-1'
  readonly kind: string
  readonly generatedAt: string
  readonly startedAt: string
  readonly durationMs: number
  readonly command: string
  readonly commit: string
  readonly dirty: boolean
  readonly engineVersion: string
  readonly node: string
  readonly v8: string
  readonly platform: string
  readonly osRelease: string
  readonly arch: string
  readonly cpuModel: string
  readonly cpuCount: number
  readonly loadAverage: readonly [number, number, number]
  readonly loadStartAverage: readonly [number, number, number]
  /** 1 分钟负载是否超过 CPU 核数（真实时钟读数不可当常态性能结论）。 */
  readonly overloaded: boolean
  readonly rules: string
  /** `bench/eval/*.ts` 的内容指纹；结果提交号可能早于评测代码提交，用指纹区分版本。 */
  readonly evaluatorDigest: string
  readonly seed: number | null
  readonly sampleSize: number
  readonly config: Readonly<Record<string, unknown>>
  readonly notes: readonly string[]
  readonly outputFile?: string
}

export interface MetaInput {
  readonly kind: string
  readonly command: string
  readonly config: Readonly<Record<string, unknown>>
  readonly seed?: number | null
  readonly sampleSize: number
  readonly startedAt: Date
  readonly loadAtStart?: readonly [number, number, number]
  readonly notes?: readonly string[]
}

function git(args: string[]): string {
  try {
    return execFileSync('git', args, { encoding: 'utf8' }).trim()
  } catch {
    return 'unknown'
  }
}

const RULES_DESCRIPTION =
  '15×15 自由规则（无禁手/无三三禁手；五连及以上即胜；黑先）'

function evaluatorDigest(): string {
  try {
    const dir = resolve(process.cwd(), 'bench/eval')
    const files = readdirSync(dir)
      .filter((file) => file.endsWith('.ts'))
      .sort()
    const hash = createHash('sha256')
    for (const file of files) {
      hash.update(file)
      hash.update(readFileSync(join(dir, file)))
    }
    return hash.digest('hex').slice(0, 16)
  } catch {
    return 'unknown'
  }
}

function loadTriple(value: readonly number[]): [number, number, number] {
  return [value[0] ?? 0, value[1] ?? 0, value[2] ?? 0]
}

export function buildMeta(input: MetaInput, finishedAt: Date = new Date()): RunMeta {
  const load = loadTriple(loadavg())
  const startLoad = input.loadAtStart === undefined ? load : loadTriple(input.loadAtStart)
  const cpuCount = cpus().length
  return {
    schemaVersion: 'phase13a/eval-1',
    kind: input.kind,
    generatedAt: finishedAt.toISOString(),
    startedAt: input.startedAt.toISOString(),
    durationMs: finishedAt.getTime() - input.startedAt.getTime(),
    command: input.command,
    commit: git(['rev-parse', 'HEAD']),
    dirty: git(['status', '--porcelain']) !== '',
    engineVersion: ENGINE_VERSION,
    node: process.version,
    v8: process.versions.v8,
    platform: platform(),
    osRelease: release(),
    arch: arch(),
    cpuModel: cpus()[0]?.model ?? 'unknown',
    cpuCount,
    loadAverage: load,
    loadStartAverage: startLoad,
    overloaded: Math.max(load[0]!, load[1]!, load[2]!, startLoad[0]!, startLoad[1]!, startLoad[2]!) > cpuCount,
    rules: RULES_DESCRIPTION,
    evaluatorDigest: evaluatorDigest(),
    seed: input.seed ?? null,
    sampleSize: input.sampleSize,
    config: input.config,
    notes: input.notes ?? [],
  }
}

function stamp(date: Date): string {
  return date.toISOString().replace(/[:.]/g, '-').replace('T', '_').replace('Z', '')
}

export interface WrittenExperiment {
  readonly jsonPath: string
  readonly markdownPath: string
}

/**
 * 写一份带时间戳、不覆盖旧文件的 JSON + Markdown。
 * 目录默认 `bench/eval/results/`（已 gitignore）；可用 `EVAL_OUT_DIR` 覆盖。
 */
export function writeExperiment(
  prefix: string,
  payload: { readonly meta: RunMeta },
  markdown: string,
  outDir = process.env.EVAL_OUT_DIR ?? 'bench/eval/results',
): WrittenExperiment {
  const dir = resolve(outDir)
  mkdirSync(dir, { recursive: true })
  const base = `${stamp(new Date())}-${prefix}`
  let suffix = 2

  for (;;) {
    const stem = suffix === 2 ? base : `${base}-${suffix}`
    const jsonPath = join(dir, `${stem}.json`)
    const markdownPath = join(dir, `${stem}.md`)
    suffix++
    if (existsSync(jsonPath) || existsSync(markdownPath)) continue

    let jsonFd: number
    try {
      jsonFd = openSync(jsonPath, 'wx')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') continue
      throw error
    }
    try {
      const mdFd = openSync(markdownPath, 'wx')
      closeSync(mdFd)
    } catch (error) {
      closeSync(jsonFd)
      try {
        unlinkSync(jsonPath)
      } catch {
        // 抢占失败时另一个进程可能已经处理；继续尝试下一个后缀。
      }
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') continue
      throw error
    }

    const displayPath = relative(process.cwd(), jsonPath)
    const jsonPayload = {
      ...payload,
      meta: { ...payload.meta, outputFile: displayPath },
    }
    writeFileSync(jsonFd, `${JSON.stringify(jsonPayload, null, 2)}\n`)
    closeSync(jsonFd)
    writeFileSync(markdownPath, markdown.replaceAll('{{OUTPUT_FILE}}', displayPath))
    return { jsonPath, markdownPath }
  }
}

export function metaLines(meta: RunMeta): string[] {
  return [
    `- 生成时间：${meta.generatedAt}（耗时 ${(meta.durationMs / 1000).toFixed(1)} 秒）`,
    `- 提交：\`${meta.commit}\`${meta.dirty ? '（工作区有未提交改动）' : ''}；引擎 \`${meta.engineVersion}\``,
    `- 规则：${meta.rules}`,
    `- 环境：Node ${meta.node} / ${meta.platform} ${meta.osRelease} ${meta.arch} / ${meta.cpuModel} × ${meta.cpuCount}`,
    `- 1/5/15 分钟负载（结束）：${meta.loadAverage.map((n) => n.toFixed(2)).join(' / ')}；开始：${meta.loadStartAverage.map((n) => n.toFixed(2)).join(' / ')}`,
    `- 评测器代码指纹：\`${meta.evaluatorDigest}\``,
    `- 随机种子：${meta.seed === null ? '未设置（固定时钟可复现；真实时钟非确定性）' : meta.seed}；样本量：${meta.sampleSize}`,
    `- 复现命令：\`${meta.command}\``,
    `- 原始结果：\`${meta.outputFile ?? '{{OUTPUT_FILE}}'}\``,
    ...(meta.overloaded
      ? [
          '> ⚠ 机器负载高于 CPU 核数：以下真实时钟的耗时、超时率与对局结果只是**高负载行为诊断**，不能当作引擎常态性能或棋力结论。',
        ]
      : []),
    ...meta.notes.map((note) => `- 说明：${note}`),
  ]
}
