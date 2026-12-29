# Phase 13B.2 — 回归与验证报告

> 分支：`phase13b/tactical-horizon-evaluation`（基于 `main` `e38332d` / 0.13.0 上线记录）。研究阶段 `main` 未改；随后已随 0.14.0 发布（`6dd3fbe` / `v0.14.0`，生产 `bfc49e48…`，CI `49984961325` 六 job 全绿）。应用版本研究期 `0.13.0`、发布 `0.14.0`；引擎 `search-4 → search-5`。

## 1. 变更清单

- **引擎源码**：
  - `src/ai/evaluate.ts`：`LineFeatures` 可选输出 + `scoreSegment`/`scoreLine` 可选 `features` 参数（仅统计「3 己方子 + 2 空」窗口是否存在；不传时行为与分配不变）。
  - `src/ai/incrementalEvaluate.ts`：`createIncrementalEvaluator(source, { features?: boolean })` 可选开关（默认关闭，关闭时完全不维护三窗口/强威胁特征）；开启时维护 `lineThreeWindow`、在 `place`/`undo` 存取旧值，新增 `hasThreeWindow(player)`、`threeWindowLines(player)` 两个只读查询。移除了未实际采用的 `hasStrongThreat` 计数。
  - `src/ai/search.ts`：`SearchOptions.threatEval?: boolean`（`searchOptionsFor` 默认 `true`；显式 `false` 可退回 `search-4` 的叶子结算）；`SearchOptions.extension?: { maxPlies }`（默认关闭）；`settleLeaf` 在 `threatEval` 开启且轮走方无成五点、对手无成五点、轮走方存在「3 子 + 2 空」窗口时，检查一步做活四/双四（`hasOpenFourMaker` 只在三窗口线段上枚举空格），有则返回 `WIN_SCORE - (ply + 2)`；`negamax` 仅在 `extension.maxPlies > 0` 且叶子满足「唯一强制应手」或「三窗口」时延伸一层（不写表、受路径预算与 deadline 约束）；`runSearch` 按实验开关决定是否开启评估器特征；新增可选计数器调用 `threatEvalChecks/threatEvalHits/tacticalExtensions`。
  - `src/ai/metrics.ts`：新增默认关闭的 `tacticalExtensions`、`threatEvalChecks`、`threatEvalHits`。
  - `src/ai/version.ts`：`ENGINE_VERSION: search-4 → search-5`，注释记录变更原因与回退开关。
- **测试**：
  - 新增 `src/ai/tacticalHorizon.test.ts`（13 条）：增量特征与全盘评估一致、默认关闭不维护、强制堵后一步活四按胜分结算而关闭时静态、安静局面不变、三子被堵死/眠三/对手立即成五/含窗口但无活四落点不误报、四三+双活三合成局面 d1 由 `(6,8)`→`(5,7)`、默认开启/显式关闭接口、A 的延伸改变选择且预算/计时/计数器约束、关闭延伸逐字段一致。
  - `src/ai/search.equivalence.test.ts`：显式 `search-5` 策略变更记录（`quiet-midgame` 1600→999994、nodes 862→795；`double-three` 800→-0、nodes 286→288；`endgame` nodes 272→273；着法不变）。
  - `bench/eval/phase13b2.test.ts`（4 条）：补充题结构/独立证明校验、盘面合法性、追踪器与生产 `searchBoard` 逐字段一致、矩阵/渲染结构。
  - 新增 `bench/eval/phase13b2.ts` 与 `bench/profile/phase13b2-trace.ts`（诊断/实验框架）；`bench/eval/run.ts` 增加 `EVAL_MODE=phase13b2matrix|phase13b2tiers|phase13b2perf|phase13b2matches`；`bench/eval/engine.ts`、`bench/eval/match.ts`、`bench/strength/{local.ts,types.ts,bundle-engine.mjs}` 传递实验覆盖项。
  - 版本断言更新：`src/features/review/review.test.tsx`、`e2e/review.spec.ts`、`e2e/prod.spec.ts`、`bench/eval/eval.test.ts` 均改为 `search-5`。
  - 基线更新：`quality/tests.baseline.json` 单测 2505→2522；`bench/baseline.json` 因显式策略变更更新三行节点数（easy 中盘 74→64、medium 中盘 680→645、medium 双三 652→667）并附说明。
- **文档**：新增 `docs/ai-research/phase13b2/`（`RESEARCH_PLAN.md`、`BASELINE.md`、`ROOT_CAUSE_ANALYSIS.md`、`ALGORITHM_COMPARISON.md`、`RESULTS.md`、本报告、`runs/README.md`）；更新 `docs/AI_ENGINE.md`、`docs/ROADMAP.md`、`docs/TEST_REPORT.md`。历史 Phase 13A/13B.0/13B.1 文件未删除。
- **未修改**：五档难度参数、VCF 开关、公开协议/UI/规则、`candidateMoves` 语义/宽度公式、应用 `package.json` 版本、`main` 分支；没有针对题目 ID/坐标的特判；没有 `.fails`/跳过/放宽断言。

## 2. 自动化检查（本机执行）

| 检查 | 命令 | 结果 | 备注 |
| --- | --- | --- | --- |
| Lint | `yarn lint` | **通过** | oxlint 0 警告 |
| 类型检查 | `yarn typecheck` | **通过** | app/e2e/bench/pure 全部 |
| 单元测试 | `yarn test` | **通过：125 文件、2522 / 2522** | 0 跳过、0 待办、0 `.fails`；`quality/tests.baseline.json` 2505→2522 |
| 构建 | `yarn build` | **通过** | meta `app-version=0.13.0`、`engine-version=search-5`；无 `.map`/`localhost` |
| 项目闸门 | `yarn gates` | **通过** | 环依赖 0、死码通过、克隆 0、测试棘轮 2522、包体入口 114,683 B ≤ 118,000 B / 全部 170,440 B ≤ 174,000 B、分层、类型压制、基线守卫全过 |
| 基准门禁 | `yarn bench:check` | **通过** | 断言行 19/19 一致，跳过 6（冻结 `gated=false`），不变量 29 项一致；已更新 `bench/baseline.json` 三行节点数（`search-5` 显式策略变更） |
| 22 题正式回归（`search-5`） | `EVAL_OUT_DIR=docs/ai-research/phase13b2/runs EVAL_MODE=tactics yarn eval` | **通过** | `2026-12-16_20-13-38-113-tactics-v2`；五档 19/19，合法 22/22；专家超时 3（完成层、零层兜底 0）；`overloaded=false` |
| 13B.2 实验矩阵 | `EVAL_MODE=phase13b2matrix yarn eval` | **通过** | `2026-12-16_20-03-21-167`，288 行，全部合法，`overloaded=false` |
| 13B.2 五档评测 | `EVAL_MODE=phase13b2tiers yarn eval` | **通过** | `2026-12-16_20-04-48-782`，500 样本，`overloaded=false` |
| 13B.2 性能对照 | `EVAL_MODE=phase13b2perf EVAL_PERF_REPEATS=3 yarn eval` | **通过** | `2026-12-16_20-10-05-881`，608 样本，`overloaded=false` |
| 13B.2 配对赛 | `EVAL_MODE=phase13b2matches EVAL_PHASE13B2_CLOCK=fixed ... yarn eval` | **通过** | `20-10-52-094`（d2 easy）与 `20-10-57-375`（d1 beginner），各 72 局，`overloaded=false` |
| `search-4` 干净基线 ×3 | 在 `~/.gomoku-release-0.13.0`（`0cfc7e2`）`EVAL_MODE=baseline13b EVAL_PERF_REPEATS=3 yarn eval` | **通过** | `19-46-30-715` / `19-47-48-551` / `19-48-31-008`，均 `overloaded=false` |
| `search-5` 干净基线 ×3 | `EVAL_MODE=baseline13b EVAL_PERF_REPEATS=3 yarn eval` | **通过** | `20-14-20-856` / `20-17-41-334` / `20-18-24-576`，均 `overloaded=false` |
| 固定深度 CPU Profile | `bench/profile/phase13b.profile.ts` | **通过** | `19-48-42-796`（search-4 对照）与 `19-50-45-513`（Control 最终源码），`overloaded=false` |

**未运行项（不冒充通过）**：`yarn e2e`（全量 399，仅改引擎内部，无界面布局改动；版本文本相关 `review.spec.ts` 与 `prod.spec.ts` 的改动待后续完整 E2E/发布流程验证）、`e2e:browsers*`、`ui:probe` 未在本阶段重跑；`ENGINE_VERSION` 变更导致的界面文本已改单测/两处 e2e 断言，`review.test.tsx` 单测通过；未跑 `yarn eval`（不带参数的 tactics 模式在 `phase13b2tiers` 外单独跑过 `tactics`，通过）。

## 3. 版本与缓存隔离核对

- `ENGINE_VERSION = 'search-5'`；复盘分析缓存键 `v2:${ENGINE_VERSION}:...` 自动隔离旧 `search-4` 结论；存储/导出元数据/界面标注同步更新；测试与两处 e2e 断言改为 `search-5`。
- 研究/实现阶段应用版本保持 `0.13.0`，发布时随 0.14.0 升至 `0.14.0`；Worker 协议未改。
- `search-4` 基线在干净 `0cfc7e2` 工作区取得；`search-5` 三次基线在工作区（未提交）取得并标注 `dirty=true`。

## 4. 约束与测试纪律

- 没有针对 `four-three-basic`、`four-three-truncation` 等题目坐标/ID 的引擎特判；B 的触发只依据通用的「3 子 + 2 空」窗口与一步 ≥2 成五点语义，A 的触发只依据「唯一强制应手」或三窗口。
- 关键四三/五档/矩阵验收全部 `threatPlies=0`（关闭 VCF）；五档真实预算评测中标准 22 题按各档默认 VCF，补充 3 题关闭 VCF。
- 没有新增 `.fails`/跳过/待办；没有放宽断言；`bench/baseline.json` 的三行节点变化与 `search.equivalence` 快照变化是 `search-5` 显式策略变更并记录在该提交中；`quality/tests.baseline.json` 仅上调。
- 历史 Phase 13A/13B.0/13B.1 数据全部保留；本轮中间失败/高负载/未采用文件全部保留在 `runs/superseded/phase13b2-pre-final/`（未删除）。

## 5. 独立审查

（回顾：本阶段未新派多 Agent 审查；按工程约定在提交前需由主控完成 diff/测试/性能自查。P0/P1 自查项：A 方案成本过高与真实预算超时问题已通过不采用解决；B 的误报边界已用负向测试覆盖；`threatEval` 默认开启对所有既有调用方的影响已通过 `searchOptionsFor` 统一入口和快照/基线显式更新记录；`extension` 默认关闭不改变任何既有行为。后续如派独立审查，重点复核 `hasOpenFourMaker` 的棋盘边界/已有子语义、`LineFeatures` 对新调用点（`threeWindowLines` 对混合黑/白同线时的位掩码）和 `traceSearch` 隔离性。）

## 6. 已知未决项 / 下一阶段建议

- 五档在 22 题 + 3 补充题均已全对（天花板）；难度梯度需要更难的多手/反先题集与真实预算配对赛更大样本重新测量。
- 专家档 12/24 超时（2600 ms，完成层）是既有时间管理问题，未在本阶段处理。
- 旧 `bench/eval/phase13b1` A/B 脚本的语义已在 Phase 13C 显式锁定：所有搜索入口与 A/B 引擎配置传 `threatEval: false`（并补回归测试）。`search-6`（0.14.1）起排序保护与强制应手边界也变了，用当前源码复跑不等于复现 `search-4`。
- 本阶段只在 B 中覆盖「一步做活四/双四」的 3 手强制胜；更长强制链/VCT 未改变（VCT 仍默认关闭）。
