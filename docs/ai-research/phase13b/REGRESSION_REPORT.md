# Phase 13B.1 — 回归与验证报告

> 范围：本地分支 `phase13b/tactical-candidate-protection`（基于 `13e6680`）。研究阶段不推送、不合并、不部署 Cloudflare、不打标签；随后已随 0.13.0 发布（`0cfc7e2` / `v0.13.0`，应用版本 `0.13.0`，引擎 `search-4`，生产 `828d64b8…`，CI `49796647799` 六 job 全绿）。原始实验数据见 [runs/phase13b1/](runs/phase13b1/) 与 [RESULTS.md](RESULTS.md)。

## 1. 变更清单

- **引擎源码**：
  - `src/ai/patterns.ts`：`threatScoreWith()` 单冲四分支经零分配必要条件下预筛后调用 `analyzePoint()`，若 `doubleThreat(counts).fourThree` 返回 `shapeScore(counts)`；新增可选输出对象 `ThreatScoreOut`（不改变调用结果）；`analyzeDirection`/`analyzePoint` 复用行缓冲与成五点数组（等价性能优化，无行为变化）。
  - `src/ai/search.ts`：`orderMoves()` 复用现有 priority 末位替换，把己方四三列为 priority 1（对手立即成五 priority 2 更高），`bestGreedy()` 同步保住己方四三/双成五点；新增仅测试/诊断用的 `orderRootCandidates()` 直接复用 `orderMoves()`。
  - `src/ai/metrics.ts`：新增默认关闭的 `fourThreePrechecks` / `fourThreeChecks` / `fourThreeHits` 计数器。
  - `src/ai/version.ts`：`ENGINE_VERSION: search-3 → search-4`。
- **测试**：
  - 新增 `src/ai/fourThree.test.ts`（11 条算法性质测试：合成诱饵、关闭 VCF 深度 2 宽度 1/6/10/14/20、`orderRootCandidates()` 候选上限/去重/合法、高分防守诱饵 priority 保护、对称/换色、多诱饵、立即成五必防）；
  - `src/ai/patterns.test.ts` 共新增/扩展：连续活三、隔子活三、贴边（非评测题坐标右上边缘 `(13,1)`）、隔子冲四四三、单冲四+眠三/活二保持 14,000、对称/换色、预筛计数器与 1500 轮随机簇差分；
  - 新增 `bench/eval/phase13b1.test.ts`（3 条：排序探针与真实 `orderRootCandidates()` 名次/保留/上限一致、hint +1,000,000 与真实一致、winNow）；
  - `src/ai/search.equivalence.test.ts`：`quiet-midgame` 固定深度节点数 golden `860 → 862` 为显式策略变更记录（着法、分值、深度、ttHits 不变，注释说明 `search-4` 原因）；
  - 版本断言更新：`src/features/review/review.test.tsx`、`e2e/review.spec.ts`、`e2e/prod.spec.ts` 与 `bench/eval/eval.test.ts`（字面量 `search-4`）；`bench/eval/phase13b.test.ts` 引用 `ENGINE_VERSION` 与动态版本标题；`bench/eval/phase13b-baseline.ts` 报告标题改为动态 `meta.engineVersion`。
- **评测脚本**：新增 `bench/eval/phase13b1.ts`；`bench/eval/run.ts` 增加 `EVAL_MODE=phase13b1`（关闭 VCF 专项矩阵/hint-aware 排序、四三回归、深搜计数器）与 `EVAL_MODE=phase13b1ab`（旧/新独立引擎包 A/B，`EVAL_PHASE13B1_KIND=fixed|real`，默认真实预算 4 次/固定深度 6 次，digest 相同抛错）。
- **文档**：新增 `TACTICAL_CANDIDATE_PROTECTION.md`、`DESIGN_DECISIONS.md`、`RESULTS.md`、本报告；更新 `docs/AI_ENGINE.md`、`docs/ROADMAP.md`、`docs/ai-research/phase13b/BASELINE.md`、`runs/README.md`、`docs/TEST_REPORT.md`；保留 Phase 13A 全部历史实验文件，Phase 13B.1 早期试跑移入 `runs/phase13b1/superseded/`（未删除）。
- **未修改**：`candidateMoves` 的语义、宽度截断公式（保留候选仍 ≤ `width`，未新增名额）、难度参数、VCF 开关、公开协议/UI、棋盘规则、应用 `package.json` 版本号、`bench/baseline.json`、任何 `.fails`/跳过/放宽断言。`main` 分支未动。

## 2. 自动化检查结果（本机执行）

| 检查 | 命令 | 结果 | 备注 |
| --- | --- | --- | --- |
| Lint | `yarn lint` | **通过** | `oxlint --deny-warnings`，0 警告 |
| 类型检查 | `yarn typecheck` | **通过** | app / e2e / bench / pure 全部 |
| 单元测试 | `yarn test` | **通过：123 文件、2,505 / 2,505** | 0 跳过、0 待办、0 `.fails`；在共享机高负载下完成；`quality/tests.baseline.json` 单测基线 2483→2505 |
| 构建 | `yarn build` | **通过** | `dist/index.html` meta：`app-version=0.12.1`、`engine-version=search-4`；无 `.map`、无 `localhost`/`127.0.0.1` |
| 项目闸门 | `yarn gates` | **通过** | 环依赖 0、死码通过、克隆 0、测试条数棘轮 2505、包体入口 114682 B ≤ 118000 B / 全部 169924 B ≤ 174000 B、分层、类型压制、基线守卫全过 |
| 基准门禁 | `yarn bench:check` | **通过** | 断言行 19/19 一致，跳过 6 条（基线冻结 `gated=false`），不变量 29 项一致；**未修改** `bench/baseline.json`；耗时随机器波动只打印；最慢 expert\|开局 2600ms timeout（该行 gated=false） |
| 战术评测（正式预算） | `EVAL_OUT_DIR=docs/ai-research/phase13b/runs/phase13b1 EVAL_MODE=tactics yarn eval` | **通过** | 最终文件 `2026-12-16_10-46-18-463-tactics-v2`；22 题 ×5 档 =110 样本；合法 22/22；入门 14/19、初级 15/19（+1）、中/高/专家 19/19；高级超时 1（诊断）、专家超时 3 均为完成层、零层兜底 0；高负载诊断（load 35→33，`overloaded=true`） |
| 默认评测 | `yarn eval` | **通过** | 默认 `EVAL_MODE=tactics`（输出到被忽略的 `bench/eval/results/`）：入门 14/19、初级 15/19、中/高/专家 19/19；合法 22/22；当时高/专家超时 2/3 均 `timeout-completed-depth`、零层兜底 0（应用与归档 `tactics` 相同逻辑，最终正式归档见上行） |
| 13B.1 专项 | `EVAL_OUT_DIR=... EVAL_MODE=phase13b1 yarn eval` | **通过** | 最终文件 `2026-12-16_10-46-03-354-phase13b1-special`（109 行：48 矩阵 +25 VCF-off 回归 +36 计数）；关闭 VCF；固定时钟矩阵确定性结果成立；真实时钟诊断（load 8.9/15.7/33.1 → 35/24/33.8，`overloaded=true`） |
| 13B.1 A/B | `EVAL_PERF_REPEATS=4 EVAL_PHASE13B1_FIXED_REPEATS=6 EVAL_MODE=phase13b1ab yarn eval` | **通过** | 最终文件 `2026-12-16_10-43-36-877-phase13b1-ab`（704 样本：固定 384 + 真实 320）；两独立引擎包交替、先后顺序 2:2/3:3；高负载诊断（load 15.1/18.3/35.4 → 9.2/15.9/33.3，`overloaded=true`；专家超时旧 2/32、新 1/32，详见 RESULTS.md §2） |
| E2E（变更相关） | `yarn playwright test e2e/review.spec.ts --workers=1` | **通过 22/22** | 最终代码真实浏览器复跑（54.6 秒）；含「分析面板标注引擎 search-4」 |
| E2E（生产构建） | `yarn e2e:prod --workers=1` | **通过 13/13** | 最终代码复跑（18.2 秒）；含构建 meta 校验 `app-version=0.12.1` / `engine-version=search-4` / 提交号 |

**未运行项与理由（不冒充已通过）**：

- 全量 `yarn e2e`（399 条）、`yarn e2e:browsers*`、`yarn ui:probe`：本阶段无界面布局/样式、交互结构改动，仅引擎`search-4`版本文本与两个相关 E2E 已按真实浏览器复核；共享机负载 40–200 期间全量 E2E/探针不具可判读性，按任务书「E2E 按修改范围和门禁判断」执行。CI 快档（lint/typecheck/test/build/gates）与 `bench:check` 已本地全过；其余全档 job 留给推送时的既有 CI workflow（研究阶段未推送；随后 0.13.0 发布的 CI 六 job 全绿）。
- 修改后 `EVAL_MODE=baseline13b` 最终归档 `2026-12-16_10-47-19-140-phase13b-baseline`，但当时负载尖峰 `overloaded=true`（load 32.9/24.3/33.7 → 48.5/30.2/35.2），只能作诊断；此前较低负载的中间运行在 `superseded/`。无法在共享机上获得修改后干净基线，已在 RESULTS.md §4 如实标注，未修改环境判定标准。

## 3. 版本与缓存隔离核对

- `src/ai/version.ts`：`ENGINE_VERSION = 'search-4'`，注释记录变更原因。
- `src/analysis/analyze.ts`：`cacheKey(contentKey, difficulty, budgetMs)` 返回 ``v2:${ENGINE_VERSION}:${contentKey}:${difficulty}:${budgetMs}``；`src/analysis/analyze.test.ts` 已有断言键以 `v2:${ENGINE_VERSION}:` 开头并在 `search-4` 下通过（`yarn test` 全绿）。
- `src/store/analysisStore.ts`：复盘分析缓存为实例内 `Map`（不落盘，刷新为空），键经 `cacheKey()`；分析目标记录 `engineVersion: ENGINE_VERSION`；换成 `search-4` 后同一会话旧 `search-3` 键不会命中，不会复用旧结论。
- `src/persist/transfer/format.ts`：导出/备份 `source.engineVersion` 使用 `ENGINE_VERSION`（`search-4`）；校验器只要求字符串；不影响旧文件导入。
- 界面标注：`ReviewScreen.tsx` 与 `PositionEditor.tsx` 显示 `ENGINE_VERSION`；对应单测 `review.test.tsx`、`PositionEditor.test.tsx` 通过；E2E `review.spec.ts`、`prod.spec.ts` 已更新并通过。
- 研究阶段应用版本 `package.json` 仍为 `0.12.1`；未改 Worker 协议/请求字段；随后已随 0.13.0 发布（应用版本 `0.13.0`）。

## 4. 约束与测试纪律核对

- 未针对 `four-three-truncation`、`four-three-basic` 的坐标/题目 ID 写引擎特判：实现只依据通用 `analyzePoint` + `doubleThreat.fourThree` + `shapeScore`、必要条件下预筛和已有 priority 机制；新增结构测试使用合成诱饵/高分防守棋盘与 8 种对称/黑白互换，不复制评测题坐标（贴边 fixture 使用非评测题坐标 `(13,1)`）。
- 未增加默认宽度、未打开 VCF、未修改难度参数；宽度上限仍由原有 `slice(0, width)` 与 priority 规则控制；宽度 1 合成诱饵测试证明无需额外候选槽位。
- 关键四三专项全部 `threatPlies: 0`；`four-three-basic` 低档失败未被加深度/改评估/VCF 掩盖，保留为 Phase 13B.2。
- 未添加 `.fails`、`.skip`、`.todo`；未删除/放宽既有断言；`search.equivalence` golden 的 860→862 是任务要求的显式策略变更记录（着法/分值/深度/命中数不变），`quality/tests.ratchet.mjs` 通过（单测 2505、e2e 399、跳过 0、`.fails` 0）。
- 未删除 Phase 13A 历史实验数据；Phase 13B.0 的 07:16/07:17 历史数据保持原样，仅新增 09:44 干净基线与 Phase 13B.1 数据并更新索引说明。

## 5. 独立审查

三路独立只读审查（`general-purpose`，Opus，独立读取源码/测试/原始数据）均无 P0；P1/P2 处置如下（全部修复后重跑验证）：

### 5.1 算法审查

- **P1（已修复）**：仅靠 124,000 分值会被「对手四三防守 124,000 + 己方活三 10,000+」的候选挤掉（宽度 1 反例）。已在 `orderMoves` 复用 priority 末位替换把己方四三列为 priority 1（对手立即成五 priority 2 更高），`bestGreedy` 同步；新增高分诱饵合成测试与 `orderRootCandidates()` 上限/去重/合法性测试；不增加候选名额。
- **P2（已修复）**：性能风险 → 增加零分配必要条件下预筛 + 可选输出对象避免热路径分配；补 hard/expert 正常局面计数器与低负载复测清单。

### 5.2 测试审查

- **P1（已修复）**：`candidateMoves(board, BLACK)` 误把 BLACK=1 当 radius → 改 `candidateMoves(board)` 并用真实 `orderRootCandidates()` 验证候选上限/去重/合法性；原宽度 1/节点上限测试区分不足 → 用 `orderRootCandidates` 配高分诱饵验证 priority 保护与 `≤ width`；排序探针未建模上一层 `hintMove` → 改为带 hint 的真实根排序并加 `bench/eval/phase13b1.test.ts` 对照搜索实现；单冲四+眠三/活二负向覆盖不足 → 新增 fixture 与断言，并新增隔子四三、随机簇差分。
- **P2（已修复/说明）**：贴边 fixture 改为右上边缘 `(13,1)` 避开评测题坐标（`DECOY_CENTERS` 与评测题诱饵构造不同，保留独立横向三连构造）；`bench/eval/eval.test.ts` 恢复字面量 `'search-4'` 版本断言；删除重复宽度 20 用例；`patterns.test.ts` 与 `fourThree.test.ts` 的二面体辅助函数暂按各自测试文件保留（均在独立测试上下文，未进入生产代码）；必防合成用例确认为规则捷径护栏而非排序保护证据，文档不再把它当作四三排序成功依据。

### 5.3 性能/数据审查

- **P1（已修复）**：文档「普通局面零检查」与原始 JSON 矛盾 → 统一以 `fourThreeChecks` / `threatScoreWith` 为分母并在 RESULTS.md 列出完整 36 行计数表；补 `fourThreePrechecks` 预筛计数与 hard/expert 深搜正常局面计数；承认 nearly-full 单点打分上升（根排序总耗时小且噪声大）。
- **P1（已修复）**：真实预算 A/B 超时行节点差异被误归因为确定性排序 → 明确区分；逐行指出专家超时差异来源与顺序；记录高级正常局面节点/耗时信号并列为待低负载复测；新 A/B 默认每档真实预算重复 4 次、固定深度 6 次使先后顺序平衡，并加 bundle digest 不同校验。
- **P1（已修复）**：`analyzePoint` 深搜成本未量化/存在热路径分配 → 增加零分配预筛（深搜正常局面 exact checks 大幅下降，见 RESULTS.md）与可选 out 对象消除每候选分配；新增深搜计数器；剩余低负载复测事项列入 §6。
- **P2（已修复）**：`analyzePoint` 过时注释；探针 hint 口径；平均节点表述限定固定深度 A/B（真实预算行单独列出）；README 微基准负载笔误；单 kind A/B 渲染空表；special 评测器指纹在最终统一重跑后与 A/B/tactics/baseline 一致（`ef83a155b7dd64fa`）；每引擎 6 次 VCF 捷径、负载窗口写法等均按原文修正。


## 6. 已知未决项 / 留给 Phase 13B.2

- `four-three-basic` 入门/初级（关闭 VCF、深度 1/2、宽度 6–40）仍选 `(6,8)`；目标静态无 hint 名次 1、带 hint 名次 2 且未被截断，属于搜索深度/静态评估问题（B 层）；深度 3 才选 `(5,7)`。
- `four-three-truncation` 深度 1 仍不选目标（深度 2 起宽度 6–20 全过）；按任务要求至少 Depth 2 验收，深度 1 行为如实记录。
- 其他四三/强制防守题的低档失败（`four-three-edge`、`four-three-midgame`、`vcf-two-step` 入门/初级）仍是既有 B 层/深度问题，未被本次排序修复掩盖。
- 共享机高负载导致真实时钟性能/微基准/A-B 只能诊断，修改后干净 baseline13b 尚未取得；需在 `overloaded=false` 窗口复跑，以确认专家超时与普通局面排序成本的常态数值（复现命令见 RESULTS.md §2、§4 与 runs/README.md）。
