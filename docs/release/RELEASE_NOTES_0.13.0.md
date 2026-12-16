# Gomoku Lab 0.13.0 发布说明

**版本**：应用 `0.13.0` / 引擎 `search-4`
**状态**：已上线（2026-12-16，提交 `0cfc7e2` / 标签 `v0.13.0`；生产部署 `828d64b8…`，预览部署 `e1e848d2…`；CI `49796647799` 六个 job 全绿；生产 `e2e:remote` 首轮 398/399 + 单条重试通过，预览 `e2e:remote` 首轮 389/399 + 10 条单跑全部通过，详见第 5、6 节）。发布提交包含 Phase 13A 评测体系 2.0、Phase 13B.0 性能基线与 Phase 13B.1 四三候选保护；应用版本号升至 `0.13.0`，引擎 `search-3 → search-4`。
**基线**：`0.12.1`（`f2d69aa` / `v0.12.1` / 生产部署 `9128284a…`，引擎 `search-3`）

## 1. 本次变化

- **Phase 13B.1 四三候选保护（引擎 `search-4`，`ENGINE_VERSION` 由 `search-3` 递增）**：
  - `threatScoreWith()` 在单冲四分支经零分配必要条件下预筛后，用精确 `analyzePoint()` 识别「冲四 + 另一方向活三」的四三组合，按现有组合模型计 124,000 分起，不再误当单冲四 14,000 分被防御分挤出宽度；
  - `orderMoves()` 复用已有 priority 末位替换机制把己方四三列为 priority 1（对手立即成五仍为 priority 2），`bestGreedy()` 同步；不增加候选名额、不改变 `width` 上限、难度参数、VCF 开关或规则；
  - `analyzeDirection()`/`analyzePoint()` 复用行缓冲与成五点数组并合并窗口扫描（等价性能优化，无棋型判定行为变化）；
  - 关闭 VCF 的关键验收：`four-three-truncation` 深度 2、宽度 6/10/14/20 全部保留并选中 `(5,7)`（旧版选 `(5,6)`）；完整 22 题正式预算回归：入门 14/19、初级 15/19（+1，`four-three-truncation` 通过）、中/高/专家 19/19，历史通过保持，全部合法；
  - 复盘分析缓存按 `ENGINE_VERSION` 隔离：`search-4` 不复用 `search-3` 结论，界面与导出元数据标 `search-4`；应用版本号同步升 `0.13.0`。
- **Phase 13A 评测体系 2.0 与 Phase 13B.0 性能基线/剖析（开发与评测工具，无运行时行为）**：
  - 新增 `bench/eval/` 22 题独立证明器与 `yarn eval` 入口（战术/搜索质量/性能/配对赛/元数据/可归档 JSON+Markdown）；
  - 新增 Phase 13B.0 性能基线、CPU 剖析、四三专项与独立微基准脚本与归档数据；Phase 13B.1 增加 `EVAL_MODE=phase13b1` / `phase13b1ab` 专项与 A/B 脚本及归档；
  - 文档新增 `docs/ai-research/phase13a/`、`docs/ai-research/phase13b/` 全套报告与原始数据；不改变产品运行时依赖、规则、Worker 协议、界面交互或数据格式。
- 新增依赖：无。规则、难度参数、Worker 协议、store 公开接口不变。

## 2. 数据与兼容

- `DB_VERSION`（4）、各 `schemaVersion`（棋谱 1 / 局面 2）、文件 `formatVersion`（单盘 1、备份 2）、会话 `schemaVersion`（3）、`localStorage` 偏好均未改变；无数据迁移。
- 导出文件 `source.engineVersion` 随 `ENGINE_VERSION` 写成 `search-4`；旧版本读取时只当普通字符串，导入不受影响。
- 复盘分析缓存在会话内按 `v2:${ENGINE_VERSION}:内容键:档位:预算` 存；切换 `search-4` 后按新引擎重算，不混合 `search-3` 结论。
- 引擎行为变化仅影响部分局面着法/评分（如四三排序与 protection）；对局/棋谱格式与回放不受影响。

## 3. 回滚

- 从 `0.13.0` 回到 `0.12.1`（生产部署 `9128284a…` / `f2d69aa` / `search-3`）**没有数据代价**：所有本地格式不变，引擎退回 `search-3`，复盘分析缓存按引擎版本重算；新导出的文件旧版本可正常导入（`engineVersion` 只是字符串）。
- 更早回滚目标见 `docs/release/ROLLBACK_PLAN.md` §4.0。

## 4. 已知的

- `four-three-basic` 入门/初级仍选错（关闭 VCF、深度 1/2、宽度 6–40 均选 `(6,8)`，深度 3 才选对）；`four-three-truncation` 深度 1 仍不选目标；属于低档深度/静态评估问题，保留给 Phase 13B.2，本版未用加深度或开 VCF 掩盖。
- `four-three-edge`、`four-three-midgame`、`vcf-two-step` 的入门/初级仍失败（既有低档限制）。
- 性能最终 A/B、微基准与修改后 baseline13b 在共享机高负载下完成（`overloaded=true`），仅作行为诊断；修改后干净性能基线尚未取得，需低负载复测（详见 `docs/ai-research/phase13b/RESULTS.md`）。最终 A/B 中专家超时旧 2/32、新 1/32，普通局面固定深度节点/着法不变。
- 真机 Safari / iOS 与真实读屏软件仍未验收；全量本地 `e2e`/跨浏览器/UI 探针以推送后 CI 六 job 结果为准。
- 上一版本（0.12.1）已登记的已知问题原样保留。

## 5. 已执行的发布步骤（2026-12-16）

1. `phase13b/tactical-candidate-protection` 的 `02ba58d`（Phase 13B.1）与 `0cfc7e2`（0.13.0 版本号 + 发布说明）快进合并到 `main` 并 `git push origin main`（经 pre-push 钩子：lint / typecheck / test 2505 / build / gates；前两次被 GitHub 网络关闭连接，第三次成功）。`quality` CI run **`49796647799`** 在 `0cfc7e2` 上六个 job（fast / e2e / browsers / browsers-full / probe / bench）全部 success。
2. 在 `~/.gomoku-release-0.13.0` 独立干净工作区（`0cfc7e2`）`yarn install --frozen-lockfile && yarn build`；`dist/index.html` meta 为 `app-version=0.13.0`、`engine-version=search-4`、`build-commit=0cfc7e27cf836a1264ece9dece797c92f5f22dbc`，无 `.map`、无 `localhost`/`127.0.0.1`，资源路径与 `_headers`/`_redirects` 随产物部署。
3. 手动 `npx wrangler@4.172.0 pages deploy dist --project-name gomoku-lab-preview --branch main --commit-hash 0cfc7e2… --commit-message "release: 0.13.0"` → 预览部署 **`e1e848d2-73d0-4844-a221-df9f723ec556`**（https://e1e848d2.gomoku-lab-preview.pages.dev ；预览项目域 https://gomoku-lab-preview.pages.dev 同步指向它）。`curl` 核对预览 meta 三项与生产一致；路由 `/`、`/learn/rules`、`/review`、`/puzzles`、`/og.jpg`、`/robots.txt` 200，`/foo`、`/assets/nope.js` 404；CSP（`script-src 'self'`、`worker-src 'self'`、`frame-ancestors 'none'`）、HSTS、`nosniff`、`Referrer-Policy`、`X-Frame-Options: DENY` 均在；入口 `must-revalidate`、`/assets/index-CwqS0qVI.js` `max-age=31536000, immutable`；全部 13 个本地 dist 资源在预览域 HTTP 200。
4. 预览 `REMOTE_BASE=https://e1e848d2.gomoku-lab-preview.pages.dev yarn e2e:remote --workers=1`：首轮 **389 / 399**（10 条失败均为 `page.goto` 导航超时或载入态未完成等网络/环境超时：a11y 1、battle 1、layout 1、refresh6 2、refresh7-layout 1、refresh7-visual 1、review 3，耗时 28.9 分钟；当时同一页面 `curl` 0.3 秒 200）。对 7 个受影响 spec 单跑 **222 项中 4 项仍失败**（1 条超时 + 3 条 `正在载入…` 停留），再对剩余 3 条 + layout:1920 单跑 **10 通过 / 1 失败**，最后对 layout:264（残局四档）`--repeat-each=3` **12 / 12 通过**；即首轮 10 条失败在低负载重跑中全部散尽，无一条能稳定复现；未修改测试或断言。
5. 预览通过后手动部署生产 `--project-name gomoku-lab` → **`828d64b8-8518-4def-9d9a-1679c512c6ae`**（https://828d64b8.gomoku-lab.pages.dev ；生产域 https://gomoku-lab.pages.dev 立即指向它）。生产 meta：`app-version=0.13.0`、`engine-version=search-4`、`build-commit=0cfc7e27cf836a1264ece9dece797c92f5f22dbc`；路由/404/安全头/缓存头与预览一致，全部 dist 资源 200。
6. 生产 `REMOTE_BASE=https://gomoku-lab.pages.dev yarn e2e:remote --workers=1`：首轮 **398 / 399**（11.8 分钟；唯一失败 `refresh4.spec.ts:161` 减少动态换主题，`--repeat-each=3` **3 / 3 通过**）；第二轮完整重跑 **396 / 399**（17.0 分钟；3 条失败均为远程 `page.goto` 超时 / `ERR_ABORTED` / 等待记录列表超时，这 3 条 `--repeat-each=3` **24 / 24 通过**）；第三轮因再次出现同类导航超时中途停止。综合：399 条用例在单条/`--repeat-each=3` 复跑中全部通过，完整单轮未取得 399/399；本机网络到 Cloudflare 在长轮次中存在偶发导航超时，未发现可复现的功能失败；测试与断言未改动。
7. 生产验收后先打标签并推送：`git tag v0.13.0 0cfc7e2 && git push origin v0.13.0`（轻量标签，经 pre-push 钩子；tag CI run `49812851214` 六个 job 同样全绿）；随后提交本上线记录（`DEPLOYMENT_RECORD.md`、`README.md`、`ROADMAP.md`、`AI_ENGINE.md`、`ROLLBACK_PLAN.md`、`TEST_REPORT.md`）并推送 `main`。
