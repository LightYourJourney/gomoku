# AI 评测体系 2.0（Phase 13A）

## 1. 设计目标

旧版 `bench/strength/` 已经能跑配对赛和一手战术探针，但存在四个缺口：

1. 战术集只有 17 题（16 计分 + 1 必败诊断），全部能被捷径或 1–2 层搜索处理，出现天花板效应；
2. 独立证明器只能证 3 手强制胜（`proveForcedWin`）或检查某手是否在 5 手内强制胜，
   不能输出多解可接受集合，也不区分双活三、必防守与必败局面；
3. 搜索质量、性能与棋力混在同一个结果里，超时只被压成一个 `timeout`；
4. 旧结果目录与文档格式偏「一次性实验」，缺少统一的可复现元数据与一键比较入口。

新体系 `bench/eval/` 与旧 `bench/strength/` **并存**：旧目录与全部历史结果、旧脚本、旧测试
保持原样；新体系按阶段目标重新组织，不改 `src/ai/`、难度参数、`ENGINE_VERSION`、UI 或公开接口。

## 2. 目录结构

| 文件 | 作用 |
| --- | --- |
| `bench/eval/types.ts` | 题目、目标、判定结果、报告类型 |
| `bench/eval/prover.ts` | 独立证明器（只依赖 `src/core`） |
| `bench/eval/goals.ts` | 目标谓词 → 可接受答案集合/证明依据；把引擎结果判成 pass/fail/diagnostic |
| `bench/eval/tactics.ts` | 标准战术题库 v2（22 题：19 正式 + 3 诊断） |
| `bench/eval/engine.ts` | 评测侧调用当前引擎的唯一入口（`searchBoard` + 明确配置） |
| `bench/eval/openings.ts` | 新开局集（12 条）与固定种子随机开局生成器 |
| `bench/eval/tactics-run.ts` | 五档战术批量运行、聚合与 Markdown 报告 |
| `bench/eval/search-quality.ts` | 固定深度/宽度、置换表、算杀、预算扫描实验 |
| `bench/eval/performance.ts` | 五档真实耗时分布、阶段拆分、算杀独立探针 |
| `bench/eval/match.ts` | 配对赛编排（复用旧 `bench/strength/match.ts` 的规则编排与统计） |
| `bench/eval/meta.ts` | 环境/提交/负载/种子/样本量元数据与不覆盖的结果写入 |
| `bench/eval/stats.ts` | 最近秩分位数与分布汇总 |
| `bench/eval/run.ts` | 统一入口 `yarn eval` |
| `bench/eval/*.test.ts` | 评测器自测（纳入 `yarn test` 的快速回归） |

配套改动：`vitest.eval.config.ts`、`package.json` 的 `eval` 脚本、
`vite.config.ts` 测试 `include` 增加 `bench/eval/**/*.test.ts`、
`tsconfig.bench.json` 纳入新配置文件、`.gitignore` 忽略 `bench/eval/results/`、
`quality/tests.baseline.json` 单测条数 2440 → 2480；`quality/tests.ratchet.mjs` 的 `.fails` 扫描覆盖 `bench/eval`。

## 3. 四维评测

### A. 战术正确性（`EVAL_MODE=tactics`）

对五档分别跑 22 题，每题用该档正式预算、真实时钟。判定只看规则与独立证明器推导出的
可接受答案集合；必败与安静诊断题不计正式通过率。输出覆盖分布、档位汇总（含排除零层兜底的
`strictPassed`）、分类正确率、失败明细、诊断题画像、逐题答案与矩阵。
证明器节点上限截断时 `deriveGoal`/`judgeTacticCase` 直接报错。详见 `TACTICS.md` 与 `PROVER.md`。

### B. 搜索质量（`EVAL_MODE=search`）

固定时钟、确定性模式，分开测四件事：

- **深度阶梯**：10 个代表局面、宽度 8、关闭算杀、深度 1–5；记录着法、正确率、与最深结果一致数、
  相邻深度改变数、平均节点/置换命中。
- **宽度扫描**：关闭算杀，深度 2 扫描全部 19 道正式题（宽度 4–30），深度 4 扫描 10 题（宽度 6/10/14）。
- **置换表效果**：深度 4、宽度 10，开/关置换表对比着法一致性与节点比。
- **算杀效果与误报检查**：`findForcedWin` 上界 5/9/13 手、每次 1000 ms，比较找到的首手是否在
  可接受集合内，并用独立证明器的连续冲四模型复核；包含必防/必败/安静题作误报检查。
  结果空且耗尽预算记为 `deadline-exceeded`（未知），不当作「找不到杀」；证明器截断单列。
- **四三排序诊断**：用引擎自己的 `threatScoreWith` 给候选排序，记录指定目标的分数、名次、
  宽度包含情况与前 10 名；只用于解释截断机制，不参与答案判定。
- **预算与兜底**：专家参数下 1/10/50/200/1000 ms 扫描，分别记录合法着法、原因、完成深度、
  超时分类与是否仍选中可接受着法。

### C. 实际对局棋力（`EVAL_MODE=matches`）

配对赛：每个开局 A 执黑一局、B 执黑一局；可设重复次数；开局集为 `bench/eval/openings.ts`
的 12 条（含 2/4/6 手、边路、非天元首手、复杂中六手）或固定种子随机开局。
统计沿用经过测试的旧实现：得分率、以开局为簇的配对 Bootstrap 95% CI（2,000 次、固定种子）、
先后手拆分、逐开局结局、搜索指标。`move-limit`/`aborted`/非法/异常单列不计分。
支持 `EVAL_MATCH_*_FIXED` 做确定性固定深度对照，但固定深度结果**不代表正式棋力**。

### D. 时间与性能（`EVAL_MODE=perf`）

6 个代表工作负载（开局 ×2、中盘 ×2、接近满盘 ×1、成五捷径 ×1）× 五档 × 默认 3 次重复，
真实时钟 + 正式预算。记录每次的引擎 `elapsedMs`、墙钟、节点、深度、原因、合法性与 `ttHits`；
**延迟/节点/深度/深度直方图只统计进入搜索/超时的样本**，捷径（成五捷径与 VCF `win`）单列，
汇总 P50/P90/P95/最大、合法率、超时率（分母只含搜索/超时，不含捷径）、
完成层/零层兜底、深度直方图、预算利用、按棋盘阶段的耗时；
另用独立 `findForcedWin` 探针（与正式引擎相同 35% 预算份额）近似估计算杀耗时占比；
未启用算杀的档不运行探针、占比记为 null（报告显示 —），占比分母不含捷径。

## 4. 使用方式

```bash
# 五档 × 22 题正式战术评测（约 20–30 秒，取决于负载）
yarn eval

# 搜索质量实验（固定时钟 + 少量真实预算扫描，约 1–2 分钟）
EVAL_MODE=search yarn eval

# 性能基准（约 1–2 分钟，高负载下更长）
EVAL_MODE=perf EVAL_PERF_REPEATS=3 yarn eval

# 配对赛（示例：真实预算入门 vs 初级，standard 4 开局 × 换色）
EVAL_MODE=matches EVAL_MATCH_MODE=standard \
  EVAL_MATCH_A=beginner EVAL_MATCH_B=easy yarn eval

# 固定深度对照（确定性；两组必须同为 fixed）
EVAL_MODE=matches EVAL_MATCH_MODE=standard \
  EVAL_MATCH_A=medium EVAL_MATCH_B=medium \
  EVAL_MATCH_A_FIXED=2 EVAL_MATCH_B_FIXED=4 \
  EVAL_MATCH_A_THREAT_PLIES=0 EVAL_MATCH_B_THREAT_PLIES=0 yarn eval

# 全部顺序运行：tactics + search + perf（不含 matches）
EVAL_MODE=all yarn eval

# 只跑评测器自测（也在 yarn test 里）
yarn vitest run bench/eval
```

可选环境变量：`EVAL_OUT_DIR`（结果目录，默认 `bench/eval/results/`）、
`EVAL_PERF_REPEATS`、`EVAL_MATCH_MODE=smoke|standard|extended`、
`EVAL_MATCH_OPENINGS=id1,id2`、`EVAL_MATCH_REPEATS`、`EVAL_MATCH_MAX_MOVES`、
`EVAL_MATCH_SEED`（Bootstrap 种子，非负整数）、`EVAL_MATCH_ABORT_MS`、
`EVAL_MATCH_A_*` / `EVAL_MATCH_B_*`（难度、FIXED、BUDGET、WIDTH、THREAT_PLIES、ID）以及
`EVAL_COMMAND`（覆盖写入元数据的复现命令）。随机开局用
`EVAL_MATCH_RANDOM_SEED` / `EVAL_MATCH_RANDOM_COUNT` / `EVAL_MATCH_RANDOM_PLIES`（2–10 偶数）
追加到开局列表；同一开局 id 重复或旋转、镜像后棋色及盘面相同会直接报错。所有数值覆盖项都会校验为正整数/非负整数，
真实模式与固定深度模式不允许混用；同一方同时给 FIXED 与 BUDGET 会直接报错。

### 4.1 审查修正（开局集 v3、Phase 13B.2 的测量口径）

- 标准集的 `center-knight` 改为真马步 (8,5)，不再与斜应 (8,8) 镜像重复。原始 v2 报告仍按历史手顺解释。
  固定、随机和混合列表按保留棋色的八种棋盘对称去重，同色交换着子顺序不算新盘；要重复测量请使用 `repeats`。
  随机开局固定黑天元，两手盘面在半径 2 内只有 5 个对称类；需求多时按需扩展白二手半径，
  上限 35 类（含已选）。更长手顺仍在已有棋子半径 2 内逐手生成。
- `phase13b2tiers` 和 `phase13b2perf` 的正式时钟分支通过 `runEngine` 使用对应档位的完整参数，
  包括入门 `defense=0.6`。补充题单独关闭 VCF；实验开关只覆盖注明的字段，Control 不代表历史引擎。
  安静局面诊断要在引擎实际首着上找到连续冲四证明，其他胜着不算。
- `EVAL_MODE=phase13b2matches` 可设 `EVAL_MATCH_ABORT_MS`，含义是**每个变体对 Control 的整组墙钟预算**，
  在每步前检查，不能中断已经开始的同步搜索。默认不设置这一截止点；仍有手数上限与运行器上限。
  真实模式按档位使用每手预算，`EVAL_PHASE13B2_DEPTH` 只对 fixed 生效。
  报告按组写明预期局数、完成局数和中止局数；只有全部换色配对均计分时 `comparable=true`。
  不完整时汇总得分率、区间、Elo 均为空；触发中止或异常时保存诊断并以非零状态退出，单纯触及手数上限不算和棋。
- 数值门禁引用的 [冻结产物](../../../bench/runs/search-6-ae88e991.json) 由 `yarn bench:check` 生成；
  [基线](../../../bench/baseline.json) 中的 `provenance` 记录了运行时、产物 SHA-256 与被测实现的 Git blob，
  文件名后缀为 `src/ai/search.ts` 对象号前八位。自测校验摘要并用原门禁重放归档。
  只有被断言的行和不变量必须一致，6 条速度敏感行保持原来的非断言口径。

## 5. 结果与可追溯性

每次运行写一份带时间戳、不覆盖旧文件的 `.json` + `.md` 到结果目录；`writeExperiment`
用独占创建（`openSync(..., 'wx')`）同时占用 `.json` 与 `.md` 路径，冲突就换后缀，避免并发覆盖。
JSON 的 `meta` 包含：schema 版本、实验类型、开始/结束时间与耗时、复现命令、Git commit、
工作区是否脏、评测器代码指纹 `evaluatorDigest`（`bench/eval/*.ts` 的 SHA-256 前缀）、
`ENGINE_VERSION`、Node/V8、平台/OS/架构、CPU 型号与核数、开始与结束的 1/5/15 分钟负载、
`overloaded`（负载高于 CPU 核数时为 true，报告顶部会加高负载警告）、
规则描述（15×15 自由规则、无禁手、长连≥5 胜、黑先）、随机种子、样本量、完整配置与备注。
`meta.outputFile` 写仓库相对路径（不是绝对本机路径）；Markdown 里的 `{{OUTPUT_FILE}}`
占位符在写入时替换为同一路径。性能实验的 `sampleSize` 包含主搜索与算杀探针两次计数
（`config.mainSamples` / `config.threatProbeSamples` 分开列）。
原始结果目录默认被 `.gitignore` 忽略；需要长期保留的实验把 JSON 与 Markdown 一起复制到
`docs/ai-research/phase13a/runs/`（本次运行已归档，见 `RESULTS.md`）。

## 6. CI 与回归

- 评测器自测在 `bench/eval/*.test.ts`，已加入 `vite.config.ts` 的 `include`，
  因此 `yarn test` 与 CI `fast` job 每次都会跑，覆盖证明器独立性/已知边界/节点截断、
  22 题合法性与证明、答案集合、判定与超时分类、统计/元数据/报告渲染、开局与随机开局、
  未知题报错；`quality/tests.ratchet.mjs` 的 `.fails` 扫描也覆盖 `bench/eval`。
- 真实对局与完整评测不进 CI（耗时且受负载影响）；CI 只守「评测器自己没有算错」。
- 没有修改 `.github/workflows/quality.yml`；没有新增 job 或放宽任何门禁。

## 7. 明确不采用 / 尚未做的

- **外部五子棋引擎对照**：本阶段未引入。原因：需要核实规则兼容（本仓库是自由规则、长胜有效、
  无禁手，外部引擎的规则模式/协议/许可证/运行方式都需单独核验）、引入外部二进制或
  网络服务超出本阶段「用现有工具链」的约束，且本机当前高负载不适合跑新对弈。13B 若引入，
  必须先写明规则映射、版本指纹、许可证、固定深度/预算与评测公平性。
- **7 手以上通用 VCT 精确证明**：未实现。
- **真实世界多机负载校正**：未做；只记录负载并要求同环境对比。
- **把评测挂成生产/CI 门禁**：未做；战术与棋力结果只作数据，不直接让 CI 红。
