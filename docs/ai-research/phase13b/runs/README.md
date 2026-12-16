# Phase 13B.0 原始数据索引

本目录保存 Phase 13B.0（Clean Benchmark & Performance Profiling）正式采用的原始结果。`meta` 中记录提交、引擎版本、规则、环境、CPU/负载、配置与输出路径；JSON/Markdown 由 `bench/eval/meta.ts` 的 `writeExperiment` 以时间戳 + `wx` 独占创建写入，不覆盖旧文件；同时间戳的 `.cpuprofile` 也以 `wx` 独占创建。

> Phase 13B.0 的 07:16–07:17 正式运行均发生在**高负载机器**上（`meta.overloaded = true`）：1/5/15 分钟窗口均高于 8 核，原始真实时钟耗时与超时率只作诊断。后续在 Phase 13B.1 改动前的 2026-12-16 09:44 UTC 低负载窗口补得了干净基线（`overloaded=false`，见下方 Phase 13B.1 新增表首行），Phase 13B.0 正文仍保留历史诊断记录。详见 [../BASELINE.md](../BASELINE.md)。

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


---

## Phase 13B.1（四三候选保护）原始数据

> 最终采用结果均对应最终源码（含独立审查后的 priority 保护、零分配预筛与 `analyzeDirection` 去分配优化）与评测器指纹 `ef83a155b7dd64fa`。最终运行大多仍处于共享机高负载（`meta.overloaded = true`），真实时钟耗时只作行为诊断；固定时钟/固定深度的名次、着法、节点、保留与调用次数不受负载影响。修改前干净对照是 2026-12-16 09:44 UTC 的 `search-3` baseline13b（`overloaded=false`，见下表首行）。早期与审查前的中间试跑全部保留在 `phase13b1/superseded/`，未删除，不作为正式结论。

| 文件 | 类型 | 生成时间（UTC） | 负载（开始→结束，1 分钟值；完整窗口见 JSON） | 说明 |
| --- | --- | --- | --- | --- |
| `2026-12-16_09-44-24-273-phase13b-baseline.{json,md}` | 修改前干净基线（`search-3`） | 09:44 | 6.61 → 7.86（`overloaded=false`） | 8 局面 × 5 档 × 3 重复 = 120 运行 + 40 算杀探针行（`sampleSize=144`）；`environmentQuality=clean`；全部合法、无规则捷径、零层兜底 0；超时高级 3 / 专家 12（均完成层）。命令：`EVAL_OUT_DIR=docs/ai-research/phase13b/runs EVAL_MODE=baseline13b EVAL_PERF_REPEATS=3 yarn eval`。后续 Phase 13B.1 补充记录，未改动历史正文 |
| `phase13b1/2026-12-16_10-46-03-354-phase13b1-special.{json,md}` | 13B.1 四三专项验收（VCF 关闭，最终） | 10:46 | 8.85/15.73/33.13 → 34.99/24.03/33.82（`overloaded=true`） | `four-three-truncation`/`four-three-basic` × 深度 1/2/3 × 宽度 6/10/14/20 × 固定/真实时钟 500ms 矩阵（48 行，hint-aware 名次）+ 四三相关题关闭 VCF 真实预算 5 档回归（25 行）+ 计数（36 行，含 hard depth6/expert depth8 正常局面预筛/精确/命中）；`sampleSize=109`。命令：`EVAL_OUT_DIR=docs/ai-research/phase13b/runs/phase13b1 EVAL_MODE=phase13b1 yarn eval` |
| `phase13b1/2026-12-16_10-43-36-877-phase13b1-ab.{json,md}` | 固定深度 + 真实预算 A/B（旧 vs 新 bundle，最终） | 10:43 | 15.05/18.27/35.45 → 9.19/15.91/33.29（`overloaded=true`） | 固定深度 4 配置（depth2 width6/10/14、depth4 width10）× 8 局面 × 6 重复 × 2 引擎 = 384 样本（关闭 VCF、确定性时钟；仅 `four-three-truncation` 着法/节点改变）；真实预算 5 档 × 8 局面 × 4 重复 × 2 引擎 = 320 样本（每局面先后顺序 2:2，交替紧邻运行）；`sampleSize=704`；旧 bundle sha256 `3c104a382f8622a6…`、新 bundle `9b2e28ca4f2d4098…`；专家超时旧 2/32、新 1/32（均完成层、零层兜底 0，仅高负载诊断）。命令：`EVAL_PERF_REPEATS=4 EVAL_PHASE13B1_FIXED_REPEATS=6 EVAL_OUT_DIR=docs/ai-research/phase13b/runs/phase13b1 EVAL_MODE=phase13b1ab yarn eval` |
| `phase13b1/micro-baseline/2026-12-16_10-42-23-475-phase13b-micro.{json,md}` | 旧 `search-3` 微基准（最终对照） | 10:42 | 13.9/18.1/35.5 → 13.9/18.1/35.5（`overloaded=true`） | 提交 `13e6680` worktree 源码运行同一 `bench/profile/phase13b-micro.profile.ts`；旧指纹 `abd39507fdb8aaf5`；CPU 时间 min/中位；5 个代表局面 |
| `phase13b1/micro-candidate/2026-12-16_10-42-24-262-phase13b-micro.{json,md}` | 新 `search-4` 微基准（最终对照） | 10:42 | 13.9/18.1/35.5 → 13.9/18.1/35.5（`overloaded=true`） | 当前源码运行同一微基准；`candidateMoves` 未改（噪声波动），`four-three-truncation` 单点打分与根排序上升，其余基本持平/小波动；高负载噪声大，仅作同窗口参考 |
| `phase13b1/2026-12-16_10-46-18-463-tactics-v2.{json,md}` | 完整 22 题战术回归（最终 `search-4`） | 10:46 | 35.13/24.2/33.8 → 32.9/24.3/33.7（`overloaded=true`） | 5 档 × 22 题 = 110 样本；真实预算；入门 14/19、初级 15/19（较 13A +1：`four-three-truncation` 通过）、中/高/专家 19/19；全部合法 22/22，高级超时 1、专家超时 3（全部完成层）、零层兜底 0。命令：`EVAL_OUT_DIR=docs/ai-research/phase13b/runs/phase13b1 EVAL_MODE=tactics yarn eval` |
| `phase13b1/2026-12-16_10-47-19-140-phase13b-baseline.{json,md}` | 修改后 baseline13b（`search-4`，高负载诊断） | 10:47 | 32.9/24.3/33.7 → 48.5/30.2/35.2（`overloaded=true`） | 与 09:44 相同 8 局面 × 5 档 × 3 重复；因负载尖峰只作诊断（高级/专家超时 11/12，均完成层；全部合法、零层兜底 0；VCF 命中中/高/专家各 6 与干净基线相同）；命令：`EVAL_OUT_DIR=docs/ai-research/phase13b/runs/phase13b1 EVAL_MODE=baseline13b EVAL_PERF_REPEATS=3 yarn eval` |

### 被取代的中间试跑（`phase13b1/superseded/`）

以下文件保留但不作为结论依据（共 52 个文件，含更早的 special/A-B/tactics/baseline/micro 结果）：

- 审查前的首版 special（10:02 与 10:26）及首版 A/B（10:05 固定深度、10:07 真实预算）：尚未加入 hint-aware 探针、priority 保护和零分配预筛，且评测器指纹为早期的 `617a248c…`/`e3d939e4…`。
- 10:28–10:39 的 special/A-B/tactics/baseline/micro：已含 priority 与预筛，但尚未完成 `threatScoreWith` 去除每候选对象分配、`analyzeDirection` 去分配及扫描去重；10:36 的 A/B 与 10:38 的 A/B 依次为性能迭代中间结果。最终结论以本文件顶部“最终采用”表为准。

### A/B 引擎包（本机 `.gitignore`，不归档入库）

原始 JSON 与 A/B 报告记录路径和 sha256；复现命令：

```bash
git worktree add --detach ~/.gomoku-base-13e6680 13e6680
node bench/strength/bundle-engine.mjs --root ~/.gomoku-base-13e6680 --out bench/strength/.engines/base-13e6680.mjs
node bench/strength/bundle-engine.mjs --root . --out bench/strength/.engines/current-phase13b1.mjs
```

最终旧包 sha256 `3c104a382f8622a6…`、新包 `9b2e28ca4f2d4098…`。两包模块图独立；当前源码与旧包的行为差异来自 `src/ai/patterns.ts`（四三评分/预筛/analyzeDirection 等价优化）、`src/ai/search.ts`（四三 priority 保护/bestGreedy/诊断导出）与 `search-4` 版本号（版本号不参与搜索）。Phase 13A 历史实验文件均未删除或覆盖。
