# Gomoku Lab 0.14.0 发布说明

**版本**：应用 `0.14.0` / 引擎 `search-5`
**状态**：已上线（2026-12-17，提交 `6dd3fbe` / 标签 `v0.14.0`；生产部署 `bfc49e48…`，最终预览部署 `3e982c98…`；`main` CI `49984961325` 六个 job 全绿，标签 CI `49988168251` 六个 job 全部 success；预览 `e2e:remote --workers=1` 399/399（`5d31e1f8`，应用资源与 `3e982c98` 相同）与生产 399/399，详见第 5 节）。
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

1. `phase13b/tactical-horizon-evaluation` 的 `5fc1e6c`（Phase 13B.2）与 `9aec68e`（0.14.0 版本号 + 发布说明）快进合并到 `main` 并推送：SSH 两次在 pre-push 钩子后报 `Connection to github.com closed by remote host`（exit 141），改用 HTTPS（gh 凭据）成功。首次推送 `9aec68e` 的 CI `49979915261` 六个 job 中 `probe` 失败（覆盖基线仍记 search-4 的复盘卡片节点数 619/588，search-5 为 618/543）。`6dd3fbe` 显式更新 `quality/coverage.baseline.json` 32 条按钮名（一对一替换，`[baseline-down]` 与理由写进提交信息），本机 `yarn ui:probe --out ci`（38 状态 / 308 张截图 / 七条量化判据通过）与 `yarn check:coverage`（308 条 / 6344 条实比）通过。`main` 上 CI run `49984961325` 在 `6dd3fbe` 上六个 job（fast / e2e / browsers / browsers-full / probe / bench）全部 success。
2. 在 `~/.gomoku-release-0.14.0` 独立干净工作区（`9aec68e`）`yarn install --frozen-lockfile && yarn build`；`dist/index.html` meta 为 `app-version=0.14.0`、`engine-version=search-5`、`build-commit=9aec68e2a8b86d1ef37ad2156d74821677f39dda`，无 `.map`、无 `localhost`/`127.0.0.1`。手动 `npx wrangler@4.172.0 pages deploy dist --project-name gomoku-lab-preview --branch main --commit-hash 9aec68e… --commit-message "release: 0.14.0"`（本机 npm 默认源 npmmirror 下 npx 报 `ECOMPROMISED Lock compromised`，改用 `npm_config_registry=https://registry.npmjs.org` 与独立 cache 成功）→ 预览部署 **`5d31e1f8-b9b4-4bfb-bd9e-38e210bcdf10`**（https://5d31e1f8.gomoku-lab-preview.pages.dev）。`REMOTE_BASE=https://5d31e1f8.gomoku-lab-preview.pages.dev yarn e2e:remote --workers=1` **399 / 399**（20.6 分钟）。
3. `6dd3fbe` 通过 CI 后在工作区重建（`git checkout --detach 6dd3fbe && yarn build`）：`dist/index.html` meta 为 `app-version=0.14.0`、`engine-version=search-5`、`build-commit=6dd3fbe3e1ee154b6d4b45a3ca3e1eb26e3cc6af`。部署最终预览 `--project-name gomoku-lab-preview` → **`3e982c98-7f6f-4e0e-8041-ae48f344e04a`**（https://3e982c98.gomoku-lab-preview.pages.dev）：meta 三项、`/`、`/learn/rules`、`/review`、`/puzzles`、`/og.jpg`、`/robots.txt` 200，`/foo`、`/assets/nope.js` 404，CSP（`script-src 'self'`、`worker-src 'self'`、`frame-ancestors 'none'`）、HSTS、`nosniff`、`Referrer-Policy`、`X-Frame-Options: DENY` 均在，入口 `must-revalidate`、`/assets/index-k0BQqoX1.js` `max-age=31536000, immutable`，全部 dist 文件 200。应用资源与 `5d31e1f8` 相同，仅 `build-commit` meta 不同，未重跑全量预览 e2e。
4. 部署生产 `--project-name gomoku-lab` → **`bfc49e48-730d-43be-8da9-caa1e6e8b635`**（https://bfc49e48.gomoku-lab.pages.dev ；生产域 https://gomoku-lab.pages.dev 指向它）。生产 meta：`app-version=0.14.0`、`engine-version=search-5`、`build-commit=6dd3fbe3e1ee154b6d4b45a3ca3e1eb26e3cc6af`；路由/404/安全头/缓存头/全部 dist 资源核对一致。生产 `REMOTE_BASE=https://gomoku-lab.pages.dev yarn e2e:remote --workers=1` **399 / 399**（9.5 分钟）。
5. 生产验收后打标签并推送：`git tag v0.14.0 6dd3fbe && git push https://github.com/LightYourJourney/gomoku.git v0.14.0`（轻量标签，经 pre-push 钩子；tag CI run `49988168251` 六个 job 全部 success）；随后提交本上线记录（`DEPLOYMENT_RECORD.md`、`README.md`、`ROADMAP.md`、`AI_ENGINE.md`、`ROLLBACK_PLAN.md`、`TEST_REPORT.md`、`RELEASE_NOTES_0.14.0.md`）并推送 `main`。
