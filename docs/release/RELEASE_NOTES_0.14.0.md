# Gomoku Lab 0.14.0 发布说明

**版本**：应用 `0.14.0` / 引擎 `search-5`
**状态**：发布准备（2026-12-17；提交与部署信息见第 5 节，上线后回填）。
**基线**：`0.13.0`（`0cfc7e2` / `v0.13.0` / 生产部署 `828d64b8…`，引擎 `search-4`）

## 1. 本次变化

- **Phase 13B.2 Tactical Horizon & Evaluation（引擎 `search-5`，`ENGINE_VERSION` 由 `search-4` 递增）**：
  - 根因：`four-three-basic` 等低档浅层失败是 Horizon Effect + 叶子静态评估缺少「轮走方一步做活四/双四」的 3 手强制胜结算；排序/截断、宽度、VCF、置换表与 Alpha-Beta 均被证伪（独立追踪器 `bench/profile/phase13b2-trace.ts` 复现完整搜索事件并与 `searchBoard` 逐字段一致；独立证明器验证目标唯一）。
  - 采用方案 B（威胁感知叶子评估）：`settleLeaf` 在轮走方无成五点、对手无成五点、轮走方存在「3 子 + 2 空」窗口且存在一步能产生 ≥2 个成五点（活四/双四）的落点时，返回 `WIN_SCORE - (ply + 2)`（3 手强制胜：走活四、对方堵一、成五）。不抬高静态分尺度，不改候选、排序、宽度、难度参数或 VCF 开关。
  - `SearchOptions.threatEval` 默认开启（`searchOptionsFor`）；显式 `threatEval: false` 可逐字段退回 `search-4` 的叶子行为。方案 A（选择性战术延伸，`SearchOptions.extension.maxPlies`）与方案 C（B+A 组合）作为默认关闭的实验开关保留：正确率同样修复，但固定深度节点约 2×、真实预算高级档 12/24 超时，未采用为默认。
  - `evaluate.ts` 增加可选 `LineFeatures` 零分配输出；`incrementalEvaluate.ts` 增加可选 `features` 构造开关（默认关闭不维护），开启时维护「3 子 + 2 空」窗口位掩码与 undo 恢复；`metrics.ts` 新增默认 0 的 `tacticalExtensions` / `threatEvalChecks` / `threatEvalHits` 计数器。
  - 关闭 VCF 关键验收：5 道四三/VCF 题（`four-three-basic`、`four-three-truncation`、`four-three-edge`、`four-three-midgame`、`vcf-two-step`）深度 1/2、宽度 6/10/14 由错变对；完整 22 题五档真实预算回归：入门 `14/19 → 19/19`、初级 `15/19 → 19/19`、中/高/专家维持 `19/19`，全部合法；新增 3 道由独立证明器验证的多手补充题全部通过。
  - 性能：固定深度平均节点为 Control（`search-4` 等价）的 `0.952–0.961×`（叶子更早返回胜分、剪枝提前）；真实预算五档耗时与超时数与 `search-4` 同量级（高级 0 超时、专家 12/24 完成层超时）；`search-5` 干净基线 ×3 与 `search-4` ×3 均低负载 `overloaded=false`，详见 `docs/ai-research/phase13b2/RESULTS.md`。
  - 配对赛（固定种子、12 开局×换色=24 局/对、开局簇 Bootstrap 2,000 次 95% CI、固定深度、关闭 VCF）：B 对 Control 得分率 d2/easy 63.6%（CI 17.4–59.1% 为 Control）、d1/beginner 66.7%（小样本，不宣称统计显著棋力提升）。
  - 评测与归档：`bench/eval/phase13b2.ts` 增加 `EVAL_MODE=phase13b2matrix|phase13b2tiers|phase13b2perf|phase13b2matches` 实验变体与报告；新增 `docs/ai-research/phase13b2/` 全套报告与原始数据（含中间/高负载文件，未删除）；更新 `docs/AI_ENGINE.md`、`docs/ROADMAP.md`、`docs/TEST_REPORT.md`。
- 新增依赖：无。棋盘规则、五档难度参数、VCF 开关、Worker 协议、store 公开接口、界面交互不变。

## 2. 数据与兼容

- `DB_VERSION`（4）、各 `schemaVersion`（棋谱 1 / 局面 2）、文件 `formatVersion`（单盘 1、备份 2）、会话 `schemaVersion`（3）、`localStorage` 偏好均未改变；无数据迁移。
- 导出文件 `source.engineVersion` 随 `ENGINE_VERSION` 写成 `search-5`；旧版本读取时只当普通字符串，导入不受影响。
- 复盘分析缓存在会话内按 `v2:${ENGINE_VERSION}:内容键:档位:预算` 存；切换 `search-5` 后按新引擎重算，不混合 `search-4` 结论。
- 引擎行为变化仅影响部分局面着法与评分（威胁感知叶子结算）；对局/棋谱格式与回放不受影响。

## 3. 回滚

- 从 `0.14.0` 回到 `0.13.0`（生产部署 `828d64b8…` / `0cfc7e2` / `search-4`）**没有数据代价**：所有本地格式不变，引擎退回 `search-4`，复盘分析缓存按引擎版本重算；新导出的文件旧版本可正常导入（`engineVersion` 只是字符串）。
- 更早回滚目标见 `docs/release/ROLLBACK_PLAN.md` §4.0。

## 4. 已知的

- 五档在 22 标准题与 3 道补充题上均已 19/19 / 3/3（天花板）；难度梯度需更难的多手/反先/长链题集与真实预算更大样本配对赛重新测量，本版不宣称五档棋力差异已充分验证。
- 专家档 12/24 超时（2600 ms，完成层、零层兜底 0）是既有时间管理问题（与 `search-4` 相同），本版未改预算/时间管理。
- A/C 实验方案未采用：节点约 2×，高级档真实预算 12/24 超时；开关默认关闭，仅保留用于后续实验。
- `bench/eval/phase13b1` 旧 A/B 脚本若复跑需显式传入 `threatEval: false` 才能保持 `search-4` 语义（旧脚本未改）。
- 真机 Safari / iOS 与真实读屏软件仍未验收；全量本地 `e2e`/跨浏览器/UI 探针以推送后 CI 六 job 结果为准。
- 上一版本已登记的已知问题原样保留。

## 5. 已执行的发布步骤（2026-12-17）

（待执行后回填。）
