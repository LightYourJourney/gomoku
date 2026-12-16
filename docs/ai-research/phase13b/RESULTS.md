# Phase 13B.1 — 四三战术候选保护：实验结果

> 引擎：`search-4`（由 `search-3` 递增）；应用版本 0.12.1 不变；规则 15×15 自由规则。实现说明见 [TACTICAL_CANDIDATE_PROTECTION.md](TACTICAL_CANDIDATE_PROTECTION.md)，方案决策见 [DESIGN_DECISIONS.md](DESIGN_DECISIONS.md)，完整回归与审查处置见 [REGRESSION_REPORT.md](REGRESSION_REPORT.md)。原始数据均归档在 [runs/phase13b1/](runs/phase13b1/)。

## 0. 最终采用文件与环境边界

最终代码（含独立审查后的 priority 保护、零分配预筛与 `analyzeDirection` 去分配优化）对应的采用结果（评测器指纹均为 `ef83a155b7dd64fa`）：

| 类型 | 文件 | 负载（开始 → 结束，1min/5min/15min） | 说明 |
| --- | --- | --- | --- |
| 四三专项（VCF 关闭） | `2026-12-16_10-46-03-354-phase13b1-special.{json,md}` | 8.85/15.73/33.13 → 34.99/24.03/33.82，`overloaded=true` | 48 矩阵行 + 25 关闭 VCF 正式预算回归行 + 36 计数行；固定时钟矩阵与计数是确定性结果，真实时钟行仅诊断 |
| 性能 A/B（固定深度+真实预算） | `2026-12-16_10-43-36-877-phase13b1-ab.{json,md}` | 15.05/18.27/35.45 → 9.19/15.91/33.29，`overloaded=true` | 旧 `search-3` bundle `3c104a38…` vs 最终 `search-4` bundle `9b2e28ca…`；704 样本（固定 384 + 真实 320） |
| 完整 22 题战术回归 | `2026-12-16_10-46-18-463-tactics-v2.{json,md}` | 35.13/24.2/33.8 → 32.9/24.3/33.7，`overloaded=true` | 110 样本（22 题 × 5 档） |
| 修改后 baseline13b | `2026-12-16_10-47-19-140-phase13b-baseline.{json,md}` | 32.9/24.3/33.7 → 48.5/30.2/35.2，`overloaded=true` | 仅诊断；高负载使耗时不可与干净基线直接相减 |
| 微基准（旧 `search-3` / 新 `search-4`） | `micro-baseline/2026-12-16_10-42-23-475-phase13b-micro.{json,md}` / `micro-candidate/2026-12-16_10-42-24-262-phase13b-micro.{json,md}` | 13.9/18.1/35.5（两趟相同），`overloaded=true` | 5 个代表局面 CPU 时间 min/中位；绝对值有噪声 |
| 修改前干净基线（`search-3`） | `../2026-12-16_09-44-24-273-phase13b-baseline.{json,md}` | 6.61/3.61/2.78 → 7.86/4.45/3.13，**`overloaded=false`** | Phase 13B.0 同一命令在低负载窗口补得，作为修改前对照保留 |

- 本阶段最终运行期间共享机的 5/15 分钟负载始终高于 8 核（`meta.overloaded = true`），因此**所有最终真实时钟耗时、P90/P95 与超时率只作行为诊断，不能当作引擎常态性能或棋力结论**；固定时钟/固定深度的着法、节点、名次、保留与调用次数是确定性的，不受负载影响。期间较早的高负载/中间试跑文件保留在 `runs/phase13b1/superseded/`（未删除，不作为正式结论）。

## 1. 四三专项验收（全部关闭 VCF：`threatPlies=0`）

### 1.1 排序/截断与主搜索决策（`four-three-truncation`，目标 `(5,7)`）

排序探针与 `orderMoves` 同口径（`candidateMoves` + 攻防评分 + 稳定降序 + `slice(0,width)` + priority 末位替换，并由 `bench/eval/phase13b1.test.ts` 对照真实 `orderRootCandidates()`）；深度 >1 时带上一层迭代最佳着法 `hintMove` 的 +1,000,000 加分（`searchRoot` 实际口径）。**排序探针独立于实际搜索**，两者分列：

| 深度 | 宽度 | 时钟 | hint | 候选数 | 进入候选 | 目标分（己/对） | 截断前名次 | 严格更高分 | 截断后保留 | 选中目标 | 完成深度 | 节点 | 原因 | 超时/兜底 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2 | 6/10/14/20 | fixed | `5,6` | 174 | 是 | 124080（124000/80） | **5**（静态无 hint 为 4） | 4 | **是** | **是** | 2 | 43/71/100/142 | search | 否/否 |
| 3 | 6/10/14/20 | fixed | `5,7` | 174 | 是 | **1124080**（124000/80 + hint 1,000,000） | **1** | 0 | **是** | **是** | 3 | 102/210/351/621 | search | 否/否 |
| 1 | 6/10/14/20 | fixed | — | 174 | 是 | 124080 | 4 | 3 | 是 | **否**（均 `(5,6)`） | 1 | 12/20/28/40 | search | 否/否 |

- 深度 2、宽度 6/10/14/20 是任务要求的关键验收：目标第 5 名（带 hint）仍 ≤6，且 priority 1 保护在宽度 1 合成局面也能保住目标；全部保留并由主搜索选中 `(5,7)`；旧 `search-3` 为第 22/174、宽度 6–20 截断并选 `(5,6)`。
- 深度 3 起上一层 hint 就是 `(5,7)`，因此带 hint 名次为 1；深度 1（无 hint）名次 4、保留但主搜索不选目标，属 B 层深度/评估不足（按任务至少 Depth 2 验收，如实记录）。
- 真实时钟 500 ms 行（同矩阵 `clock=real`，高负载诊断）：深度 2 四个宽度全部 `search` 完成 2 层并选中 `(5,7)`，无超时/零层兜底；深度 1 仍选错；深度 3 同样选中目标。
- 宽度/节点/完成深度/超时分类/零层兜底/目标是否进入候选/截断前名次/截断后保留/最终是否选中均在原始 JSON 逐行记录，且排序保留（`retainedAfterTruncation`）与搜索决策（`selectedAccepted`）是分开字段。

### 1.2 `four-three-basic`：低档仍失败（保留 Phase 13B.2）

目标 `(5,7)` 排序分 124,080（己/对 124000/80），候选数 58，深度 >1 的 hint 为上一层最佳 `(6,8)`，故带 hint 静态名次 2（严格更高分 1；静态无 hint 名次 1），**所有宽度均进入候选并保留**：

| 深度 | 宽度（固定时钟） | hint | 截断前名次 | 截断保留 | 选中目标 | 完成深度 | 节点 | 结论 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 6/10/14/20 | — | 1 | 是 | **否**（均 `(6,8)`） | 1 | 12/20/28/40 | 低档失败（B 层） |
| 2 | 6/10/14/20 | `6,8` | 2 | 是 | **否**（均 `(6,8)`） | 2 | 35/59/83/119 | 低档失败（B 层） |
| 3 | 6/10/14/20 | `6,8` | 2 | 是 | **是**（均 `(5,7)`） | 3 | 114/230/378/660 | 通过 |

真实时钟 500 ms 行选中情况与固定时钟一致（深度 1/2 均选错、深度 3 选对），无超时/兜底。结论：目标从未被截断，问题是搜索深度/静态评估，按任务保留为 Phase 13B.2，未通过加深度或改低档评估掩盖。

### 1.3 四三相关题关闭 VCF 的正式预算回归（高负载诊断）

`EVAL_MODE=phase13b1` 对 5 道带 `four-three` 标签题目 × 五档运行（`threatPlies=0`，真实时钟正式预算，`overloaded=true`）；全部合法，零层兜底 0：

- `four-three-truncation`：入门失败（深度1 `(5,6)`）；初/中/高/专家通过（初 2 层/中 4 层/高 6 层/专家 8 层，均为 `search` 完成，未超时）。
- `four-three-basic`：入门/初级失败（`(6,8)`）；中/高/专家通过（中 4 层/高 6 层 `search`；专家 `timeout-completed-depth` 完成 7 层）。
- `four-three-edge`：入门/初级失败；中/高 `search` 通过（4/6 层）；专家 `timeout-completed-depth` 完成 7 层通过。
- `four-three-midgame`：入门/初级失败；中/高 `search` 通过（4/6 层）；专家 `timeout-completed-depth` 完成 6 层通过。
- `vcf-two-step`（同带四三标签）：入门/初级失败；中/高 `search` 通过（4/6 层）；专家 `timeout-completed-depth` 完成 7 层通过。

### 1.4 调用计数（固定深度、关闭 VCF；全部 36 行）

`fourThreePrechecks` = 进入单冲四四三检查分支的候选数；`fourThreeChecks` = 通过零分配必要条件下预筛、实际调用 `analyzePoint` 的精确检查数；`fourThreeHits` = 确认四三数。**预筛大幅减少精确调用**：例如 `expert-depth8-width14` `quiet-midgame` 从 95,067 次分支候选降为 11,761 次精确检查（跳过 87.6%），`middle-real-ply6` 从 84,043 降为 3,943 次（跳过 95.3%）。全部行如下（原始 JSON 的 `counters`）：

| 配置 | 局面 | 节点 | orderMoves | 排序候选 | threatScoreWith | 四三预筛 | 四三精确检查 | 四三命中 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| fixed-depth2-width6 | `opening-adjacent` | 35 | 8 | 256 | 568 | 0 | 0 | 0 |
| fixed-depth2-width6 | `opening-diagonal` | 35 | 8 | 274 | 612 | 0 | 0 | 0 |
| fixed-depth2-width6 | `quiet-midgame` | 36 | 8 | 648 | 1458 | 0 | 0 | 0 |
| fixed-depth2-width6 | `middle-real-ply6` | 41 | 8 | 392 | 876 | 8 | 0 | 0 |
| fixed-depth2-width6 | `four-three-truncation` | 43 | 8 | 1386 | 2944 | 148 | 59 | 32 |
| fixed-depth2-width6 | `four-three-basic` | 35 | 8 | 471 | 968 | 22 | 6 | 6 |
| fixed-depth2-width6 | `nearly-full-8-holes` | 35 | 8 | 58 | 132 | 14 | 14 | 0 |
| fixed-depth2-width6 | `nearly-full-4-holes` | 22 | 6 | 20 | 48 | 0 | 0 | 0 |
| fixed-depth2-width10 | `opening-adjacent` | 59 | 12 | 392 | 840 | 0 | 0 | 0 |
| fixed-depth2-width10 | `opening-diagonal` | 59 | 12 | 420 | 904 | 0 | 0 | 0 |
| fixed-depth2-width10 | `quiet-midgame` | 60 | 12 | 973 | 2108 | 0 | 0 | 0 |
| fixed-depth2-width10 | `middle-real-ply6` | 68 | 12 | 575 | 1242 | 8 | 0 | 0 |
| fixed-depth2-width10 | `four-three-truncation` | 71 | 12 | 2078 | 4328 | 218 | 91 | 51 |
| fixed-depth2-width10 | `four-three-basic` | 59 | 12 | 712 | 1450 | 31 | 9 | 9 |
| fixed-depth2-width10 | `nearly-full-8-holes` | 46 | 10 | 72 | 160 | 18 | 18 | 0 |
| fixed-depth2-width10 | `nearly-full-4-holes` | 22 | 6 | 20 | 48 | 0 | 0 | 0 |
| fixed-depth2-width14 | `opening-adjacent` | 83 | 16 | 552 | 1160 | 0 | 0 | 0 |
| fixed-depth2-width14 | `opening-diagonal` | 83 | 16 | 591 | 1246 | 0 | 0 | 0 |
| fixed-depth2-width14 | `quiet-midgame` | 84 | 16 | 1296 | 2754 | 0 | 0 | 0 |
| fixed-depth2-width14 | `middle-real-ply6` | 92 | 16 | 771 | 1634 | 8 | 0 | 0 |
| fixed-depth2-width14 | `four-three-truncation` | 100 | 16 | 2770 | 5712 | 281 | 118 | 66 |
| fixed-depth2-width14 | `four-three-basic` | 83 | 16 | 957 | 1940 | 41 | 13 | 13 |
| fixed-depth2-width14 | `nearly-full-8-holes` | 46 | 10 | 72 | 160 | 18 | 18 | 0 |
| fixed-depth2-width14 | `nearly-full-4-holes` | 22 | 6 | 20 | 48 | 0 | 0 | 0 |
| fixed-depth4-width10 | `opening-adjacent` | 755 | 201 | 7823 | 15702 | 48 | 0 | 0 |
| fixed-depth4-width10 | `opening-diagonal` | 798 | 209 | 8294 | 16652 | 48 | 0 | 0 |
| fixed-depth4-width10 | `quiet-midgame` | 626 | 185 | 15114 | 30390 | 290 | 3 | 0 |
| fixed-depth4-width10 | `middle-real-ply6` | 805 | 201 | 11026 | 22144 | 354 | 3 | 0 |
| fixed-depth4-width10 | `four-three-truncation` | 368 | 172 | 17396 | 34748 | 2007 | 987 | 602 |
| fixed-depth4-width10 | `four-three-basic` | 469 | 172 | 9948 | 19886 | 389 | 42 | 41 |
| fixed-depth4-width10 | `nearly-full-8-holes` | 265 | 109 | 593 | 1142 | 58 | 58 | 0 |
| fixed-depth4-width10 | `nearly-full-4-holes` | 77 | 35 | 83 | 174 | 0 | 0 | 0 |
| hard-depth6-width12 | `quiet-midgame` | 8869 | 2976 | 196619 | 391650 | 7366 | 488 | 102 |
| hard-depth6-width12 | `middle-real-ply6` | 8493 | 2882 | 151672 | 302480 | 6868 | 180 | 97 |
| expert-depth8-width14 | `quiet-midgame` | 92748 | 32453 | 1971069 | 3914546 | 95067 | 11761 | 3165 |
| expert-depth8-width14 | `middle-real-ply6` | 81627 | 31758 | 1747480 | 3479612 | 84043 | 3943 | 1765 |
读法：`fixed-depth2-width6` 的开局面/安静中盘四三预筛=0，但 `fixed-depth4-width10` 的 `opening-adjacent`/`opening-diagonal` 在更深的子树各有 48 次预筛（0 次精确、0 命中），因此「普通局面完全零检查」不成立；应按比例与绝对量看：`quiet-midgame` 深度 4 为 290 预筛 / 30,390 `threatScoreWith`（0.95%）中仅 3 次精确检查；深度 6 为 7,366 预筛（1.88%）/ 488 精确（0.12%）；深度 8 为 95,067 预筛（2.43%）/ 11,761 精确（0.30%）。`nearly-full-8-holes` 的**单点比例**较高（深度 4：58/1142 = 5.08%；深度 2 宽度 6：14/132 = 10.6%），但绝对量很小（58/14 次）；`four-three-truncation` 深度 4 为 2007 预筛 / 987 精确（2.84%）/ 602 命中。分母统一为 `threatScoreWith` 调用数（不是 `orderCandidates`）。

## 2. 性能 A/B（同局面、同配置、旧/新独立打包引擎交替）

旧引擎包 `base-13e6680.mjs`（`search-3`，sha256 `3c104a382f8622a6…`）与新引擎包 `current-phase13b1.mjs`（`search-4`，sha256 `9b2e28ca4f2d4098…`），模块图零共享；同一局面两引擎紧邻运行，先后顺序按 `repeat + workload` 交替；真实预算每档重复 4 次（每局面先后顺序 2:2）、固定深度每配置重复 6 次（每局面 3:3）。**未使用配对赛**，不报告胜率/置信区间，也不宣称棋力显著提高。

### 2.1 固定深度 A/B（确定性时钟、关闭 VCF；384 样本）

| 配置（深度/宽度） | 引擎 | 样本 | 平均节点 | 最大节点 | 平均深度 | 合法率 | P50 ms（高负载参考） |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 2 / 6 | baseline | 48 | 34.3 | 41 | 2.00 | 100% | 0.6 |
| 2 / 6 | candidate | 48 | 35.3 | 43 | 2.00 | 100% | 0.5 |
| 2 / 10 | baseline | 48 | 54.1 | 68 | 2.00 | 100% | 0.8 |
| 2 / 10 | candidate | 48 | 55.5 | 71 | 2.00 | 100% | 0.8 |
| 2 / 14 | baseline | 48 | 72.1 | 92 | 2.00 | 100% | 1.0 |
| 2 / 14 | candidate | 48 | 74.1 | 100 | 2.00 | 100% | 0.9 |
| 4 / 10 | baseline | 48 | 520.1 | 805 | 4.00 | 100% | 9.7 |
| 4 / 10 | candidate | 48 | 520.4 | 805 | 4.00 | 100% | 10.4 |

- **普通局面与 near-full 局面：全部 4 个配置的着法、节点数、平均深度完全一致**（`opening-adjacent`/`opening-diagonal`/`quiet-midgame`/`middle-real-ply6`/`nearly-full-8-holes`/`nearly-full-4-holes` 的 moveDiffs=0、nodeDiffs=0）。
- 唯一差异是 `four-three-truncation`：6/6 次重复着法从 `(5,6)` 变 `(5,7)`；节点 depth2 width6 `35→43`、width10 `60→71`、width14 `84→100`，depth4 width10 `366→368` —— 目标被纳入搜索后的预期树变化，不是排序退化。

### 2.2 微基准（旧/新源码同脚本，CPU min/中位；5 个代表局面）

| 局面 | candidateMoves 旧 → 新（中位 µs） | analyzeFast+threatScoreWith 单点单方 旧 → 新（中位 µs） | 根排序打分+sort 旧 → 新（中位 µs） |
| --- | --- | --- | --- |
| opening-adjacent | 14.40 → 12.06 | 3.05 → 2.75 | 143.67 → 145.33 |
| quiet-midgame | 17.58 → 17.04 | 2.07 → 2.02 | 419.33 → 393.33 |
| four-three-truncation | 54.88 → 55.56 | **2.44 → 3.56** | **684.33 → 740.67** |
| four-three-basic | 19.40 → 13.62 | 2.11 → 2.14 | 261.00 → 269.33 |
| nearly-full-8-holes | 208.98 → 202.60 | 1.86 → 2.24 | 236.33 → 238.33 |

- `candidateMoves` 代码未改动；开销只应来自四三预筛/精确检查与 `threatScoreWith` 分支增大（`quiet`/`basic` 几乎不变；`nearly-full` 单点打分中位增加约 0.38 µs，绝对量小且总排序 +2 µs；`truncation` 单点 +46%、整盘根排序 +8%，与该局面触发大量四三检查一致）。两趟均在高负载窗口完成（`overloaded=true`），绝对微秒与部分行波动属噪声，**需要低负载复核**。

### 2.3 真实预算 A/B（各档正式参数、交替顺序；320 样本）

| 档位 | 引擎 | 样本 | 合法率 | P50 ms | P90 ms | P95 ms | 最大 ms | 平均节点 | 最大节点 | 平均深度 | 最大深度 | 超时率 | 超时（完成层/兜底） | 捷径 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 入门 | baseline | 32 | 100% | 0.2 | 0.5 | 0.6 | 0.6 | 11.5 | 12 | 1.00 | 1 | 0% | 0（0/0） | 0 |
| 入门 | candidate | 32 | 100% | 0.2 | 0.4 | 0.6 | 1.0 | 11.5 | 12 | 1.00 | 1 | 0% | 0（0/0） | 0 |
| 初级 | baseline | 32 | 100% | 0.6 | 1.8 | 1.8 | 2.1 | 54.1 | 68 | 2.00 | 2 | 0% | 0（0/0） | 0 |
| 初级 | candidate | 32 | 100% | 0.5 | 2.0 | 2.0 | 2.4 | 55.5 | 71 | 2.00 | 2 | 0% | 0（0/0） | 0 |
| 中级 | baseline | 32 | 100% | 2.9 | 12.3 | 13.7 | 13.9 | 416.6 | 805 | 3.00 | 4 | 0% | 0（0/0） | 8 |
| 中级 | candidate | 32 | 100% | 2.9 | 12.0 | 13.2 | 24.4 | 416.6 | 805 | 3.00 | 4 | 0% | 0（0/0） | 8 |
| 高级 | baseline | 32 | 100% | 8.4 | 143.0 | 155.3 | 167.8 | 5156.3 | 12704 | 4.50 | 6 | 0% | 0（0/0） | 8 |
| 高级 | candidate | 32 | 100% | 8.8 | 143.3 | 155.1 | 181.2 | 5163.0 | 12704 | 4.50 | 6 | 0% | 0（0/0） | 8 |
| 专家 | baseline | 32 | 100% | 24.3 | 2239.2 | 2599.6 | 2599.8 | 65116.8 | 176260 | 5.94 | 8 | 6.3% | 2（2/0） | 8 |
| 专家 | candidate | 32 | 100% | 24.9 | 2264.2 | 2434.1 | 2599.9 | 65725.0 | 176260 | 5.97 | 8 | 3.1% | 1（1/0） | 8 |

各档额外开销（候选/基线，墙钟；高负载诊断）：

| 档位 | 基线平均 ms | 候选平均 ms | 均值比 | 基线中位 ms | 候选中位 ms | 中位比 | 基线最大 ms | 候选最大 ms | 基线超时 | 候选超时 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 入门 | 0.22 | 0.22 | 1.038 | 0.17 | 0.15 | 0.929 | 0.61 | 1.04 | 0 | 0 |
| 初级 | 0.76 | 0.74 | 0.979 | 0.57 | 0.52 | 0.916 | 2.15 | 2.41 | 0 | 0 |
| 中级 | 5.79 | 5.87 | 1.013 | 2.86 | 2.91 | 1.018 | 13.91 | 24.37 | 0 | 0 |
| 高级 | 68.73 | 65.66 | 0.955 | 8.42 | 8.82 | 1.048 | 167.81 | 181.17 | 0 | 0 |
| 专家 | 978.49 | 953.90 | 0.975 | 24.32 | 24.94 | 1.025 | 2599.76 | 2599.85 | 2 | 1 |

逐局面配对差异（每档每题 4 对样本）：

- **着法改变**：仅初级 `four-three-truncation` 4/4 对（`(5,6)→(5,7)`，节点同时改变）；其余档位/局面着法 0 次改变（中/高/专家两个 Tactical 题均被 VCF 捷径命中，着法不变）。
- **节点改变但着法不变**：高级 `quiet-midgame`、`middle-real-ply6` 各 4/4 对；专家 `opening-adjacent` 2/4、`opening-diagonal` 1/4、`quiet-midgame` 4/4、`middle-real-ply6` 4/4。专家这几行包含超时样本，**超时行的节点数取决于 2600ms 截止时搜到多远，不能与确定性排序差异混为一谈**；高级两行未超时，节点差异（+22/+32）是排序/搜索树变化。
- **专家超时**：本次高负载窗口基线 2/32、候选 1/32（均 `timeout-completed-depth`，零层兜底 0；候选平均深度 5.97 vs 基线 5.94、平均节点 65725 vs 65117、P95 2434 vs 2600ms）。数据未显示专家更易超时，但 `meta.overloaded=true`，**不能据此断言常态无风险**；需要在 `overloaded=false` 的低负载窗口复测。
- 其余档位超时均为 0；入门/初级/中/高均值比 0.955–1.038，处于这台共享机亚毫秒至毫秒级噪声范围。

## 3. 完整 22 题战术回归（正式预算，VCF 按各档默认）

原始数据：`runs/phase13b1/2026-12-16_10-46-18-463-tactics-v2.{json,md}`（110 样本，`overloaded=true` load 35→33）。

| 档位 | 正式题 | 通过 | 严格通过（排除零层兜底） | 失败 | 诊断 | 合法着法 | 超时（完成层/兜底） | 较 Phase 13A |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 入门 | 19 | 14 | 14 | 5 | 3 | 22/22 | 0（0/0） | 持平 |
| 初级 | 19 | **15** | 15 | 4 | 3 | 22/22 | 0（0/0） | **+1**（`four-three-truncation` 通过） |
| 中级 | 19 | 19 | 19 | 0 | 3 | 22/22 | 0（0/0） | 持平（全过） |
| 高级 | 19 | 19 | 19 | 0 | 3 | 22/22 | 1（1/0） | 持平（全过；`quiet-midgame` 诊断超时完成 5 层） |
| 专家 | 19 | 19 | 19 | 0 | 3 | 22/22 | 3（3/0） | 持平（全过；`double-three-cross` 6 层、`defend-open-three` 7 层、`quiet-midgame` 6 层均完成层） |

- 历史通过全部保持；唯一新增通过是初级 `four-three-truncation`；无新增失败。入门仍 14/19（`four-three-basic`、`four-three-edge`、`four-three-truncation`、`vcf-two-step`、`four-three-midgame` 均 depth1 失败）；初级 4 败（除 truncation 外的同组题）均为既有 B 层/深度问题。全部 110 样本合法，零层兜底 0。

## 4. 修改前后 baseline13b 对照（干净 `search-3` 基线 vs 修改后高负载诊断）

- **修改前干净基线**（`../2026-12-16_09-44-24-273-phase13b-baseline.{json,md}`，`search-3`，`overloaded=false`，load 6.61/3.61/2.78 → 7.86/4.45/3.13）：入门 P50/P90/P95/max = 1/2/3/4 ms，初级 3/9/10/10 ms，中级 24/66/66/67 ms，高级 112/1600/1600/1600 ms（超时 3，完成层），专家 201/2600/2600/2601 ms（超时 12，完成层）；全部合法、VCF 命中中/高/专家各 6。
- **修改后 `search-4` 运行**（`2026-12-16_10-47-19-140-phase13b-baseline.{json,md}`，`overloaded=true`，load 32.9/24.3/33.7 → 48.5/30.2/35.2）：入门 P50/P90/P95/max = 1/3/3/6 ms，初级 6/14/14/16 ms，中级 35/96/98/107 ms，高级 1106/1610/1624/1659 ms（超时 11），专家 1356/2609/2610/2617 ms（超时 12）；全部合法、零层兜底 0、VCF 命中中/高/专家各 6。
- **结论**：修改后这次运行在负载尖峰中取得，真实时钟读数明显受环境拖慢，**不能**与干净 `search-3` 基线直接相减作为性能回归结论；真实预算前后对照以 §2.3 同会话交替 A/B 为准（同样 `overloaded=true`）。可比较的确定性/决策事实：入门/中级着法与节点与干净基线一致；初级唯一变化为 `four-three-truncation` 3 行 `(5,6)/60 → (5,7)/71`；高级/专家完成深度下降与节点显著变小来自高负载超时，不是引擎变快/变慢。
- 干净的修改后 `baseline13b` 仍未取得；复现命令：`EVAL_OUT_DIR=docs/ai-research/phase13b/runs/phase13b1 EVAL_MODE=baseline13b EVAL_PERF_REPEATS=3 yarn eval`，需在 `meta.overloaded=false` 窗口运行。

## 5. 结论与未决事项

- **A 层修复有效且更稳健**：`four-three-truncation` 关闭 VCF 时深度 2/3、宽度 6/10/14/20 保留并选中 `(5,7)`；即使某个候选的攻防总分（对手四三防守 124,000 + 己方活三）高于四三，priority 1 保护仍能在宽度 1 保住目标，不增加候选名额。
- **B 层未被掩盖**：`four-three-basic` 深度 1/2、宽度 6–40 仍选 `(6,8)`，深度 3 才选对；`four-three-truncation` 深度 1 仍错；均保留为 Phase 13B.2。
- **候选不膨胀**：候选数仍由 `candidateMoves` 与 `width` 决定（8 个局面根候选 28/32/81/46/174/58/8/4 不变）；固定深度 A/B 普通/满盘局面着法/节点 0 变化，唯一变化是 `four-three-truncation` 的预期树变化。
- **普通局面成本**：精确 `analyzePoint` 经零分配预筛后大幅减少（深度 8 正常局面跳过 87.6%–95.3%）；普通局面仍有预筛扫描（深度 8 约 2.4% 的 `threatScoreWith` 调用进入预筛，约 0.1%–0.3% 进入精确检查），微基准中 quiet/opening/basic 排序成本基本持平或噪声内，nearly-full 单点打分有小幅上升但绝对量小，truncation 排序 +8%（高负载微基准）；真实预算 A/B 均值比 0.955–1.038、专家超时 2/32→1/32，**高负载下不能宣称常态无开销/无超时风险**。
- **未取得项**：修改后干净 `baseline13b`、修改后干净真实预算 A/B/微基准、全量 E2E/browsers/UI probe（按修改范围未跑，不冒充通过）。见 [REGRESSION_REPORT.md](REGRESSION_REPORT.md) §6。
