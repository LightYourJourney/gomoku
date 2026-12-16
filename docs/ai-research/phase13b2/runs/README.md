# Phase 13B.2 原始数据索引

本目录保存 Phase 13B.2（Tactical Horizon & Evaluation）采用的结果。JSON/Markdown 由 `writeExperiment` 以时间戳独占创建，不覆盖旧文件。高负载或中间试跑全部保留在 `superseded/phase13b2-pre-final/`，不删除、不作为结论。

## 采用的数据

| 文件 | 类型 | 时间（UTC） | 引擎 | 负载（开始 → 结束） | 说明 |
| --- | --- | --- | --- | --- | --- |
| `2026-12-16_19-46-30-715-phase13b-baseline.{json,md}` | search-4 干净基线 ① | 19:46 | `search-4` | 2.96/3.86/7.43 → 3.24/3.80/7.22 | `~/.gomoku-release-0.13.0`（`0cfc7e2`，`dirty=false`）；`overloaded=false`；`EVAL_OUT_DIR=docs/ai-research/phase13b2/runs EVAL_MODE=baseline13b EVAL_PERF_REPEATS=3 yarn eval`；样本 144（120 搜索 + 24 探针） |
| `2026-12-16_19-47-48-551-phase13b-baseline.{json,md}` | search-4 干净基线 ② | 19:47 | `search-4` | 3.90/3.96/7.15 → 3.20/3.78/6.93 | 同上 |
| `2026-12-16_19-48-31-008-phase13b-baseline.{json,md}` | search-4 干净基线 ③ | 19:48 | `search-4` | 3.20/3.78/6.93 → 2.88/3.62/6.71 | 同上 |
| `2026-12-16_19-48-42-796-phase13b-cpu-profile.{json,md}` + 4 `.cpuprofile` | 固定深度 CPU Profile（`search-4` 对照） | 19:48 | `search-4` | 2.81/3.59/6.68 → 2.83/3.58/6.66 | `overloaded=false`；`PHASE13B_OUT_DIR=docs/ai-research/phase13b2/runs yarn vitest run --config vitest.profile.config.ts bench/profile/phase13b.profile.ts`；12 任务（depth 4/5，关闭 VCF，hard 宽度 12） |
| `2026-12-16_20-03-21-167-phase13b2-matrix.{json,md}` | 13B.2 确定性矩阵（`search-5`，最终） | 20:03 | `search-5` | 3.22/4.32/5.12 → 3.20/4.30/5.11 | 4 变体 × 8 题 × 深度 1/2/3 × 宽度 6/10/14 = 288 行；VCF 关闭；`EVAL_MODE=phase13b2matrix yarn eval` |
| `2026-12-16_20-04-48-782-phase13b2-tiers.{json,md}` | 五档真实预算战术评测（`search-5`，最终） | 20:04 | `search-5` | 3.20/4.30/5.11 → 2.97/3.97/4.90 | 5 档 × (22 标准 + 3 补充) × 4 变体 = 500 样本；`EVAL_MODE=phase13b2tiers yarn eval` |
| `2026-12-16_20-10-05-881-phase13b2-perf.{json,md}` | 性能对照（`search-5`，最终） | 20:10 | `search-5` | 3.30/4.00/4.90 → 4.71/3.95/4.55 | 固定深度 4 配置 × 8 局面 × 4 变体（128）+ 真实预算 5 档 × 8 局面 × 3 重复 × 4 变体（480）+ 12 计数行；`sampleSize=608`；`EVAL_MODE=phase13b2perf EVAL_PERF_REPEATS=3 yarn eval` |
| `2026-12-16_20-10-52-094-phase13b2-match.{json,md}` | 配对赛固定深度 d2 easy（`search-5`，最终） | 20:10 | `search-5` | 4.21/3.87/4.51 → 3.68/3.77/4.45 | 12 开局 × 换色 × 3 变体 对 Control = 72 局；`overloaded=false`；`EVAL_MODE=phase13b2matches EVAL_PHASE13B2_CLOCK=fixed EVAL_PHASE13B2_DEPTH=2 EVAL_PHASE13B2_DIFFICULTY=easy EVAL_PHASE13B2_REPEATS=1 yarn eval` |
| `2026-12-16_20-10-57-375-phase13b2-match.{json,md}` | 配对赛固定深度 d1 beginner（`search-5`，最终） | 20:10 | `search-5` | 3.68/3.77/4.45 → 3.63/3.76/4.44 | 同上，d1 beginner |
| `2026-12-16_20-13-38-113-tactics-v2.{json,md}` | 22 题正式回归（`search-5`，最终） | 20:13 | `search-5` | 4.64/4.83/4.81 → 4.31/4.75/4.79 | 5 档 × 22 题 = 110；`EVAL_OUT_DIR=docs/ai-research/phase13b2/runs EVAL_MODE=tactics yarn eval` |
| `2026-12-16_20-14-20-856-phase13b-baseline.{json,md}`、`20-17-41-334`、`20-18-24-576` | search-5 干净基线 ①②③（最终源码） | 20:14–20:18 | `search-5` | 4.31/4.75/4.79→3.53/4.50/4.69；4.20/4.00/4.40→3.50/3.90/4.40；3.50/3.90/4.40→2.90/3.70/4.30 | 均 `overloaded=false`；工作区最终源码（提交前 `dirty=true`）；`EVAL_MODE=baseline13b EVAL_PERF_REPEATS=3 yarn eval` |
| `2026-12-16_19-50-45-513-phase13b-cpu-profile.{json,md}` + 4 `.cpuprofile` | 固定深度 CPU Profile（实验源码、Control 关闭特征） | 19:50 | 元数据记 `search-4`（版本号递增前的工作区） | 2.59/3.20/6.10 → 2.59/3.20/6.10 | `overloaded=false`；在惰性特征修改后运行，确认关闭特征时热点结构不变 |

> 注：`19-50-45-513` 与 `20-14-20-856` 等最终运行均来自同一未提交工作区（`e38332d` + 13B.2 改动）；`meta.dirty=true` 的事实已写入文档。`20-10-05-881` 性能对照的 Control 已显式 `threatEval:false`，与本文其他 Control 定义一致。

## 被取代/中间运行（`superseded/phase13b2-pre-final/`，未删除）

- 高负载 profile：`2026-12-16_18-34-56-927-phase13b-cpu-profile.*`（负载 86.91/78.14/58.01 → 95.61/80.74/59.52，`overloaded=true`）。
- 17:55:31（`search-4`，`overloaded=false` 但工作区含未提交实验改动）与 19:35:39（`overloaded=true`）基线。
- 19:23/19:25/19:30/19:31/19:37 UTC 的矩阵/五档/性能/配对赛中间结果（`search-4` 版实验框架，Control 语义在默认开关统一前）。
- 19:48:50 的中间 profile、19:50–19:57 的 `search-4` 变体运行（最终结果以 20:03–20:10 的 `search-5` 为准）。

## 复现说明

- 所有命令在仓库根运行；`EVAL_OUT_DIR=docs/ai-research/phase13b2/runs` 指定归档目录；新运行会按新时间戳创建新文件，不覆盖旧结果。
- `search-4` 干净基线需在 `0cfc7e2` 的干净 worktree 中运行（`~/.gomoku-release-0.13.0`）；当前工作区源码默认 `threatEval=true`，若要复现 `search-4` 对照行为需显式传 `threatEval:false`（`bench/eval/phase13b2.ts` 的 Control 已如此）。
- 每份 JSON 的 `meta` 记录 `overloaded`、开始/结束负载、提交号、`dirty`、引擎版本、评测器指纹、样本量与复现命令；任何真实时钟结果需先检查 `overloaded=false` 才可作性能结论。
