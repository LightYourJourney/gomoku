# Phase 13B.2.0 — search-4 干净性能基线

> **结论：已取得 `search-4` 在干净工作区、`overloaded=false` 下的 3 次独立真实预算基线（19:46/19:47/19:48 UTC，同时段连续运行）+ 2 次低负载固定深度 CPU Profile，作为 Phase 13B.2 的修改前基线。**
>
> 代码基线：`0cfc7e27cf836a1264ece9dece797c92f5f22dbc`（`v0.13.0`，干净工作区 `~/.gomoku-release-0.13.0`，`meta.dirty=false`）；引擎 `search-4`；应用 `0.13.0`；规则 15×15 自由规则。
> 环境：Apple M3 × 8 逻辑核、16 GiB、macOS 27.2.1（Darwin 27.2.0 arm64）、Node v26.15.0 / V8 14.6.202.34-node.58；评测器指纹 `ef83a155b7dd64fa`（基线脚本未改）。
> 运行时存在其他用户的轻量后台进程（`total cpu%` 约 50–200%），但 1/5/15 分钟负载全程低于 8 核并满足现有 `meta.overloaded=false` 判定；仍建议把读数视为「同机同负载窗口可比」，不能跨机器/跨时段直接相减。

## 1. 修改前基线：三次独立运行（真实预算，`EVAL_MODE=baseline13b`）

复现命令（在 `~/.gomoku-release-0.13.0` 干净 worktree 中执行）：

```bash
EVAL_OUT_DIR=docs/ai-research/phase13b2/runs EVAL_MODE=baseline13b EVAL_PERF_REPEATS=3 \
  EVAL_COMMAND='EVAL_OUT_DIR=docs/ai-research/phase13b2/runs EVAL_MODE=baseline13b EVAL_PERF_REPEATS=3 yarn eval' \
  yarn eval
```

| 运行 | 原始文件 | 1/5/15 分钟负载（开始 → 结束） | `overloaded` | 样本 |
| --- | --- | --- | --- | --- |
| ① | `runs/2026-12-16_19-46-30-715-phase13b-baseline.{json,md}` | 2.96/3.86/7.43 → 3.24/3.80/7.22 | false | 144（120 搜索 + 24 启用算杀探针） |
| ② | `runs/2026-12-16_19-47-48-551-phase13b-baseline.{json,md}` | 3.90/3.96/7.15 → 3.20/3.78/6.93 | false | 144 |
| ③ | `runs/2026-12-16_19-48-31-008-phase13b-baseline.{json,md}` | 3.20/3.78/6.93 → 2.88/3.62/6.71 | false | 144 |

三次独立运行的五档汇总（P50/P90/P95/max ms 为引擎返回 `elapsedMs`，最近秩；每档 24 样本 = 8 局面 × 3 重复）：

| 档位 | 运行 | 合法率 | P50 | P90 | P95 | 最大 | 平均节点 | 平均深度 | 超时（完成层/兜底） | VCF 命中 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 入门 | ①②③ | 100% | 1 | 2/2/2 | 3/2/3 | 3/6/3 | 11.5 | 1.00 | 0 | 0 |
| 初级 | ①②③ | 100% | 3 | 10/9/9 | 12/10/9 | 13/10/10 | 55.5 | 2.00 | 0 | 0 |
| 中级 | ①②③ | 100% | 25/26/33 | 64/63/68 | 65/64/69 | 66/64/79 | 416.6 | 3.00 | 0 | 6 |
| 高级 | ①②③ | 100% | 82/90/89 | 810/837/826 | 860/852/834 | 933/925/851 | 5163.0 | 4.50 | 0 | 6 |
| 专家 | ①②③ | 100% | 199/205/207 | 2600/2600/2600 | 2600/2600/2600 | 2600/2600/2600 | 21571.6/20706.2/20942.0 | 5.12 | 12（12/0） | 6 |

波动（三次运行的 P50 / P95 极差）：入门 P50 1/1/1、P95 3/2/3；初级 P50 3、P95 12/10/9；中级 P50 25–33、P95 64–69；高级 P50 82–90、P95 834–860；专家 P50 199–207、P95 恒 2600（预算顶格，12 次超时均完成层、零层兜底 0）。与 `search-3` 的 09:44 干净基线（`../phase13b/runs/2026-12-16_09-44-24-273-phase13b-baseline.*`，负载 6.61→7.86）同档位同量级，但**不计算提升比例**：两台窗口的 5/15 分钟负载背景不同（09:44 的 5/15 分钟为 3.6–4.5，本次为 6.6–7.4），且 09:44 是 `search-3`。

- 专家档 12/24 次超时（8 局面中 4 个非 VCF 命中局面 × 3 重复均触达 2600 ms；VCF 命中 6 次、`reason=win` 不等预算）。
- 全部样本合法；无规则捷径；零层兜底 0。
- 完整逐次字段（每次负载、配置、候选数、着法、深度、节点、ttHits、超时分类、VCF 探针）见原始 JSON 的 `rows` 与 `threatProbe`。

## 2. 固定深度 CPU Profile（低负载，独立于基线）

命令：

```bash
PHASE13B_OUT_DIR=docs/ai-research/phase13b2/runs \
  yarn vitest run --config vitest.profile.config.ts bench/profile/phase13b.profile.ts
```

| 文件 | 1/5/15 分钟负载（开始 → 结束） | State | 说明 |
| --- | --- | --- | --- |
| `runs/2026-12-16_19-48-42-796-phase13b-cpu-profile.{json,md}` + 4 个 `.cpuprofile` | 2.81/3.59/6.68 → 2.83/3.58/6.66 | clean | 与上面基线同源码（`threatEval` 尚未加入；`search-4` 语义），固定深度 4/5、关闭 VCF、hard 宽度 12 |
| `runs/2026-12-16_19-50-45-513-phase13b-cpu-profile.{json,md}` + 4 个 `.cpuprofile` | 2.59/3.20/6.10 → 2.59/3.20/6.10 | clean | 本轮最终源码但 `Control`（显式 `threatEval: false`）路径；用于确认新增实验特征在关闭时不改变热点结构 |

主要读数（采样命中占比，主口径）：

- 19:48:42：排序/棋型（`patterns.ts`）Opening 60.8%、Middle 59.9%、Tactical 57.6%、Near-full 4.4%；评估合计（evaluate + incremental）Opening 8.9%、Middle 5.1%、Tactical 5.8%、Near-full 2.0%；GC 0.0–0.3%。
- 19:50:45：排序/棋型 Opening 60.1%、Middle 62.1%、Tactical 58.6%、Near-full 5.1%；评估 Opening 9.1%、Middle 4.3%、Tactical 4.4%、Near-full 0.2%；GC 0.2–0.6%。
- 节点数与 `search-3` 13B.0 固定深度剖析一致（Opening 7,125 / Middle 5,214 / Tactical 3,409 / Near-full 829，仅 `quiet-midgame` 因 `search-4` 排序 860→862 与 13B.1 已记录的差异一致）；热点结构不变：排序/棋型仍是绝对主项，评估约 5–9%，置换表/GC/通信不是主瓶颈。

高负载诊断文件（不用于结论）：`runs/superseded/phase13b2-pre-final/2026-12-16_18-34-56-927-phase13b-cpu-profile.*`（负载 86.9→95.6，`overloaded=true`）以及两次中间源码状态文件。17:55:31 的 `search-4` 基线（`overloaded=false` 但工作区带未提交实验改动）和 19:35:39 的 `overloaded=true` 运行也保留在 `superseded/phase13b2-pre-final/`，未删除。

## 3. 结论与使用方式

- `search-4` 修改前干净基线完成：3 次真实预算（均 `overloaded=false`）+ 2 次低负载 CPU profile；与 `search-3` 09:44 干净基线只做同量级对照，不宣称性能提升百分比。
- 本基线将被用于与最终 `search-5`（威胁感知叶子评估默认开启）的 3 次干净基线和独立 A/B 对照（见 [RESULTS.md](RESULTS.md)）。
