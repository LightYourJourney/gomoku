# Phase 13B.2 — Tactical Horizon & Evaluation：研究计划与执行顺序

> 分支 `phase13b/tactical-horizon-evaluation`（基于 `main` / 0.13.0 上线记录 `e38332d`）。
> 所有结论以可复现实验为准；原始数据归档在 [`runs/`](runs/)，历史 Phase 13A/13B.0/13B.1 数据未删除。

## 0. 研究问题

`four-three-basic` 的四三目标 `(5,7)` 在 `search-4` 中已进入候选、静态排序第 1，但入门/初级（关闭 VCF，深度 1/2）仍走 `(6,8)`，深度 3 才选对。**为什么已经发现正确战术候选，浅层搜索仍判错其价值？**

## 1. 严格执行顺序（对应任务书 Phase 13B.2.0–13B.2.4）

1. **13B.2.0 Clean Baseline**：不改 `src/ai` 决策逻辑，在 `overloaded=false` 窗口重测 `search-4` 性能基线（3 次独立运行）、固定深度 CPU Profile、五档真实预算；对照 Phase 13B.0 的 `search-3` 干净基线时只做同环境比较，不混用高负载读数。
2. **13B.2.1 Root Cause Analysis**：隔离追踪器复刻搜索（`bench/profile/phase13b2-trace.ts`，测试断言与 `searchBoard` 逐字段一致），沿根候选→Negamax/Alpha-Beta→深度→叶子静态评估→白应手→置换表→最终着法追踪 `four-three-basic`；同时检查 `four-three-truncation` 深度 1 与其他四三/VCF 题。
3. **13B.2.2 Algorithm Research**：独立研究 A（选择性战术延伸）、B（威胁感知叶子评估），再研究组合 C；不预先归因于 Horizon Effect，不把组合当主因。
4. **13B.2.3 Experimental Implementation**：搜索选项 `threatEval` / `extension` 可作为实验开关；每项可独立关闭；Control 必须在关闭时与 `search-4` 逐字段一致。TDD：先写性质/失败测试，再实现，再跑差分与全量。
5. **13B.2.4 Evaluation & Difficulty Calibration**：22 题 + 5 道四三相关题 + 3 道新增多手题；固定深度/宽度矩阵、五档真实预算、固定深度/真实预算配对赛（固定种子、换色、开局簇 Bootstrap CI）、难度梯度、超时行为。

## 2. 验收口径

- 关键四三验收关闭 VCF（`threatPlies=0`）；控制变量包括深度（1/2/3）、宽度（6/10/14/20 或 6/10/14）、固定时钟与真实预算。
- 固定深度结果是确定性的；真实时钟读数须记录负载与 `meta.overloaded`，高负载只作诊断。
- 首版 `search-4` 干净基线必须来自干净工作区；本阶段先在 `~/.gomoku-release-0.13.0`（`0cfc7e2`，`dirty=false`）采集 3 次 `overloaded=false` 基线，再用当前源码看 `search-5` 候选行为。
- 不硬编码任何题目坐标/ID；算法触发条件必须是棋型/威胁语义。
- 难度参数不因优化难度梯度而随意修改；若改动影响难度梯度必须给出证据。
- 所有生产决策变更必须递增 `ENGINE_VERSION` 并评估缓存隔离。

## 3. 实验平台（新增/复用）

| 工具 | 作用 |
| --- | --- |
| `bench/eval/phase13b2.ts` | 13B.2 矩阵（4 变体 × 8 题 × 深 1/2/3 × 宽 6/10/14，VCF 关闭）、五档真实预算（22 标准 + 3 补充）、性能对照（固定深度 + 真实预算 + 计数器）、配对赛（固定种子、换色、Bootstrap） |
| `bench/profile/phase13b2-trace.ts` | 与生产隔离的搜索追踪器（PV、每层候选、叶子评估/结算、Alpha-Beta 窗口、TT、剪枝），用于 13B.2.1 根因分析 |
| `bench/profile/phase13b.profile.ts` | 复用 Phase 13B.0 固定深度 CPU 剖析脚本（search-4 基线） |
| `bench/eval/phase13b2.test.ts`、`src/ai/tacticalHorizon.test.ts` | 轻量自测：补充题结构/证明、追踪器一致性、实验 A/B 性质与负向不误报 |

## 4. 执行时发现的偏差（如实记录）

- 共享机在 2026-12-17 UTC 凌晨长时间高负载（1/5/15 分钟负载多次 20–130），第一次 `search-4` 基线（15:56Z）`overloaded=true`；通过后台轮询在低负载窗口重跑得到 `overloaded=false` 结果（17:55Z 为工作区带未提交改动的 `search-4`；19:46–19:48Z 为 `~/.gomoku-release-0.13.0` 干净 `0cfc7e2` 的三次独立运行）。
- `search-4` 干净三次基线（19:46/19:47/19:48 UTC，同时段三份，负载 2.96–3.90/3.86–3.96/6.63–7.43 → 2.88–3.24/3.62–3.80/6.71–7.22，均 `overloaded=false`）见 `BASELINE.md`。
- 低负载 CPU Profile：19:48:42（当前源码基线对照）与 19:50:45（最终惰性特征修改后）均为 `overloaded=false`。18:34Z 的运行因负载 86/95 只保留诊断、不用于结论。
- `threatEval` 默认开启后改变固定深度快照与基准基线；为保持既有门禁可验证，显式更新 `search.equivalence.test.ts`（`search-5` 策略变更说明）与 `bench/baseline.json` 三行节点数，并在 `bench:check` 确认 19/19 断言行、29 不变量通过。
- 本轮未修改 difficulty 五档参数，未启用 VCF；所有实验矩阵均 `threatPlies=0`。
