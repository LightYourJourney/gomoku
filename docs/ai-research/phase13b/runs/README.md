# Phase 13B.0 原始数据索引

本目录保存 Phase 13B.0（Clean Benchmark & Performance Profiling）正式采用的原始结果。`meta` 中记录提交、引擎版本、规则、环境、CPU/负载、配置与输出路径；JSON/Markdown 由 `bench/eval/meta.ts` 的 `writeExperiment` 以时间戳 + `wx` 独占创建写入，不覆盖旧文件；同时间戳的 `.cpuprofile` 也以 `wx` 独占创建。

> 所有正式运行都发生在**高负载机器**上（`meta.overloaded = true`）：1/5/15 分钟窗口均高于 8 核，原始真实时钟耗时与超时率只作诊断，**不是干净性能基线**。详见 [../BASELINE.md](../BASELINE.md)。

## 正式采用的结果

| 文件 | 类型 | 生成时间（UTC） | 负载（开始→结束，1 分钟值） | 说明 |
| --- | --- | --- | --- | --- |
| `2026-12-16_07-17-46-666-phase13b-baseline.{json,md}` | 性能基线 | 07:17 | 27.92 → 25.87 | 8 局面 × 5 档 × 3 重复 = 120 次运行（`search/timeout` 102 + VCF 命中 18）+ 40 行算杀探针（24 启用 + 16 占位）；`sampleSize=144`；全部合法、无规则捷径、0 零层兜底、15 次完成层超时（高级 3 / 专家 12）。命令：`EVAL_OUT_DIR=docs/ai-research/phase13b/runs EVAL_MODE=baseline13b EVAL_PERF_REPEATS=3 yarn eval` |
| `2026-12-16_07-16-36-109-phase13b-cpu-profile.{json,md}` + 4 个 `-{opening,middle,tactical,near-full}.cpuprofile` | V8 CPU 剖析（固定深度 4/5，关闭 VCF） | 07:16 | 19.18 → 25.72 | 每类独立 Profiler；计数趟与采样趟的节点/深度/着法/分数/置换命中全部一致；主口径为采样命中占比（sampleShare），时间差口径仅作参考；`sampleSize=48`（24 次主搜索运行 + 24 次 VCF 探针运行）。命令：`PHASE13B_OUT_DIR=docs/ai-research/phase13b/runs yarn vitest run --config vitest.profile.config.ts bench/profile/phase13b.profile.ts` |
| `2026-12-16_07-16-49-245-phase13b-fourthree.{json,md}` | 四三专项剖析 | 07:16 | 24.80 → 26.25 | `four-three-truncation` / `four-three-basic` 根排序名次/次数/成本、深度 2 宽度 6–40 扫描、VCF 独立探针；CPU 时间用 `process.cpuUsage`，墙钟仅参考；宽度重复运行节点/着法/深度/分数/置换命中一致并与计数趟一致（代码断言）。命令：`PHASE13B_OUT_DIR=docs/ai-research/phase13b/runs yarn vitest run --config vitest.profile.config.ts bench/profile/phase13b-fourthree.profile.ts` |
| `2026-12-16_07-17-54-378-phase13b-micro.{json,md}` | 独立微基准/内存/通信代理 | 07:17 | 22.82 → 22.82 | 5 个局面的函数单价（CPU min/中位）、增量评估器与置换表 heap 增量、Node `structuredClone` Worker 通信代理。命令：`PHASE13B_OUT_DIR=docs/ai-research/phase13b/runs yarn vitest run --config vitest.profile.config.ts bench/profile/phase13b-micro.profile.ts` |

共同元数据：

- 代码基线提交：`fe89041a193a2873e9ec8cab24b5dc78f6fdb836`（Phase 13A 收尾），运行元数据记录 `dirty: true`（Phase 13B.0 的 `bench/eval` / `bench/profile` 工具尚未提交）。
- 引擎：`search-3`；规则：15×15 自由规则（无禁手/无三三禁手；五连及以上即胜；黑先）；应用版本 0.12.1。
- 环境：Node v26.15.0 / V8 14.6.202.34-node.58 / darwin 27.2.0 arm64 / Apple M3 × 8 / 16 GiB。
- 评测器代码指纹：`abd39507fdb8aaf5`（`bench/eval/*.ts` 内容 SHA-256 前缀）。**该指纹不覆盖 `bench/profile/phase13b*.ts` 与 `cpuMeasure.ts`**；剖析脚本版本由 `commit`、`dirty` 与报告描述共同锁定，原始 `.cpuprofile`/JSON 含任务表与调用计数以便复核。
- 剖析脚本默认输出到被忽略的 `bench/profile/phase13b-results/`；归档时显式传 `PHASE13B_OUT_DIR=docs/ai-research/phase13b/runs`。

## 被取代的试跑（`superseded/`）

这些文件**保留但没有删除**，仅用于透明记录迭代过程，不作为任何结论依据：

| 文件 | 原因 |
| --- | --- |
| `superseded/2026-12-16_06-54-55-095-phase13b-cpu-profile.*` | 首次 CPU 剖析仍用 `timeDeltas` 归因；极端高负载下平均采样间隔被拉长到 0.5–2 ms，导致个别函数（如 near-full 中只有 1 个命中却占时间差 14.8% 的 `node:inspector`）份额失真。正式结论改用采样命中占比。 |
| `superseded/2026-12-16_06-54-02-457-phase13b-fourthree.*` | 首次四三专项只用墙钟；高负载下同一宽度分钟级抖动（如 14 宽度 183.9 ms vs 23.3 ms）。正式结果改用 CPU 时间。 |
| `superseded/2026-12-16_06-54-16-566-phase13b-micro.*` | 首次微基准只用墙钟，单价抖动大；正式结果改用 CPU 时间。 |
| `superseded/2026-12-16_06-59-02-633-phase13b-cpu-profile.*`、`superseded/2026-12-16_06-59-18-066-phase13b-fourthree.*`、`superseded/2026-12-16_06-56-14-023-phase13b-baseline.*`、`superseded/2026-12-16_07-01-02-686-phase13b-micro.*` | 第一轮正式候选（采样口径/CPU 时间已修正），但独立审查发现方法文本硬编码旧 timeDelta 范围、Worker 数值引用旧运行、四三微基准预热/断言与文案问题、基线复现命令/样本口径问题；修复代码后按新负载重跑，正式采用 07:16–07:17 的新结果。 |
| `superseded/2026-12-16_06-59-27-106-phase13b-micro.*` | 首次改用 CPU 时间，但 `meta.sampleSize` 为 `rows×8+4=244`（无实际含义的估算）；下一版改为 `rows+4=34`。 |
| `superseded/2026-12-16_07-00-48-623-phase13b-micro.*` | 尝试把 `heap + external` 作为总内存，但 `external` 差值受分配器/GC 噪声影响为负（-167,957 B / -289,800 B），口径不可靠；正式结果只报告 heap 增量并保留 external 差值供审计。 |

## 复现注意

- 所有诊断/剖析命令都以 `PHASE13B_OUT_DIR` 或 `EVAL_OUT_DIR` 写到本目录；重新运行会按新时间戳创建新文件，不会覆盖本目录已有结果。
- 先读 `BASELINE.md` 的环境判定；`meta.overloaded === true` 时不要把本目录的真实时钟结果当作干净性能结论。
- 历史 Phase 13A 归档在 `docs/ai-research/phase13a/runs/`，旧 `bench/strength/results/` 与 `docs/ai-research/runs/` 未改动。
