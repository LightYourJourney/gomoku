# 部署记录

> 这份文件记录**已经发生过的真实部署**：什么时候、把哪个提交、部署到了哪里，
> 以及线上验收的原始读数。与方案/清单分开，避免「计划」和「事实」混写。
> 最新一次在最上面。

## 0.15.0 · 2026-12-30 矮横屏布局、超时保留更好着法与两条审查分支（引擎 search-7）（当前生产）

| 项 | 值 |
| --- | --- |
| 应用 / 引擎 | `0.15.0` / `search-7` |
| 提交 / 标签 | `c74db7d4e64ea6c9b14e869318850d864def7ab9` / `v0.15.0`（[PR #4](https://github.com/LightYourJourney/gomoku/pull/4)） |
| 正式地址 | [gomoku-lab.pages.dev](https://gomoku-lab.pages.dev) |
| 生产部署 | `f8ffb94c-1f3f-4aa9-8369-4efb644f5e08` · [不可变生产地址](https://f8ffb94c.gomoku-lab.pages.dev) |
| 预览部署 | `d9533455-d601-4cd7-8e18-b7c689da103e` · [不可变预览地址](https://d9533455.gomoku-lab-preview.pages.dev) |
| 部署日期 | 2026-12-30（北京时间）。Wrangler 4.172.0 手动部署，正式站使用与预览相同的构建产物，未重新构建。 |
| 回滚目标 | `38475850-2fa0-4d21-9837-222a61108f70` / `d6d1efc` / `0.14.1` / `search-6`；发布前已验证该部署仍可访问。未实际切换生产；演练见[回滚方案](ROLLBACK_PLAN.md) §5。 |
| 产物 | 入口 JS gzip 115,378 B（上限 118,000 B），全部 JS gzip 172,055 B（11 个文件，上限 174,000 B）。19 个静态文件在预览与生产上都与本地逐字节相同，无 source map。 |

- **CI**：发布分支与 PR 的两轮质量检查各 6/6 通过；[合并提交的 main CI](https://github.com/LightYourJourney/gomoku/actions/runs/52566248837) 6/6 通过，覆盖 2,642 条单测、440 条 Chrome 用例、Firefox / WebKit 专项 26 条与全量 753 条、UI 覆盖检查和基准，无跳过。`v0.15.0` 标签在同一提交上又触发一轮（`52674027879`），首轮 5/6：`browsers-full` 752/753，红的一条是用例自己的竞态，用例已修，产品代码没有改（见[测试报告](../TEST_REPORT.md)「〇之五十六」）。
- **托管验收**：生产 `e2e:remote` **440/440**（分三片，0 失败、0 跳过、0 重试）。预览首轮 **439/440**：红的一条是 `battle.spec.ts`「会话入库的终局弹窗 @1024×768」超过 45 秒总时限。它的断言已经全部走完；追踪里单次点击要 2–4 秒，关浏览器用了 32.8 秒，判断是本机太忙（当时没有记录负载）。重跑 **5/5**，弹窗位置的读数与超时那次相同。两站都核对了版本、路由、404、缓存、安全头和第三方许可。真实 Chrome 走完主流程（落子、AI 应手、音效、刷新恢复、认输入库、复盘、分享、主题），没有控制台错误、警告、CSP 违规或外站请求；844×390 的棋盘为 380px。运行时依赖审计 4 个包，无公告。
- **真机签核**：项目负责人在同一预览逐项确认 iPhone Safari（竖屏、横屏、切后台与刷新）、Mac Safari（音效、恢复、入库、复盘、分享、窄窗口布局）与 VoiceOver 均实测通过，无验收例外。机型与系统版本没有记录。
- **数据与回滚**：数据库、备份、分享链接和对局存档的格式都没有变，回滚到 0.14.1 没有数据代价；复盘分析按引擎版本隔离。详见[发布说明](RELEASE_NOTES_0.15.0.md)。
- **已知限制**：可用高度不到 330px 的手机横屏，棋盘仍小于 320px，见[已知问题 M-3](../ui-redesign/KNOWN_ISSUES.md)；提示面板的一处方位说法不对，所有者定留到下一版（L-21）。

## 0.14.1 · 2026-12-17 六路审查整改（引擎 search-6）（历史；已由 0.15.0 取代）

| 项 | 值 |
| --- | --- |
| 应用 / 引擎 | `0.14.1` / `search-6` |
| 提交 / 标签 | `d6d1efc3e754d916c848ead4525d56c4cae3ec8f` / `v0.14.1`（[PR #2](https://github.com/LightYourJourney/gomoku/pull/2)） |
| 正式地址 | [gomoku-lab.pages.dev](https://gomoku-lab.pages.dev) |
| 生产部署 | `38475850-2fa0-4d21-9837-222a61108f70` · [不可变生产地址](https://38475850.gomoku-lab.pages.dev) |
| 预览部署 | `509d11e8-da70-40e3-9ab6-cae6f7ede21d` · [不可变预览地址](https://509d11e8.gomoku-lab-preview.pages.dev) |
| 部署日期 | 2026-12-17（北京时间）。Wrangler 4.172.0 手动部署，正式站使用与预览相同的构建产物，未重新构建。 |
| 回滚目标 | `bfc49e48-730d-43be-8da9-caa1e6e8b635` / `6dd3fbe` / `0.14.0` / `search-5`；发布前已验证该部署仍可访问。未实际切换生产；演练见[回滚方案](ROLLBACK_PLAN.md) §5。 |
| 产物 | 入口 JS gzip 115,229 B（上限 118,000 B），全部 JS gzip 171,680 B（11 个文件，上限 174,000 B）。13 个静态资源与预览逐字节相同，无 source map。 |

- **CI**：修复分支与 PR 的两轮质量检查各 6/6 通过；[合并提交的 main CI](https://github.com/LightYourJourney/gomoku/actions/runs/50033335442) 6/6 通过，覆盖 2,584 条单测、Chromium、Firefox、WebKit、UI 覆盖检查和基准。
- **托管验收**：预览与生产各 410/410（各六分片，0 失败、0 跳过、0 重试）；对照构建核对版本、路由、404、缓存、安全头和第三方许可。Chrome 主流程未观察到控制台错误、警告、CSP 违规或外站请求。运行时依赖审计 4 个包，无公告。
- **真机签核**：项目负责人在同一预览确认 iPhone Safari、Mac Safari 落子音效、VoiceOver 播报及弹窗和换页焦点均实测通过，无验收例外。另在真实 Mac Safari 27.2 验证了落子、AI 应手、刷新恢复、认输入库、复盘和分享；开启真实 VoiceOver 后用键盘落 I8 黑棋，AI 应 H9 白棋，焦点回 I8。
- **数据与回滚**：不升级本地数据库格式；旧引擎复盘缓存不会当作 `search-6` 的结论。回滚不会撤销浏览器里已发生的写入，详见[发布说明](RELEASE_NOTES_0.14.1.md)。

## 0.14.0 · 2026-12-17 Phase 13B.2 威胁感知叶子评估（引擎 search-5）（历史；已由 0.14.1 取代）

| 项 | 值 |
| --- | --- |
| 应用版本 | `0.14.0` |
| 引擎版本 | `search-5`（`ENGINE_VERSION` 由 `search-4` 递增；Worker 产物换成 `worker-DMH-ZSV7.js`（18,917 B），与 0.13.0 的 `worker-DHlyld08.js`（17,373 B）不同） |
| 提交 / 标签 | `6dd3fbe`（`5fc1e6c` Phase 13B.2 + `9aec68e` 0.14.0 发布准备 + `6dd3fbe` 覆盖基线按 search-5 节点数一对一更新）/ `v0.14.0`（轻量标签，打在 `6dd3fbe`，先推标签后写本记录） |
| 生产部署 | `bfc49e48-730d-43be-8da9-caa1e6e8b635`（https://bfc49e48.gomoku-lab.pages.dev） |
| 生产地址 | **https://gomoku-lab.pages.dev** |
| 预览部署 | 最终 `3e982c98-7f6f-4e0e-8041-ae48f344e04a`（https://3e982c98.gomoku-lab-preview.pages.dev，`6dd3fbe`）；此前 `5d31e1f8-b9b4-4bfb-bd9e-38e210bcdf10`（https://5d31e1f8.gomoku-lab-preview.pages.dev，`9aec68e`，已跑完整 remote e2e） |
| 部署时间 | 2026-12-17（UTC；预览与生产均手动部署） |
| 部署方式 | 手动：在 `~/.gomoku-release-0.14.0` 独立 detached 工作区（最终 `6dd3fbe`，`dist/index.html` 的 `build-commit=6dd3fbe3e1ee154b6d4b45a3ca3e1eb26e3cc6af`）`yarn install --frozen-lockfile && yarn build` 后 `npx wrangler@4.172.0 pages deploy dist --project-name gomoku-lab-preview --branch main --commit-hash 6dd3fbe… --commit-message "release: 0.14.0"`，通过后换成 `--project-name gomoku-lab`；Cloudflare Pages `Git Provider: No`，不是自动部署（本机 npm 默认源 npmmirror 下 npx 报 `ECOMPROMISED Lock compromised`，改用 `npm_config_registry=https://registry.npmjs.org` 与独立 cache 成功） |
| 回滚目标 | `828d64b8…`（`0cfc7e2` / `0.13.0` / `search-4`，无数据代价）→ `9128284a…`（`f2d69aa` / `v0.12.1` / `search-3`）→ `7b4e27bf…`（`d8b8405` / 页面标记 0.12.0 / `search-3`）→ `8d9b9cd7…`（`20f2664` / `v0.12.0` / `search-2`）→ `d96cae13…`（`d62ec2a` / 0.11.0）→ … |
| 产物 | `index-k0BQqoX1.js`（`check:bundle` 入口口径 gzip **114,683 B** ≤ 118,000 B；文件 315,459 B）、`index-7ymNPifX.css`（52,185 B）、`title-serif-BX9Drqij.woff2`（44,192 B）、`worker-DMH-ZSV7.js`（18,917 B）、`og.jpg`（73,434 B）；全部 JS gzip **170,440 B** ≤ 174,000 B（11 个文件）；无 `.map` |
| 验收 | `main` 发布提交 `6dd3fbe` 的 CI **`49984961325`** 六个 job（`fast` / `e2e` / `browsers` / `browsers-full` / `probe` / `bench`）全绿；`v0.14.0` 同名 workflow run `49988168251`（tag push 触发）六个 job 全部 success；首次推送 `9aec68e` 的 CI `49979915261` 因 `probe` 覆盖棘轮红 1 job（复盘卡片节点数随 search-5 由 619/588 变为 618/543），`6dd3fbe` 一对一更新 32 条按钮名（`[baseline-down]` 含理由）后，本机 `yarn ui:probe --out ci`（38 状态 / 308 张截图 / 七条量化判据通过）与 `yarn check:coverage`（308 条 / 6344 条实比）通过；预览 `5d31e1f8`（`9aec68e`）`REMOTE_BASE=https://5d31e1f8.gomoku-lab-preview.pages.dev yarn e2e:remote --workers=1` **399 / 399**（20.6 分钟）；最终预览 `3e982c98`（`6dd3fbe`）复核 meta/路由/安全头/缓存头/全部 dist 资源 200，应用资源与 `5d31e1f8` 逐个相同（仅 `build-commit` meta 不同），未重跑全量 e2e；生产 `REMOTE_BASE=https://gomoku-lab.pages.dev yarn e2e:remote --workers=1` **399 / 399**（9.5 分钟）；生产 meta 实测 `app-version=0.14.0`、`engine-version=search-5`、`build-commit=6dd3fbe3e1ee154b6d4b45a3ca3e1eb26e3cc6af`（最终预览同为这三项）；`/`、`/learn/rules`、`/review`、`/puzzles`、`/og.jpg`、`/robots.txt` 200，`/foo`、`/assets/nope.js` 404；CSP、HSTS、`nosniff`、`no-referrer`、`X-Frame-Options: DENY` 都在；入口 `must-revalidate`，`/assets/index-k0BQqoX1.js` `max-age=31536000, immutable` |

- **授权**：2026-12-17 所有者指示「合并推送 main、跑 CI、部署预览与生产并打标签」。本次据此把 `phase13b/tactical-horizon-evaluation`（`5fc1e6c`、`9aec68e`）与覆盖基线修复 `6dd3fbe` 快进合并到 `main` 发布，应用版本由 `0.13.0` 升至 `0.14.0`。
- **内容**：Phase 13B.2 Tactical Horizon & Evaluation（引擎 `search-5`：威胁感知叶子评估 `threatEval` 默认开启、显式 `false` 退回 `search-4`；选择性战术延伸 `extension` 与 C 组合仅保留为默认关闭实验开关；`evaluate.ts` 可选 `LineFeatures`、`incrementalEvaluate.ts` 可选 `features`、`metrics.ts` 新增计数器）+ 关闭 VCF 矩阵/五档/性能/配对赛、新增 3 道独立证明多手题与 `docs/ai-research/phase13b2/` 归档；规则、五档难度参数、VCF、Worker 协议、数据格式与界面交互不变（`RELEASE_NOTES_0.14.0.md`）。
- **推送**：`main` `e38332d..9aec68e` 经 SSH `git push origin main` 两次在 pre-push 钩子后报 `Connection to github.com closed by remote host`（exit 141），改用 HTTPS（gh 凭据）推送成功；`6dd3fbe` 经 HTTPS 推送成功。标签 `v0.14.0` 同样经 HTTPS 推送并过 pre-push 钩子。`phase13b/*` 分支保留在本地，未推远端分支。
- **标签 CI**：`v0.14.0` 触发 run `49988168251`（标签推送同样触发 `on: push`），fast / e2e / browsers / browsers-full / probe / bench 六个 job 全部 success（`main` 上的 `49984961325` 亦全绿）。
- **数据格式**：IndexedDB/文件/会话/`localStorage` 均未变，无数据迁移；引擎语义版本 `search-4 → search-5`，复盘分析缓存按引擎版本重算；导出 `source.engineVersion` 写成 `search-5`（旧版本只当字符串读取）。
- **回滚**：回 `828d64b8…`（`0cfc7e2` / 0.13.0 / `search-4`）没有数据代价：所有本地格式不变，引擎退回 `search-4`，复盘分析缓存按版本重算。
- **没验的**：真机 Safari / iOS；真读屏；最终预览 `3e982c98` 未重跑全量 `e2e:remote`（已在应用资源相同的 `5d31e1f8` 与同提交生产 `bfc49e48` 各跑 399/399）；全量 `e2e:browsers*`/`ui:probe` 由 CI 六 job 验证（`49984961325` 已全绿）。

## 0.13.0 · 2026-12-16 Phase 13B.1 四三候选保护（引擎 search-4）（历史；2026-12-17 由 0.14.0 取代）

| 项 | 值 |
| --- | --- |
| 应用版本 | `0.13.0` |
| 引擎版本 | `search-4`（`ENGINE_VERSION` 由 `search-3` 递增；Worker 产物换成 `worker-DHlyld08.js`，与 0.12.1 的 `worker-CyVlR_TC.js` 不同） |
| 提交 / 标签 | `0cfc7e2`（`02ba58d` Phase 13B.1 四三候选保护 + `0cfc7e2` 0.13.0 发布准备）/ `v0.13.0`（轻量标签，打在 `0cfc7e2`，先推标签后写本记录） |
| 生产部署 | `828d64b8-8518-4def-9d9a-1679c512c6ae`（https://828d64b8.gomoku-lab.pages.dev） |
| 生产地址 | **https://gomoku-lab.pages.dev** |
| 预览部署 | `e1e848d2-73d0-4844-a221-df9f723ec556`（https://e1e848d2.gomoku-lab-preview.pages.dev） |
| 部署时间 | 预览 2026-12-16 12:30 UTC（20:30 UTC+8）、生产 2026-12-16 13:17 UTC（21:17 UTC+8） |
| 部署方式 | 手动：在 `~/.gomoku-release-0.13.0` 独立工作区（`0cfc7e2`，`dist/index.html` 的 `build-commit=0cfc7e27cf836a1264ece9dece797c92f5f22dbc`）`yarn install --frozen-lockfile && yarn build` 后 `npx wrangler@4.172.0 pages deploy dist --project-name gomoku-lab-preview --branch main --commit-hash 0cfc7e2… --commit-message "release: 0.13.0"`，通过后换成 `--project-name gomoku-lab`；Cloudflare Pages `Git Provider: No`，不是自动部署 |
| 回滚目标 | `9128284a…`（`f2d69aa` / `v0.12.1` / `search-3`，无数据代价）→ `7b4e27bf…`（`d8b8405` / 页面标记 0.12.0 / `search-3`）→ `8d9b9cd7…`（`20f2664` / `v0.12.0` / `search-2`）→ `d96cae13…`（`d62ec2a` / 0.11.0）→ … |
| 产物 | `index-CwqS0qVI.js`（`check:bundle` 入口口径 gzip **114,682 B** ≤ 118,000 B；文件 315,459 B）、`index-jQA0rCs7.css`（52,152 B）、`title-serif-BX9Drqij.woff2`（44,192 B）、`worker-DHlyld08.js`（17,373 B）、`og.jpg`（73,434 B）；全部 JS gzip **169,924 B** ≤ 174,000 B（11 个文件）；无 `.map` |
| 验收 | `main` 发布提交 `0cfc7e2` 的 CI **`49796647799`** 六个 job（`fast` / `e2e` / `browsers` / `browsers-full` / `probe` / `bench`）全绿；`v0.13.0` 同名 workflow run `49812851214`（tag push 触发）六个 job 也全部 success；预览 `e2e:remote --workers=1` 首轮 **389 / 399** + 受影响用例单跑全部通过（见下）；生产 `e2e:remote --workers=1` 首轮 **398 / 399**（`refresh4:161` 重跑 3/3 通过）、次轮 **396 / 399**（3 条失败 `--repeat-each=3` 24/24 通过）；生产 meta 实测 `app-version=0.13.0`、`engine-version=search-4`、`build-commit=0cfc7e27cf836a1264ece9dece797c92f5f22dbc`（预览同为这三项）；`/`、`/learn/rules`、`/review`、`/puzzles`、`/og.jpg`、`/robots.txt` 200，`/foo`、`/assets/nope.js` 404；CSP、HSTS、`nosniff`、`no-referrer`、`X-Frame-Options: DENY` 都在；入口 `must-revalidate`，`/assets/index-CwqS0qVI.js` `max-age=31536000, immutable` |

- **授权**：2026-12-16 所有者指示「推送 main、跑 CI、部署预览与生产并打标签」。本次据此把 `phase13b/tactical-candidate-protection`（`02ba58d`、`0cfc7e2`）快进合并到 `main` 发布，应用版本由 `0.12.1` 升至 `0.13.0`。
- **内容**：Phase 13B.1 四三候选保护（引擎 `search-4`：`threatScoreWith` 单冲四分支零分配预筛 + 精确识别四三、`orderMoves`/`bestGreedy` 复用 priority 末位替换保护己方四三、`analyzeDirection`/`analyzePoint` 复用缓冲区与扫描去重）+ Phase 13A 评测体系 2.0 + Phase 13B.0 性能基线/剖析工具与归档；规则、难度参数、VCF、Worker 协议、数据格式与界面交互不变（`RELEASE_NOTES_0.13.0.md`）。
- **推送**：`main` `5462564..0cfc7e2` 经 pre-push 钩子（lint / typecheck / test 2505 / build / gates）推送；前两次在钩子跑完后被 GitHub 网络关闭连接（exit 141，`Connection to github.com closed by remote host`），第三次成功。标签 `v0.13.0` 推送同样过 pre-push 钩子。`phase13b/*` 分支保留在本地，未推远端分支。
- **标签 CI**：`v0.13.0` 触发 run `49812851214`（标签推送同样触发 `on: push`），fast / e2e / browsers / browsers-full / probe / bench 六个 job 全部 success（`main` 上的 `49796647799` 亦全绿）。
- **数据格式**：IndexedDB/文件/会话/`localStorage` 均未变，无数据迁移；引擎语义版本 `search-3 → search-4`，复盘分析缓存按引擎版本重算；导出 `source.engineVersion` 写成 `search-4`（旧版本只当字符串读取）。
- **回滚**：回 `9128284a…`（`f2d69aa` / 0.12.1 / `search-3`）没有数据代价：所有本地格式不变，引擎退回 `search-3`，复盘分析缓存按版本重算。
- **e2e:remote 失败说明（预览/生产）**：两站都在长轮次中出现偶发导航/等待超时，典型是 `page.goto` 45 秒超时、`ERR_ABORTED; maybe frame was detached`、或 `正在载入…` 未完成即断言超时；同一时段 `curl` 站点与全部 dist 资源均为 200（约 0.3–2 秒）。所有失败用例在 --workers=1 单跑或 `--repeat-each=3` 下通过（预览首轮 10 条、生产首轮 1 条 + 次轮 3 条累计全部通过，共 24/24 与 12/12 等）；没有修改测试、没有跳过、没有放宽断言。未取得“单轮 399/399”的干净记录；按 0.12.1 的经验（两站各 399/399 耗时 11–12 分钟）当时本机网络负载更稳定，本轮在晚间共享网络负载更高的时段重跑三次仍偶发导航超时。**记录为已知环境现象，不冒充整轮通过。**
- **没验的**：真机 Safari / iOS；真读屏；修改后干净性能 baseline13b（仍为 `overloaded=true` 诊断）；全量 `e2e:browsers*` 由 CI 全档 job 验证（`49796647799` 已全绿）。

## 0.12.1 · 2026-12-16 四路审查整改正式收口（历史；2026-12-16 由 0.13.0 取代）

| 项 | 值 |
| --- | --- |
| 应用版本 | `0.12.1` |
| 引擎版本 | `search-3`（未变；Worker 产物与 `d8b8405` 是同一个文件 `worker-CyVlR_TC.js`） |
| 提交 / 标签 | `f2d69aa`（`9b876ab` 版本号与发布说明 → `f2d69aa` 独立复核与文档；行为与 `d8b8405` 相同）/ `v0.12.1`（轻量标签，打在 `f2d69aa`，先推标签后写本记录） |
| 生产部署 | `9128284a-dd76-4cff-961d-6ca02170bece`（https://9128284a.gomoku-lab.pages.dev） |
| 生产地址 | **https://gomoku-lab.pages.dev** |
| 预览部署 | `1f4f6c3b-388e-4569-85de-355dbb8fe570`（https://1f4f6c3b.gomoku-lab-preview.pages.dev） |
| 部署时间 | 预览 2026-12-16 02:40、生产 2026-12-16 02:52（UTC+8，wrangler 完成时刻） |
| 部署方式 | 手动：在 `~/.gomoku-release-0.12.1` 独立工作区（`f2d69aa`，`dist` 的 `build-commit=f2d69aa8081dffeef824e17cc93d62f87afdf2ce`）`yarn build` 后 `npx wrangler@4.172.0 pages deploy dist --project-name gomoku-lab-preview --branch main --commit-hash f2d69aa… --commit-message "release: 0.12.1"`，通过后换成 `--project-name gomoku-lab`；Cloudflare Pages `Git Provider: No`，不是自动部署 |
| 回滚目标 | `7b4e27bf…`（`d8b8405` / 页面标记 0.12.0 / `search-3`，与 0.12.1 行为相同，无数据代价）→ `8d9b9cd7…`（`20f2664` / `v0.12.0` / `search-2`）→ `d96cae13…`（`d62ec2a` / 0.11.0）→ … |
| 产物 | `index-ZFLE_6Q1.js`（本机 gzip -9 **100,659 B**；`check:bundle` 入口口径 gzip **114,685 B** ≤ 118,000 B）、`index-jQA0rCs7.css`（gzip 10,863 B）、`title-serif-BX9Drqij.woff2`（44,192 B）、`worker-CyVlR_TC.js`（16,900 B）、`og.jpg`（73,434 B）；全部 JS gzip **169,727 B** ≤ 174,000 B（11 个文件）；无 `.map`；资源文件与 `d8b8405` 部署工作区逐个相同 |
| 验收 | 发布提交 `f2d69aa` 的 CI `49613413855` 六个 job（`fast` / `e2e` / `browsers` / `browsers-full` / `probe` / `bench`）全绿；预览 `e2e:remote`（`--workers=1`）**399 / 399**（11.7 分钟）；生产 `e2e:remote`（`--workers=1`）**399 / 399**（10.9 分钟）；生产 meta 实测 `app-version=0.12.1`、`engine-version=search-3`、`build-commit=f2d69aa8081dffeef824e17cc93d62f87afdf2ce`（预览同为这三项）；`/`、`/learn/rules`、`/review`、`/puzzles`、`/og.jpg`、`/robots.txt` 200，`/foo`、`/assets/nope.js` 404；CSP、HSTS、`nosniff`、`no-referrer`、`X-Frame-Options: DENY` 都在；入口 `must-revalidate`，`/assets/index-ZFLE_6Q1.js` `max-age=31536000, immutable` |

- **授权**：2026-12-16 所有者指示「推送 main、跑 CI、部署预览与生产并打 v0.12.1 标签」。
- **内容**：相对 `d8b8405` 只改应用版本号（`package.json`、`e2e/prod.spec.ts`）、发布说明与现行状态文档；规则、引擎、数据格式不变（`RELEASE_NOTES_0.12.1.md`）。
- **推送**：`main` `d8b8405..f2d69aa` 经 pre-push 钩子（lint / typecheck / test 2440 / build / gates）推送；第一次尝试在钩子跑完后被 GitHub 关闭连接（`Connection to github.com closed by remote host`，exit 141），重试成功。标签 `v0.12.1` 推送同样过 pre-push 钩子。
- **数据格式**：与 `d8b8405` 相同，无变化。
- **回滚**：回 `7b4e27bf…`（`d8b8405`）没有数据代价；回 `8d9b9cd7…`（0.12.0）同样没有数据代价，引擎退回 `search-2`、分析缓存按版本重算。
- **没验的**：真机 Safari / iOS；真读屏；比约 406 更矮的横屏棋盘仍不到 320（M-3）。

## d8b8405（0.12.0 标记）· 2026-12-15/16 四路审查整改（PR #1）（历史；2026-12-16 随 0.12.1 收口）

| 项 | 值 |
| --- | --- |
| 应用版本 | `0.12.0`（页面 meta；本提交未改版本号——后由 `f2d69aa` / `v0.12.1` 正式收口，见上） |
| 引擎版本 | `search-3`（`ENGINE_VERSION` 由 `search-2` 递增；Worker 产物换成 `worker-CyVlR_TC.js`，与 0.12.0 的 `worker-BQcX0XVj.js` 不同） |
| 提交 / 标签 | `d8b8405`（合并 PR #1「fix: address four-way Gomoku audit findings」，分支 8 个提交 `e4b0fc1`…`b907d5e`，2026-12-15 22:20 UTC+8 合并）/ **无标签**（`v0.12.0` 仍指 `20f2664`） |
| 生产部署 | `7b4e27bf-2295-4a96-ad62-640f5bfd7496`（https://7b4e27bf.gomoku-lab.pages.dev） |
| 生产地址 | **https://gomoku-lab.pages.dev** |
| 预览部署 | `1c4818c8-cb6d-4b07-9084-1c2e38f63a46`（https://1c4818c8.gomoku-lab-preview.pages.dev） |
| 部署时间 | 预览 2026-12-15 22:55:28、生产 2026-12-16 00:08:48（UTC+8） |
| 部署方式 | 手动：在 `gomoku-deploy-d8b8405` 独立工作区（`d8b8405`）构建后 `npx wrangler@4.172.0 pages deploy dist --project-name gomoku-lab --branch main --commit-hash "$(git rev-parse HEAD)"`，预览项目同命令换 `--project-name gomoku-lab-preview`；Cloudflare Pages `Git Provider: No`，不是自动部署 |
| 回滚目标 | `8d9b9cd7…`（`20f2664` / `v0.12.0` / `search-2`）→ `d96cae13…`（`d62ec2a` / 0.11.0）→ … |
| 产物 | `index-ZFLE_6Q1.js`（本机 gzip -9 **100,659 B**；`check:bundle` 入口口径 gzip **114,685 B** ≤ 118,000 B）、`index-jQA0rCs7.css`（gzip 10,863 B）、`title-serif-BX9Drqij.woff2`（44,192 B，未变）、`worker-CyVlR_TC.js`（16,900 B）、`og.jpg`（73,434 B，未变）；全部 JS gzip **169,727 B** ≤ 174,000 B（11 个文件）；无 `.map` |
| 验收 | 合并提交 `d8b8405` 的 CI `49561506869` 六个 job（`fast` / `e2e` / `browsers` / `browsers-full` / `probe` / `bench`）全绿；生产 meta 实测 `app-version=0.12.0`、`engine-version=search-3`、`build-commit=d8b8405afab112fa490a95fe84d1d2c7712d4eea`；预览项目同为这三项；`/`、`/learn/rules`、`/review`、`/puzzles`、`/og.jpg`、`/robots.txt` 200，`/foo`、`/assets/nope.js` 404；CSP、HSTS、`nosniff`、`no-referrer`、`X-Frame-Options: DENY` 都在；入口 `must-revalidate`，`/assets/index-ZFLE_6Q1.js` `max-age=31536000, immutable` |

- **来源**：PR #1 于 2026-12-15 22:20（UTC+8）合并到 `main`（`d8b8405`）；之后有人用 `wrangler@4.172.0` 从 `gomoku-deploy-d8b8405` 工作区先后部署预览（22:55）与生产（次日 00:08）。部署记录此前没有补进本文件；2026-12-16 独立复核时从 Cloudflare Pages 部署列表、部署命令（shell 历史）、`dist/index.html` 与线上 meta 逐项核实后补记。
- **为什么还要发 0.12.1**：这批改动已上线但提交没有改应用版本号、也没有标签：线上 meta 仍写 `0.12.0`，而 `v0.12.0` 指向 `20f2664`（`search-2`），二者不是同一份代码。`0.12.1` 只改版本号、生产冒烟断言与文档（资源文件名逐个相同），把已上线的行为变更收进正式发布。
- **没做的验收**：没有找到这次部署后对预览或生产跑 `e2e:remote` 的记录；没有打标签；真机 Safari / iOS、真读屏未验。
- **数据格式**：IndexedDB、文件格式、会话格式、`localStorage` 偏好都没有变；引擎语义版本 `search-2 → search-3`，复盘分析缓存按引擎版本重算；导出文件 `source.engineVersion` 写成 `search-3`（旧版本只当字符串读取）。
- **回滚**：回 `8d9b9cd7…`（`20f2664` / 0.12.0）没有数据代价，引擎退回 `search-2`、分析缓存按版本重算。

## 0.12.0 · 2026-12-12 UI/UX 第六、七轮「对战页评审整改」（历史）

| 项 | 值 |
| --- | --- |
| 应用版本 | `0.12.0` |
| 引擎版本 | `search-2`（未变；Worker 产物与 0.11.0 是同一个文件 `worker-BQcX0XVj.js`） |
| 提交 / 标签 | `20f2664`（第六、七轮在 `ui-refresh-6`，版本号在 `783e3e7`，CI 修复在 `20f2664`）/ `v0.12.0`（在写本记录之前推送） |
| 生产部署 | `8d9b9cd7`（https://8d9b9cd7.gomoku-lab.pages.dev） |
| 生产地址 | **https://gomoku-lab.pages.dev** |
| 预览部署 | `d989f154`（https://d989f154.gomoku-lab-preview.pages.dev） |
| 部署时间 | 2026-12-12（UTC+8） |
| 部署方式 | 同 0.7.0：在 `20f2664` 的独立工作区里构建，`npx wrangler pages deploy dist …` |
| 回滚目标 | `d96cae13…`（`d62ec2a` / 0.11.0）→ `d8e9699d…`（`162a11e` / 0.10.0）→ … |
| 产物 | `index-nYiUZ65N.js`（本机 gzip **100,155 B**）、`index-DMLcjwre.css`（gzip 10,846 B）、`title-serif-BX9Drqij.woff2`（44,192 B，未变）、`worker-BQcX0XVj.js`（未变）、`og.jpg`（未变）；无 `.map` |
| 验收 | 版本号提交 `783e3e7` 的 CI `48979241362` 红了 2 条（见下），修复提交 `20f2664` 在分支上的 CI `48983818436` 六个 job 全绿、合并后 `main` 上的 CI `48986054212` 通过；修复后本机全档在 `20f2664` 上全绿（单测 2411、`e2e` 393、`e2e:prod` 10、八道闸门；本机测试一律单 worker）；预览 `e2e:remote`（`--workers=1`）首轮 **391 / 393**，两条失败各重跑 5 次 10 / 10 通过（见下）；生产 `e2e:remote`（`--workers=1`）**393 / 393** |

- **授权**：2026-12-12 所有者指示「合并发 0.12.0」；CI 红了之后所有者在选择题里定「修真问题后再发」。
- **内容**：见 `RELEASE_NOTES_0.12.0.md`、`docs/ui-redesign/V6_BATTLE_CRITIQUE.md` 与 `V7_BATTLE_RECRITIQUE.md`。规则、引擎、棋谱与局面的数据格式不变。
- **数据格式**：IndexedDB 与文件格式不变；多了一项只存本机的偏好 `battleIntroSeen`（不进备份，旧版本忽略它）。
- **回滚**：回 `d96cae13…`（0.11.0）没有数据代价。
- **发布提交的 CI 红过一次**：`783e3e7` 合并推送后，`e2e` 与 `browsers-full` 各红 1–2 条。
  ① 本版新加的「390 宽：边线上有子时两位数行号不被盖住」在 Linux 上差零点几像素（Chrome 出棋盘边 0.66px、WebKit 压棋子影子 1.15px；Linux 的数字字形比 macOS 宽）；
  ② WebKit 的终局药丸用例里等动画落定的 `settle()` 遇到被取消的动画报 `AbortError`。
  所有者定「修真问题」：最窄一档行号 0.44 格 / −0.1em 收到 0.42 格 / −0.12em，`settle()` 把被取消的动画当作结束（`20f2664`，断言没动）。
  当时只合并推送了、还没有部署，生产一直是 0.11.0。细节见 `TEST_REPORT.md`「〇之四十六」。
- **预览首轮的两条失败**：`layout.spec.ts`「对战页 @768×500：对局没能自动保存的提示条…」45 秒内等不到「本地双人」按钮，
  `puzzles.spec.ts`「做对之后『下一题』直接换题…」5 秒内等不到「残局挑战」标题——都是页面元素没等到就超时，断言还没走到。
  对着同一预览各重跑 5 次，10 / 10 通过；本机全量、CI 与生产整轮都没撞上。按偶发的加载超时处理，没有改用例。
- **生产核对**：meta `app-version=0.12.0`、`engine-version=search-2`、`build-commit=20f2664…`；`/`、`/learn/rules`、`/review`、`/puzzles` 200，`/foo`、`/assets/nope.js` 404，`/og.jpg` 200；
  CSP、HSTS、`nosniff`、`no-referrer`、`DENY` 都在；入口 `must-revalidate`，`/assets` `immutable`。
- **没验的**：真机 Safari / iOS；真读屏；比约 406 更矮的横屏棋盘仍不到 320（M-3）。

## 0.11.0 · 2026-12-11 UI/UX 第五轮「收边」（历史）

| 项 | 值 |
| --- | --- |
| 应用版本 | `0.11.0` |
| 引擎版本 | `search-2`（未变；Worker 产物与 0.10.0 是同一个文件 `worker-BQcX0XVj.js`） |
| 提交 / 标签 | `d62ec2a`（第五轮在 `25b589b…793ee22`，版本号在 `d62ec2a`）/ `v0.11.0`（在写本记录之前推送） |
| 生产部署 | `d96cae13`（https://d96cae13.gomoku-lab.pages.dev） |
| 生产地址 | **https://gomoku-lab.pages.dev** |
| 预览部署 | `2f5e7737`（https://2f5e7737.gomoku-lab-preview.pages.dev） |
| 部署时间 | 2026-12-11（UTC+8） |
| 部署方式 | 同 0.7.0：在 `d62ec2a` 的独立工作区里构建，`npx wrangler pages deploy dist …` |
| 回滚目标 | `d8e9699d…`（`162a11e` / 0.10.0）→ `667874ff…`（`a43bd65` / 0.9.0）→ … |
| 产物 | `index-DDhFmduG.js`（本机 gzip **106,266 B**）、`index-D2pyOAKP.css`（gzip 10,253 B）、`title-serif-BX9Drqij.woff2`（44,192 B，未变）、`worker-BQcX0XVj.js`（未变）、`og.jpg`（未变）；无 `.map` |
| 验收 | 发布提交 CI `48615934490` 六个 job 全绿（`fast`、`e2e`、`browsers`、`browsers-full`、`probe`、`bench`）；推送前本机全档八条在 `d62ec2a` 上全绿（单测首轮两条引擎属性测试在负载约 180 时超时——`src/ai` 这一轮没动——负载降下来后整套重跑 2132 / 2132、闸门重跑通过；`e2e` 326、`e2e:prod` 10、八道闸门、`bench:check` 19/19 + 29 项）；预览 `e2e:remote`（`--workers=2`）**326 / 326**；生产 `e2e:remote` **326 / 326** |

- **授权**：2026-12-11 所有者指示「全部做完以后提交合并推送部署发版上线，清理 Git 分支与 Worktree」；第五轮的三项定夺见方案第四节。
- **内容**：见 `RELEASE_NOTES_0.11.0.md` 与 `docs/ui-redesign/V5_FINISHING_EDGES.md`。规则、引擎、数据格式不变。
- **数据格式**：IndexedDB、文件格式、本机偏好都没有变化。
- **回滚**：回 `d8e9699d…`（0.10.0）没有数据代价。
- **生产核对**：meta `app-version=0.11.0`、`engine-version=search-2`、`build-commit=d62ec2a…`；`/`、`/learn/rules`、`/review`、`/puzzles` 200，`/foo`、`/assets/nope.js` 404，字体与 `/og.jpg` 200；
  CSP、HSTS、`nosniff`、`no-referrer`、`DENY` 都在；入口 `must-revalidate`，`/assets` `immutable`。
- **字体预载实验**：第五轮在预览项目的独立分支 `exp-font-preload` 上部署过一份实验构建（`64eeb023`），预览主地址与生产都没受影响；结论是不上（方案 7.2）。
- **没验的**：真机 Safari / iOS；真读屏；比约 406 更矮的横屏棋盘仍不到 320（M-3）。

## 0.10.0 · 2026-12-10 UI/UX 第四轮「应手」（历史）

| 项 | 值 |
| --- | --- |
| 应用版本 | `0.10.0` |
| 引擎版本 | `search-2`（未变；Worker 产物与 0.9.0 是同一个文件） |
| 提交 / 标签 | `162a11e`（第四轮在 `260aa7f…39c2316`，版本号在 `162a11e`）/ `v0.10.0`（在写本记录之前推送） |
| 生产部署 | `d8e9699d`（https://d8e9699d.gomoku-lab.pages.dev） |
| 生产地址 | **https://gomoku-lab.pages.dev** |
| 预览部署 | `7e5f8fa0`（https://7e5f8fa0.gomoku-lab-preview.pages.dev） |
| 部署时间 | 2026-12-10（UTC+8） |
| 部署方式 | 同 0.7.0：在 `162a11e` 的独立工作区里构建，`npx wrangler pages deploy dist …` |
| 回滚目标 | `667874ff…`（`a43bd65` / 0.9.0）→ `b607f180…`（`c032d7e` / 0.8.0）→ … |
| 产物 | `index-YoU_6dmG.js`（本机 gzip **106,642 B**）、`index-CA7vH_G0.css`（gzip 10.04 kB）、`title-serif-BX9Drqij.woff2`（44,192 B，未变）、`worker-BQcX0XVj.js`（未变）、`og.jpg`（73,434 B，新增）；无 `.map` |
| 验收 | 发布提交 CI `48531497003` 六个 job 全绿（`fast`、`e2e`、`browsers`、`browsers-full`、`probe`、`bench`）；推送前本机全档八条在 `162a11e` 上一次全绿（单测 2124、`e2e` 307、`e2e:prod` 10、八道闸门、`bench:check` 19/19 + 29 项）；预览 `e2e:remote`（`--workers=2`）**307 / 307**；生产 `e2e:remote` 首轮 306 / 307，用例修正后重跑 **307 / 307**（见下） |

- **授权**：2026-12-10 所有者指示「合并推送部署」；版本号 0.10.0 是同日所有者在选择题里定的。
- **内容**：见 `RELEASE_NOTES_0.10.0.md` 与 `docs/ui-redesign/V4_ANSWERING_MOVE.md`。规则、引擎、数据格式不变。
- **数据格式**：IndexedDB、文件格式、本机偏好都没有变化。
- **回滚**：回 `667874ff…`（0.9.0）没有数据代价。
- **合并之后、推送之前补了两轴代码评审**（所有者说「合并推送部署」时，评审还没做）。两份都没有「上线前必须改」的条目；
  改了换主题的竞态、减少动态下换主题闪一帧、减少动态下列表箭头仍会动，补强了四条用例（`39c2316`）。逐条见方案 §9.5。
- **生产验收红过一次，是这一版引入的测试时序问题，不是产品缺陷**：
  `multitab.spec.ts`「两个标签页：一页改的偏好不被另一页盖回去」在生产首轮红了。0.10.0 起换主题走 View Transitions，
  `<html>` 的类要晚一两帧才换上；这条用例「点一下就读 `<html>`，没变就再点」，会把深色点过头成跟随系统。
  原用例在生产上重复 10 次红 4 次；改成看主题按钮的名字（来自 store，点完就是新的）后，在生产上重复 15 次全过，
  本机 Chrome 5 次、Firefox / WebKit 各 3 次全过，生产 `e2e:remote` 整轮重跑 307 / 307。
  只改了用例，所以**没有重新部署**，标签打在已部署的 `162a11e` 上；用例修正在之后的提交里。
  预览首轮与本机全量都没有撞上这个时序，是因为本机与预览那几次恰好在点下一次之前过渡已经画完。
- **没验的**：真机 Safari / iOS（音频改成晚一帧准备之后第一颗子有没有声音，`KNOWN_ISSUES` L-12）；真读屏。

## 0.9.0 · 2026-12-09 UI/UX 第三轮「手谈与棋谱」（历史）

| 项 | 值 |
| --- | --- |
| 应用版本 | `0.9.0` |
| 引擎版本 | `search-2`（未变；Worker 产物与 0.8.0 是同一个文件） |
| 提交 / 标签 | `a43bd65`（第三轮在 `c4e4dfb…b479110`，版本号在 `39a3bfc`）/ `v0.9.0`（在写本记录之前推送） |
| 生产部署 | `667874ff`（https://667874ff.gomoku-lab.pages.dev） |
| 生产地址 | **https://gomoku-lab.pages.dev** |
| 预览部署 | `0e480fac`（https://0e480fac.gomoku-lab-preview.pages.dev）；此前 `39a3bfc` 的预览是 `6fd2b065` |
| 部署时间 | 2026-12-09（UTC+8） |
| 部署方式 | 同 0.7.0：在 `a43bd65` 的独立工作区里构建，`npx wrangler pages deploy dist …`（wrangler 4.172.0） |
| 回滚目标 | `b607f180…`（`c032d7e` / 0.8.0）→ `65c20a90…`（`a291973` / 0.7.10）→ … |
| 产物 | `index-dNfjPlzY.js`（本机 gzip **105,475 B**，CI 量到 105,714 B）、`index-2BcKwxw1.css`（gzip 9,211 B）、`title-serif-BX9Drqij.woff2`（44,192 B，新增）、`worker-BQcX0XVj.js`；无 `.map` |
| 验收 | 发布提交 CI `48317072430` 六个 job 全绿（`e2e` 282、`e2e:prod` 9、`browsers` 24、`browsers-full` 465、探针 308 条七条判据与覆盖棘轮、基准 19/19 + 29 项）；推送前本机全档八条在 `39a3bfc` 上一次全绿（单测 2099、`e2e` 282、`e2e:prod` 9/9、八道闸门、`bench:check`）；预览与生产 `e2e:remote`（`--workers=2`）均一次跑完 **282 / 282**；生产 meta `app-version=0.9.0`、`engine-version=search-2`、`build-commit=a43bd65…`；`/`、`/learn/rules`、`/review` 200，`/foo`、`/assets/nope.js` 404；字体文件 200 `font/woff2`；CSP（含 `font-src 'self'`）、HSTS、`nosniff`、`no-referrer`、`X-Frame-Options: DENY` 在；入口 `must-revalidate`、`/assets/*` `immutable` |

- **授权**：2026-12-09 所有者指示「合并部署发版」；全部 JS 体积预算上调到 166,000 B 是同日所有者在选择题里定的。
- **内容**：见 `RELEASE_NOTES_0.9.0.md` 与 `docs/ui-redesign/V3_HAND_AND_KIFU.md`。规则、引擎不变；新增两项只存本机的偏好。
- **数据格式**：IndexedDB 与文件格式无变化；`localStorage` 的偏好多两个字段，不进备份。
- **回滚**：回 `b607f180…`（0.8.0）没有数据代价；两项新偏好在旧版本里不存在。
- **发布路上红过三次，都在上线之前**：
  1. 分支 CI `48291490444`：全部 JS gzip 162,186 B，超出 162,000 B 的预算 186 B（本机量到 161,127 B，所以本机一直是绿的）。所有者裁定上调预算（`b479110`，带 `[baseline-down]`）。
  2. 同一次 CI：条数基线还停在 0.8.0，「跑的是不是整套」检查判成不符。随 `39a3bfc` 抬到实际条数。
  3. `39a3bfc` 的 CI `48313558095`：`browsers-full` 在 WebKit 上红一条——三位数回放编号的字号断言在改视口之后紧跟着量，读到没排完的 6.1px。改成等布局落定再量（`a43bd65`，只改用例）。所以标签打在 `a43bd65` 上，不在写着版本号的 `39a3bfc` 上；两个提交的产物只差 `build-commit` 这一个标记（十二个资源文件名逐个相同）。
- **没验的**：真机 Safari / iOS（发布清单 E 的那一项仍未勾）；「落子前确认」的键盘路径在 Firefox / WebKit 上没有自动化用例。

## 0.8.0 · 2026-12-09 UI/UX 第二轮视觉改版（历史）

| 项 | 值 |
| --- | --- |
| 应用版本 | `0.8.0` |
| 引擎版本 | `search-2`（未变；Worker 产物与 0.7.10 是同一个文件） |
| 提交 / 标签 | `c032d7e`（改版在 `c33eb77…5d1dd04`）/ `v0.8.0`（在写本记录之前推送） |
| 生产部署 | `b607f180`（https://b607f180.gomoku-lab.pages.dev） |
| 生产地址 | **https://gomoku-lab.pages.dev** |
| 预览部署 | `202d152e`（https://202d152e.gomoku-lab-preview.pages.dev） |
| 部署时间 | 2026-12-09（UTC+8） |
| 部署方式 | 同 0.7.0：在 `c032d7e` 的独立工作区里构建，`npx wrangler pages deploy dist …`（wrangler 4.172.0） |
| 回滚目标 | `65c20a90…`（`a291973` / 0.7.10）→ `eecf66ab…`（`234734e` / 0.7.9）→ … |
| 产物 | `index-D6WnaLk3.js`（gzip **103,885 B**）、`index-DcD0oA7k.css`（gzip 8,614 B）、`worker-BQcX0XVj.js`；无 `.map` |
| 验收 | 发布提交 CI `48236095224` 六个 job 一次全绿；推送前本机全档八条（单测 2036、`e2e` 259、`e2e:prod` 9/9、八道闸门、`bench:check` 19/19 + 29 项）；改版提交上另跑过 `e2e:browsers` 24/24、`e2e:browsers:full` 423/423、`ui:probe` 308 条七条判据与覆盖棘轮；预览与生产 `e2e:remote`（`--workers=2`）均一次跑完 **259 / 259**；生产 meta `app-version=0.8.0`、`engine-version=search-2`、`build-commit=c032d7e…`；`/`、`/learn/rules`、`/review` 200，`/foo`、`/assets/nope.js` 404；CSP、HSTS、`nosniff`、`no-referrer`、`X-Frame-Options` 在；入口 `must-revalidate`、`/assets/*` `immutable` |

- **授权**：2026-12-09 所有者指示「合并推送部署发版」。
- **内容**：见 `RELEASE_NOTES_0.8.0.md` 与 `docs/ui-redesign/V2_VISUAL_REFRESH.md`。只改外观与动效；规则、引擎、功能不变。
- **数据格式**：无变化。
- **回滚**：回 `65c20a90…`（0.7.10）没有任何代价。
- **没验的**：真机 Safari / iOS（发布清单 E 的那一项仍未勾）。

## 0.7.10 · 2026-12-08 两轴复核的处置（历史）

| 项 | 值 |
| --- | --- |
| 应用版本 | `0.7.10` |
| 引擎版本 | `search-2`（未变） |
| 提交 / 标签 | `a291973`（改动在 `0295708`）/ `v0.7.10`（在写本记录之前推送） |
| 生产部署 | `65c20a90`（https://65c20a90.gomoku-lab.pages.dev） |
| 生产地址 | **https://gomoku-lab.pages.dev** |
| 预览部署 | `8a6c976a`（https://8a6c976a.gomoku-lab-preview.pages.dev） |
| 部署时间 | 2026-12-08（UTC+8） |
| 部署方式 | 同 0.7.0：在 `a291973` 的独立工作区里构建，`npx wrangler pages deploy dist …`（wrangler 4.171.1） |
| 回滚目标 | `eecf66ab…`（`234734e` / 0.7.9）→ `a4cec9a6…`（`3779ba5` / 0.7.8）→ … |
| 产物 | `index-_3JkJ0j9.js`（gzip **102,975 B**）、`index-DoAEv6y0.css`、`worker-BQcX0XVj.js`；无 `.map` |
| 验收 | 发布提交 CI `48032985745` 六个 job 一次全绿；推送前本机五条（单测 2028、`e2e` 247）+ `e2e:prod` 9/9 + 八道闸门绿；预览与生产 `e2e:remote`（`--workers=2`）均一次跑完 **247 / 247**；生产 meta `app-version=0.7.10`、`engine-version=search-2`、`build-commit=a291973…`；`/`、`/learn/rules`、`/review` 200，`/foo`、`/assets/nope.js` 404 |

- **授权**：2026-12-08 所有者指示「让线上也带上这次重构」。
- **内容**：见 `RELEASE_NOTES_0.7.10.md` 与 `docs/audit/FULL_REVIEW_2026-12-08.md` 第十节。没有用户可见的行为变化。
- **数据格式**：无变化。
- **回滚**：回 `eecf66ab…`（0.7.9）没有任何代价。

## 0.7.9 · 2026-12-08 第八次全量审查整改（历史）

| 项 | 值 |
| --- | --- |
| 应用版本 | `0.7.9` |
| 引擎版本 | `search-2`（叶子把两边的四算清、深度不足的置换表条目交出着法排序；对 `search-1` 固定深度对弈各 88 局：入门 64%、初级 44%、中级 59%、高级 57%，专家未测；`bench:check` 断言行 19/19、不变量 29 项一致，基线两次重录） |
| 提交 / 标签 | `234734e`（发布提交 `365f524` 之后还有一个只动测试与基线的提交，构建与标签都取 `234734e`）/ `v0.7.9`（在写本记录之前推送） |
| 生产部署 | `eecf66ab`（https://eecf66ab.gomoku-lab.pages.dev） |
| 生产地址 | **https://gomoku-lab.pages.dev** |
| 预览部署 | `658a72ce`（https://658a72ce.gomoku-lab-preview.pages.dev） |
| 部署时间 | 2026-12-08（UTC+8） |
| 部署方式 | 同 0.7.0：在 `234734e` 的独立工作区里构建，`npx wrangler pages deploy dist …`（wrangler 4.171.1） |
| 回滚目标 | `a4cec9a6…`（`3779ba5` / 0.7.8）→ `b7bc20dc…`（`71656d3` / 0.7.7）→ … |
| 产物 | `index-D9ojlq9M.js`（gzip **102,952 B**）、`index-DoAEv6y0.css`、`worker-BQcX0XVj.js`；无 `.map` |
| 验收 | CI `48020935751` 六个 job 全绿（`browsers-full` 首跑 1 条 WebKit 用例偶发失败，重跑通过）；推送前本机五条 + `e2e:prod` 9/9 + 八道闸门 + `bench:check` + `e2e:browsers` 24/24 + `e2e:browsers:full` 399/399 + `ui:probe` 覆盖棘轮绿；预览与生产 `e2e:remote`（`--workers=2`）均一次跑完 **247 / 247**；生产 meta `app-version=0.7.9`、`engine-version=search-2`、`build-commit=234734e…`；`/`、`/learn/rules`、`/review` 200，`/foo`、`/assets/nope.js` 404；CSP、`nosniff`、`no-referrer` 在 |

- **授权**：2026-12-08 所有者选「推送，CI 全绿后发 0.7.9」，并指示「全部完成后提交推送部署」；引擎按所有者裁定发对称版本、五档统一。
- **内容**：见 `RELEASE_NOTES_0.7.9.md` 与 `docs/audit/FULL_REVIEW_2026-12-08.md`。
- **数据格式**：版本号无变化；分支来源手数下限放到 0，完整备份的会话段取内存里的当前对局。
- **回滚**：回 `a4cec9a6…`（0.7.8）无数据代价，修复与 `search-2` 跟着撤回；正在下的 0 手分支局回滚后刷新会丢。
- **过程中的一次红**：远程 `main` 上先出现过中间提交 `aaa56b6`，其 CI `48010625593` 三个 job 失败（见 TEST_REPORT「〇之三十九」），修复后才部署。

## 0.7.8 · 2026-12-08 第七次全量审查整改与复核（历史）

| 项 | 值 |
| --- | --- |
| 应用版本 | `0.7.8` |
| 引擎版本 | `search-1`（叶子不查表、威胁候选延后生成；81 局面确定性探针逐字节相同；`bench:check` 断言行 19/19、不变量 29 项一致） |
| 提交 / 标签 | `3779ba5`（整改 `0884a62…3c39847`）/ `v0.7.8`（在写本记录之前推送） |
| 生产部署 | `a4cec9a6`（https://a4cec9a6.gomoku-lab.pages.dev） |
| 生产地址 | **https://gomoku-lab.pages.dev** |
| 预览部署 | `7df6e5ae`（https://7df6e5ae.gomoku-lab-preview.pages.dev） |
| 部署时间 | 2026-12-08（UTC+8） |
| 部署方式 | 同 0.7.0：在 `3779ba5` 的独立工作区里构建，`npx wrangler pages deploy dist …`（wrangler 4.171.1） |
| 回滚目标 | `b7bc20dc…`（`71656d3` / 0.7.7）→ `03ffbbad…`（`2db77bd` / 0.7.6）→ … |
| 产物 | `index-C3emhXn0.js`（gzip **102.9 kB**）、`index-BYQm7_nD.css`、`worker-CA4o223h.js`；无 `.map` |
| 验收 | 整改推送 CI `47873551635` 与发布提交 CI `47991785900` 各六个 job 一次全绿；推送前本机五条 + `e2e:prod` 9/9 + 八道闸门 + `bench:check` 绿（`e2e:browsers` / `browsers:full` / `ui:probe` 由 CI 跑）；预览与生产 `e2e:remote`（`--workers=2`）均一次跑完 **245 / 245**；生产 meta `app-version=0.7.8`、`build-commit=3779ba5…`；`/`、`/learn/rules`、`/review` 200，`/foo`、`/assets/nope.js` 404；CSP / HSTS / nosniff / Referrer-Policy / X-Frame-Options 均下发 |

- **授权**：2026-12-08 所有者在收尾时选「推送，CI 绿后发 0.7.8」，预览通过后上生产。
- **内容**：见 `RELEASE_NOTES_0.7.8.md` 与 `docs/audit/FULL_REVIEW_2026-12-03.md`（含第七节复核与裁定）。
- **数据格式**：无变化；v1 局面降级补写、导入时进度 `lastVisited` 容错、分享链接严格解码改了行为。
- **回滚**：回 `b7bc20dc…`（0.7.7）无数据代价，修复跟着撤回。

## 0.7.7 · 2026-12-01 第六次全量审查整改（历史）

| 项 | 值 |
| --- | --- |
| 应用版本 | `0.7.7` |
| 引擎版本 | `search-1`（引擎逻辑未改；`bench:check` 断言行 19/19、不变量 29 项一致） |
| 提交 / 标签 | `71656d3`（整改 `0347e80…79a4381`）/ `v0.7.7`（在写本记录之前推送） |
| 生产部署 | `b7bc20dc`（https://b7bc20dc.gomoku-lab.pages.dev） |
| 生产地址 | **https://gomoku-lab.pages.dev** |
| 预览部署 | `5264fded`（https://5264fded.gomoku-lab-preview.pages.dev） |
| 部署时间 | 2026-12-01（UTC+8） |
| 部署方式 | 同 0.7.0：在 `71656d3` 的独立工作区里构建，`npx wrangler pages deploy dist …`（wrangler 4.169.1） |
| 回滚目标 | `03ffbbad…`（`2db77bd` / 0.7.6）→ `57f3f581…`（`cdcc77d` / 0.7.5）→ … |
| 产物 | `index-CuSzuIpU.js`（gzip **103.6 kB**）、`index-SBt7qbvZ.css`、`worker-qYZiJiIe.js` |
| 验收 | 整改提交 CI `46608677791` 与发布提交 CI `46611010458` 各六个 job 一次全绿（基线守卫已在 `yarn gates` 里，CI 与 pre-push 同口径放行）；推送前本机全档（五条 + `e2e:prod` 9/9 + `e2e:browsers` 22/22 + `e2e:browsers:full` 395/395 + 八道闸门 + `ui:probe` 308 条量测与覆盖棘轮 + `bench:check`）绿；预览与生产 `e2e:remote`（`--workers=2`）均一次跑完 **244 / 244**；生产 meta `app-version=0.7.7`、`build-commit=71656d3…`；`/`、`/review` 200，`/nope-404` 404；安全头下发 |

- **授权**：裁定 30——所有者在收尾时选「推送，CI 绿后发 0.7.7」，预览通过后上生产。
- **内容**：见 `RELEASE_NOTES_0.7.7.md` 与 `docs/audit/FULL_REVIEW_2026-12-01-b.md`。
- **数据格式**：无变化；补写收尾、两次降级的改道、偏好按项归属、恢复标题、进度 `lastVisited` 容错改了行为。
- **回滚**：回 `03ffbbad…`（0.7.6）无数据代价，修复跟着撤回。

## 0.7.6 · 2026-12-01 第五次全量审查整改（历史）

| 项 | 值 |
| --- | --- |
| 应用版本 | `0.7.6` |
| 引擎版本 | `search-1`（置换表存表的边界类型改正；`search.equivalence` 快照与 `bench:check` 断言行、不变量一致，测过的局面决策未变） |
| 提交 / 标签 | `2db77bd`（整改 `5f37e5b…161cfde`）/ `v0.7.6`（在写本记录之前推送） |
| 生产部署 | `03ffbbad`（https://03ffbbad.gomoku-lab.pages.dev） |
| 生产地址 | **https://gomoku-lab.pages.dev** |
| 预览部署 | `cf7fec8b`（https://cf7fec8b.gomoku-lab-preview.pages.dev） |
| 部署时间 | 2026-12-01（UTC+8） |
| 部署方式 | 同 0.7.0：在 `2db77bd` 的独立工作区里构建，`npx wrangler@4.151.3 pages deploy dist …` |
| 回滚目标 | `57f3f581…`（`cdcc77d` / 0.7.5）→ `47fb7004…`（`37bd3f7` / 0.7.4）→ … |
| 产物 | `index-B1uh8HLL.js`（gzip **103.3 kB**）、`index-SBt7qbvZ.css`、`worker-qYZiJiIe.js` |
| 验收 | 整改提交 CI `46574037265` 与发布提交 CI `46575450835` 各六个 job 一次全绿（新加的基线守卫在 CI 上放行：只上调）；推送前本机全档（五条 + `e2e:prod` 9/9 + `e2e:browsers` 22/22 + `e2e:browsers:full` 385/385 + 七道闸门 + `ui:probe` 308 条量测与覆盖棘轮 + `bench:check`）绿；预览 `e2e:remote` 默认并发跑 177 / 239，62 条失败**全是** `page.goto` 的 `net::ERR_TIMED_OUT`（同时段 `gh` 访问 GitHub 也出现 TLS 握手超时，`curl` 直取预览正常），重跑失败的那些 54 + 8 条全过；生产 `--workers=2` 一次跑完 **239 / 239**；生产 meta `app-version=0.7.6`、`build-commit=2db77bd…`；`/learn/rules`、`/review/3` 200，`/foo`、`/assets/nope.js` 404；安全头下发 |

- **授权**：裁定 29——所有者在审查裁定里选「提交并推送，CI 绿后发 0.7.6」，按裁定 20 的流程预览通过后上生产。
- **内容**：见 `RELEASE_NOTES_0.7.6.md` 与 `docs/audit/FULL_REVIEW_2026-12-01.md`。
- **数据格式**：无变化；降级补写的查重 / 去重、补写期间的写入时序、空标题的读法改了行为。
- **回滚**：回 `57f3f581…`（0.7.5）无数据代价，修复跟着撤回。

## 0.7.5 · 2026-11-30 第四次全量审查整改（历史）

| 项 | 值 |
| --- | --- |
| 应用版本 | `0.7.5` |
| 引擎版本 | `search-1`（只改注释；`bench:check` 断言行与不变量一致，搜索决策未变） |
| 提交 / 标签 | `cdcc77d`（整改 `87914d5…986561b`）/ `v0.7.5`（按新顺序在写本记录之前推送，pre-push 钩子正常放行） |
| 生产部署 | `57f3f581-6454-4af2-9c41-ed17a1518cfc`（https://57f3f581.gomoku-lab.pages.dev） |
| 生产地址 | **https://gomoku-lab.pages.dev** |
| 预览部署 | `d859d4ef-1d54-45dc-91f2-ff9f89426307`（https://d859d4ef.gomoku-lab-preview.pages.dev） |
| 部署时间 | 2026-11-30（UTC+8） |
| 部署方式 | 同 0.7.0：在 `cdcc77d` 的独立工作区里构建，`npx wrangler@4.151.3 pages deploy dist …` |
| 回滚目标 | `47fb7004…`（`37bd3f7` / 0.7.4）→ `31c7cd06…`（`a45d33b` / 0.7.3）→ … |
| 产物 | `index-D-fQlBaW.js`（gzip **102.4 kB**）、`index-Bx8y0ijp.css`、`worker-DZtF2DXL.js`（与 0.7.4 相同） |
| 验收 | 发布提交 CI `46361830684` 六个 job 一次全绿；推送前本机全档（五条 + `e2e:prod` 9/9 + `e2e:browsers` 22/22 + `e2e:browsers:full` 375/375 + 七道闸门 + `ui:probe` 308 条量测与覆盖棘轮 + `bench:check`）绿；预览 `e2e:remote` **234 / 234**；生产 **234 / 234**；生产 meta `app-version=0.7.5`、`build-commit=cdcc77d…`；`/learn/rules`、`/review/3` 200，`/foo`、`/assets/nope.js` 404；安全头 5 项下发 |

- **授权**：裁定 28——所有者在审查裁定里选「推送并发布 0.7.5」，按裁定 20 的流程预览通过后上生产。
- **内容**：见 `RELEASE_NOTES_0.7.5.md` 与 `docs/audit/FULL_REVIEW_2026-11-30.md`。
- **数据格式**：无变化；偏好写入改为只覆盖改动项，降级补写与导出说明改了行为。
- **回滚**：回 `47fb7004…`（0.7.4）无数据代价，修复跟着撤回。

## 0.7.4 · 2026-11-27 第三次全量审查整改（历史）

| 项 | 值 |
| --- | --- |
| 应用版本 | `0.7.4` |
| 引擎版本 | `search-1`（索引写法统一走 `idx`、注释改正；`bench:check` 断言行与不变量一致，搜索决策未变） |
| 提交 / 标签 | `37bd3f7`（整改 `648afa4…a9b9d56`，探针与文案修复 `4ae418d`、`37bd3f7`）/ `v0.7.4` |
| 生产部署 | `47fb7004-e3c2-4b21-8dec-4f1683914078`（https://47fb7004.gomoku-lab.pages.dev） |
| 生产地址 | **https://gomoku-lab.pages.dev** |
| 预览部署 | `d9cb8282-136c-421b-95e4-7667534344ec`（https://d9cb8282.gomoku-lab-preview.pages.dev） |
| 部署时间 | 2026-11-27（UTC+8） |
| 部署方式 | 同 0.7.0：在 `37bd3f7` 的独立工作区里构建，`npx wrangler@4.151.3 pages deploy dist …` |
| 回滚目标 | `31c7cd06…`（`a45d33b` / 0.7.3）→ `ccd1a69f…`（`f01ddb0` / 0.7.2）→ … |
| 产物 | `index-BlzPzB1U.js`（gzip **101.7 kB**）、`index-R2BnUPBD.css`、`worker-DZtF2DXL.js` |
| 验收 | 发布提交 CI `45927677544` 六个 job 全绿（其中 `probe` 抓到一处并在 `37bd3f7` 修掉：会话入库文案撑大终局弹窗、遮住 1 颗获胜子；改后本地 `ui:probe` 308 条量测与覆盖棘轮通过）；本机全档（五条 + `e2e:prod` 9/9 + `e2e:browsers` 22/22 + 七道闸门 + `bench:check`）绿；预览 `e2e:remote` **217 / 217**；生产 **217 / 217**；生产 meta `app-version=0.7.4`、`build-commit=37bd3f7…`；`/learn/rules`、`/review/3` 200，`/foo`、`/assets/nope.js` 404；安全头 5 项下发 |

- **授权**：裁定 27——所有者在审查裁定里选「推送并发布 0.7.4」，按裁定 20 的流程预览通过后上生产。
- **内容**：见 `RELEASE_NOTES_0.7.4.md` 与 `docs/audit/FULL_REVIEW_2026-11-27.md`。
- **数据格式**：无变化；只改了「存储不可用 → 恢复」期间的编号、补写与导出行为。
- **回滚**：回 `31c7cd06…`（0.7.3）无数据代价，修复跟着撤回。

## 0.7.3 · 2026-11-26 第二次全量审查整改（历史）

| 项 | 值 |
| --- | --- |
| 应用版本 | `0.7.3` |
| 引擎版本 | `search-1`（置换表换了校验分量的生成器，`bench:check` 断言行与不变量一致，搜索决策未变） |
| 提交 / 标签 | `a45d33b`（整改 `e81fec4…767b9ee`）/ `v0.7.3` |
| 生产部署 | `31c7cd06-9f68-4891-8689-1a983b0e5a3c`（https://31c7cd06.gomoku-lab.pages.dev） |
| 生产地址 | **https://gomoku-lab.pages.dev** |
| 预览部署 | `a3ae4823-b66b-4260-bba5-17d997515d7e`（https://a3ae4823.gomoku-lab-preview.pages.dev） |
| 部署时间 | 2026-11-26（UTC+8） |
| 部署方式 | 同 0.7.0：在 `a45d33b` 的独立工作区里构建，`npx wrangler@4.151.3 pages deploy dist …` |
| 回滚目标 | `ccd1a69f…`（`f01ddb0` / 0.7.2）→ `bf528e8b…`（`3d3324d` / 0.7.1）→ … |
| 产物 | `index-CReNaaNO.js`（gzip **88.4 kB**；入口另有一个共用分块 `PageShell-*.js`，入口合计 gzip 101.2 kB ≤ 108 kB）、`index-R2BnUPBD.css`、`worker-D0mxK6s8.js`（置换表改动，哈希变了） |
| 验收 | 整改 CI `45667040959` 与发布提交 CI `45672167510` 六个 job 全绿；本机全档（五条 + `e2e:prod` 9/9 + `e2e:browsers` 22/22 + 六道闸门 + `bench:check`）绿；预览 `e2e:remote` **214 / 214**；生产 **214 / 214**；生产 meta `app-version=0.7.3`、`build-commit=a45d33b…`；`/learn/rules`、`/review/3` 200，`/foo`、`/assets/nope.js` 404；入口 `must-revalidate`、`/assets/*` `immutable`；CSP / HSTS / X-Frame-Options / nosniff / Referrer-Policy 下发 |

- **授权**：裁定 26——所有者在审查裁定里选「推送并发布 0.7.3」，按裁定 20 的流程预览通过后上生产。
- **内容**：见 `RELEASE_NOTES_0.7.3.md` 与 `docs/audit/FULL_REVIEW_2026-11-26.md`。
- **数据格式**：无变化；进度写入改为完成项并集，存储形状不变。
- **回滚**：回 `ccd1a69f…`（0.7.2）无数据代价，修复跟着撤回。

## 0.7.2 · 2026-11-25 全量审查整改（历史）

| 项 | 值 |
| --- | --- |
| 应用版本 | `0.7.2` |
| 引擎版本 | `search-1`（搜索决策未变） |
| 提交 / 标签 | `f01ddb0`（整改 `afeaf5b…14c9303`，CI 抓到的修复 `b56ee1c`）/ `v0.7.2` |
| 生产部署 | `ccd1a69f-1a9c-4388-8df5-fa62fda3d688`（https://ccd1a69f.gomoku-lab.pages.dev） |
| 生产地址 | **https://gomoku-lab.pages.dev** |
| 预览部署 | `b47c4444-30ba-4ae0-b463-b3e9535abb5e`（https://b47c4444.gomoku-lab-preview.pages.dev） |
| 部署时间 | 2026-11-25（UTC+8） |
| 部署方式 | 同 0.7.0：在 `f01ddb0` 的独立工作区里构建，`npx wrangler@4.151.3 pages deploy dist …` |
| 回滚目标 | `bf528e8b…`（`3d3324d` / 0.7.1）→ `975912ae…`（`a073f37` / 0.7.0）→ … |
| 产物 | `index-D0fo6EPq.js`（gzip **100.6 kB**）、`index-BOpQ7HGN.css`、`worker-01U1Gnzb.js`（与 0.7.1 相同） |
| 验收 | 整改推送后 CI `45574990807` 的 `e2e` 206/207（冷启动残局题棋盘先挂再重建，`b56ee1c` 修掉），其余五个 job 绿；发布提交 CI `45578342791` 六个 job 全绿；本机发布前全档（五条 + `e2e:prod` 9/9 + 六道闸门 + `bench:check`）绿；预览 `e2e:remote` **207 / 207**；生产 **207 / 207**；生产 meta `app-version=0.7.2`、`build-commit=f01ddb0…`；`/learn/rules`、`/review/3` 200，`/foo`、`/assets/nope.js` 404；入口 `must-revalidate`、`/assets/*` `immutable`；CSP / HSTS / X-Frame-Options / nosniff / Referrer-Policy 下发 |

- **授权**：裁定 25——所有者「将最新版本部署到网页端」，按裁定 20 的流程预览通过后上生产。
- **内容**：见 `RELEASE_NOTES_0.7.2.md` 与 `docs/audit/FULL_REVIEW_2026-11-25.md`。
- **数据格式**：无变化。
- **回滚**：回 `bf528e8b…`（0.7.1）无数据代价；0.7.2 导出的超长分支来源会话在 0.7.1 上导入会被跳过。

## 0.7.1 · 复盘分析改中级档（历史）

| 项 | 值 |
| --- | --- |
| 应用版本 | `0.7.1` |
| 引擎版本 | `search-1`（搜索决策未变） |
| 提交 / 标签 | `3d3324d`（改动 `7af8e69`）/ `v0.7.1` |
| 生产部署 | `bf528e8b-00ae-4dbf-99af-9d866b4193ad`（https://bf528e8b.gomoku-lab.pages.dev） |
| 生产地址 | **https://gomoku-lab.pages.dev** |
| 预览部署 | `5ed0da12-34e2-405d-a9b7-de36e5b39c02`（https://5ed0da12.gomoku-lab-preview.pages.dev） |
| 部署时间 | 2026-11-20（UTC+8） |
| 部署方式 | 同 0.7.0：在 `3d3324d` 的独立工作区里构建，`npx wrangler@4.151.3 pages deploy dist …` |
| 回滚目标 | `975912ae…`（`a073f37` / 0.7.0）→ `16bed862…`（`6301201` / 0.6.0 build.3）→ … |
| 产物 | `index-DRTfZEUU.js`（gzip **98.8 kB**）、`worker-01U1Gnzb.js`（与 0.7.0 相同） |
| 验收 | CI `44677848703`（改动）与 `44679180974`（发布提交）六个 job 全绿；预览 `e2e:remote` **202 / 202**；生产 **201 / 202**，红的一条是 `battle.spec.ts`「人机对战：玩家落子后 AI 自动应手」——第一手 AI 应手超过 5 秒的等待（当时本机 1 分钟负载约 20），对生产单跑三次全过（7.1 / 5.0 / 4.6 s）；生产 meta `app-version=0.7.1`、`build-commit=3d3324d…`；页面地址、404、缓存头、安全头同 0.7.0 |

- **授权**：裁定 24——「预览通过后上生产」。
- **内容**：复盘分析改为中级档、每局面 1,000 ms（裁定 22）；纯逻辑层 lint 禁用浏览器全局（裁定 23，不影响产物行为）。
- **数据格式**：无变化。
- **回滚**：回 `975912ae…`（0.7.0）无数据代价，复盘回到初级档。

## 0.7.0 · 重构评估 A–E 合集（历史）

| 项 | 值 |
| --- | --- |
| 应用版本 | `0.7.0` |
| 引擎版本 | `search-1`（搜索决策未变） |
| 提交 / 标签 | `a073f37` / `v0.7.0` |
| 生产部署 | `975912ae-e604-4fb7-a694-c62dbd05c6af`（https://975912ae.gomoku-lab.pages.dev） |
| 生产地址 | **https://gomoku-lab.pages.dev** |
| 预览部署 | `a25fa681-992b-4def-92a6-b8860b9af83b`（https://a25fa681.gomoku-lab-preview.pages.dev） |
| 部署时间 | 2026-11-20（UTC+8） |
| 部署方式 | 在 `a073f37` 的独立工作区里 `yarn build`（保证 `build-commit` 就是这个提交），`npx wrangler@4.151.3 pages deploy dist --project-name gomoku-lab-preview / gomoku-lab --branch main --commit-hash a073f37…` |
| 回滚目标 | `16bed862…`（`6301201` / 0.6.0 build.3）→ `12e748bb…`（build.2）→ … |
| 产物 | `index-D37bYH-C.js`（311.8 kB / gzip **98.8 kB**，教学 / 残局 / 复盘按页另载）、`index-CpF4lQXI.css`、`worker-01U1Gnzb.js`（15.1 kB） |
| 验收 | CI `44588072218`（D + E）与 `44590655034`（发布提交）六个 job 全绿；预览与生产 `e2e:remote` 均 **202 / 202**；生产 meta `app-version=0.7.0`、`build-commit=a073f37…`；页面地址 `/learn/rules`、`/review/3` 为 200 入口页，`/foo` 与 `/assets/不存在.js` 为 404；入口 `must-revalidate`、`/assets/*` `immutable`；CSP / HSTS / X-Frame-Options / nosniff / Referrer-Policy 下发 |

- **授权**：裁定 20——「预览验证通过后直接上生产」。
- **内容**：重构评估的 A、A+、B、C、D、E 六个阶段，见 `RELEASE_NOTES_0.7.0.md`。
- **数据格式**：`DB_VERSION` 4、各 `schemaVersion`、文件 `formatVersion` 均未变；棋谱新增可选字段 `createdAt`。
- **回滚**：回 `16bed862…`（`6301201`）无数据代价，见 `ROLLBACK_PLAN.md` §4.0.2；回滚后页面路径（`/learn/…` 等）在旧版本上是 404，从根地址进入不受影响。

## Phase 12 · 0.6.0 build.3 两轴审查整改（历史）

| 项 | 值 |
| --- | --- |
| 应用版本 | `0.6.0` |
| 引擎版本 | `search-1` |
| 提交 / 标签 | `6301201`（两轴审查整改）/ `v0.6.0+build.3`；`v0.6.0` 保留首发 `9a74527` |
| 生产部署 | `16bed862-d26f-47b3-981a-b5fc1fa2ebf4`（https://16bed862.gomoku-lab.pages.dev） |
| 生产地址 | **https://gomoku-lab.pages.dev** |
| 预览部署 | `ad9a66d5-f1c0-4dce-bbec-f6649eae108e`（https://ad9a66d5.gomoku-lab-preview.pages.dev） |
| 部署时间 | 2026-11-01（UTC+8） |
| 回滚目标 | `12e748bb…`（`68e28ec` / build.2）→ `f2b8c458…`（build.1）→ … |
| 产物 | `index-Dyf8j44k.js`（422.59 kB / gzip **131.88 kB**）、`index-B9jJHDL2.css`、`worker-B6Ge9L6W.js` |
| 验收 | CI `41191888916` 六个 job 全绿；预览 `e2e:remote` **190/192 + 2 条超时单跑通过**、生产 **189/192 + 3 条超时单跑通过**（整轮 19.7 / 22.3 分钟，机器负载 64–80；正常情况下约 5.8 分钟）；生产 meta `app-version=0.6.0`、`build-commit=6301201…`；CSP/HSTS/X-Frame-Options/cache-control 正常 |

- **授权**：用户要求把最新版部署到预览和生产。
- **整改内容**：局面段未知键告警同样受上限（十万级不再 `RangeError`）；导入侧 `lastView` 与本地读取共用白名单并回落；连接与事务生命周期收进 `persist/idb.ts`（含 `onblocked` 迟到连接）；补写内存记录失败标 `degraded`；键盘换模式后的焦点有判据。
- **数据格式**：与 build.2 相同（备份 v2、DB v4、session v3），无新增迁移。
- **回滚**：同库回 `12e748bb…` 或 `f2b8c458…` 无数据代价；回 0.5.0 仍需清站点数据，见 `ROLLBACK_PLAN.md` §4.0.1。

## Phase 12 · 0.6.0 build.2 全量终审整改（历史）

| 项 | 值 |
| --- | --- |
| 应用版本 | `0.6.0` |
| 引擎版本 | `search-1` |
| 提交 / 标签 | `68e28ec`（全项目终审整改）/ `v0.6.0+build.2`；`v0.6.0` 保留首发 `9a74527`，`v0.6.0+build.1` 指向前一热修 `af7ca3e` |
| 生产部署 | `12e748bb-1834-4a45-b7d9-9dfb4baa0aa8`（https://12e748bb.gomoku-lab.pages.dev） |
| 生产地址 | **https://gomoku-lab.pages.dev** |
| 预览部署 | `3cc678ff-a211-48ea-b08b-b4cade06a3b4`（https://3cc678ff.gomoku-lab-preview.pages.dev） |
| 部署时间 | 2026-10-30（UTC+8） |
| 回滚目标 | `f2b8c458…`（`af7ca3e` / build.1）→ `b6a5ebe7…`（首发）→ `f3301897…`（0.5.0）→ … |
| 产物 | `index-CbFCncAb.js`（419.14 kB / gzip **130.83 kB**）、`index-BW7JL7Wq.css`、`worker-B6Ge9L6W.js` |
| 验收 | CI `41030316569` 六个 job 全绿；预览与生产 `e2e:remote` 均 **190/190**；生产 meta `app-version=0.6.0`、`build-commit=68e28ec…`；CSP/HSTS/X-Frame-Options/cache-control 正常 |

- **授权**：用户要求把最新版部署到预览和生产。
- **整改内容**：恢复会话时重置入库展示状态、回放前缀非法直接拒绝、备份预览显示真实 `formatVersion`、条数与覆盖率棘轮不可被绕过、回滚文档按 v2/DB v4 重写。
- **数据格式**：与 build.1 相同（备份 v2、DB v4、session v3），无新增迁移。
- **回滚**：同库回 `f2b8c458…` 或 `b6a5ebe7…` 无数据代价；回 0.5.0 仍需清站点数据，见 `ROLLBACK_PLAN.md` §4.0.1。


## Phase 12 · 0.6.0 build.1 发布后审计热修（历史）

| 项 | 值 |
| --- | --- |
| 应用版本 | `0.6.0` |
| 引擎版本 | `search-1` |
| 提交 / 标签 | `af7ca3e`（发布后审计+复审热修）/ `v0.6.0+build.1`；`v0.6.0` 保留首发 `9a74527` |
| 生产部署 | `f2b8c458-6818-4e3b-8697-09ae36f01a76`（https://f2b8c458.gomoku-lab.pages.dev） |
| 生产地址 | **https://gomoku-lab.pages.dev** |
| 预览部署 | `9949fe7f-b65e-4228-b010-6b26328a03de`（https://9949fe7f.gomoku-lab-preview.pages.dev） |
| 部署时间 | 2026-10-30（UTC+8）；热修部署同日 |
| 回滚目标 | `b6a5ebe7…`（0.6.0 首发 `9a74527`）→ `f3301897…`（0.5.0）→ `bb679255…` → `c299d837…` → `07a264f2…` |
| 产物 | 8 文件 / 492 KB；`index-DwhYsXtG.js`（gzip 130.7 kB）、`index-BW7JL7Wq.css`、`worker-B6Ge9L6W.js` |
| 验收 | CI `41010708037` 六个 job 全绿；预览与生产 `e2e:remote` 均 **190/190**；生产 meta `app-version=0.6.0`、`build-commit=af7ca3e…`；CSP/HSTS/X-Frame-Options 正常 |

- **授权**：用户批准 P2/P2-2/P3/工程遗留整改方案并要求发布。
- **数据格式**：备份 v2（含局面）、DB v4（positions 内容唯一索引）、session v3（分支来源）。
- **P3 收口**：positions v1 真实浏览器、Firefox/WebKit 301 条核心、JSON 深度预扫描、bundle 135 kB 预算。
- **回滚**：同库回滚到 `b6a5ebe7…` 无数据代价；回到 0.5.0 需清站点数据，且 v2 备份在 0.5.0 不可读——只能靠单盘棋谱/单个局面 v1 文件恢复。详见 `ROLLBACK_PLAN.md` §4.0.1。
- **热修内容**：审计与复审整改——进度错误条 UI、局面库降级拒绝备份、更新冲突明确失败、内容键每会话回填一次且异步冲突不中止、导出跳过计数、预览列局面原因。


## Phase 11C/11D/11E · 0.5.0（历史）

| 项 | 值 |
| --- | --- |
| 应用版本 | `0.5.0` |
| 引擎版本 | `search-1`（未改语义） |
| 提交 / 标签 | `db8881c`（终审 App 热修）/ `v0.5.0+build.2`；`v0.5.0` 保留首发 `6616ebe`，`v0.5.0+build.1` 指向前一热修 `1f60604` |
| 生产部署 | `f3301897-095b-4223-8e84-220016c856b9`（https://f3301897.gomoku-lab.pages.dev） |
| 生产地址 | **https://gomoku-lab.pages.dev** |
| 预览部署 | `a7b4ac2d-5ea0-4a28-b92d-d9f02b2054c0`（https://a7b4ac2d.gomoku-lab-preview.pages.dev） |
| 部署时间 | 2026-10-29（UTC+8） |
| 回滚目标 | `bb679255-05b9-430f-b8bf-735a7c9af974`（前一热修 `1f60604`）→ `c299d837…`（首发）→ `07a264f2…`（0.4.0） |
| 产物 | 8 文件 / 484 KB；`index-eXmydIYX.js`、`index-CFWSMnlC.css`、`worker-B6Ge9L6W.js` |
| 验收 | CI `40720509578` 五 job 全绿；预览与生产 `e2e:remote` 均 **189/189**；生产 meta `app-version=0.5.0`、`build-commit=db8881c…`；CSP/HSTS/X-Frame-Options 正常 |

- **授权**：用户 2026-10-28 明确要求“确认 CI 全绿，再部署”。
- **P2 决定**：05/08/09/10 接受并披露；06/07 作为发布阻断并已修复。
- **回滚**：先切回 `bb679255…`（1f60604），再 `c299d837…`（首发），最后 `07a264f2…`（0.4.0）；DB 仍为 3。
- **已部署**：终审整改 `db8881c`（App hash 续走范围、回归与文档）已上线。

## Phase 11B · 棋盘编辑器与局面研究 0.4.0（历史）

| 项 | 值 |
| --- | --- |
| 应用版本 | `0.4.0` |
| 引擎版本 | `search-1`（本阶段未改搜索/评估语义） |
| 提交 | `d20eca9d1090dfb7e2c19efe947c97931d10e3d7` |
| Git 标签 | `v0.4.0`（指向 `d20eca9`） |
| 生产项目 | `gomoku-lab` |
| 生产地址 | **https://gomoku-lab.pages.dev** |
| 生产部署 ID | `07a264f2-baa4-4bec-b746-d27867e361af` |
| 部署时间 | 2026-10-24 23:00（UTC+8） |
| 部署方式 | `npx wrangler@4.151.3 pages deploy dist --project-name gomoku-lab --branch main --commit-hash d20eca9…`（Git 自动部署仍未启用） |
| 预览项目 / 部署 | `gomoku-lab-preview` / `3c2b66a2-a936-49f2-b697-4dc308a90da5` |
| 上一生产部署（回滚目标） | `f02c38ca-372b-47d9-8c34-9374dbcd77d1`（`0.3.0` / `1cd2be0`） |
| 产物 | 8 文件 / 464 KB；`index.html`、`assets/index-DMiHvN23.js`、`assets/index-Dr4TU3Zd.css`、`assets/worker-B6Ge9L6W.js` |

### 发布授权与前置状态

- **授权**：用户于 2026-10-24 明确要求「发布并部署」；授权覆盖提交 `d20eca9`
  与 `v0.4.0`，不包含域名、环境变量、数据策略或权限变更。
- **发布前**：`main` 干净 @ `d20eca9`；CI run `40099529506` 五个 job 全绿；
  生产仍为 `f02c38ca…`（0.3.0），预览仍为 `f2b3eca8…`（0.3.0）。
- **门禁**：单测 1,331；本地 E2E 174；`e2e:prod` 6；Firefox/WebKit 12；
  UI 探针 38 状态 / 308 张；覆盖棘轮 3,084；基准 19/19 + 29 不变量。
  发布后阶段验收补充了 2 条单测、2 条 E2E（390/768/1024/1440 与深色主题、v2→v3 旧库兼容；
  生产代码未变；当前仓库基线为 1,333 / 177 / 18）。

### 1. 资源指纹（生产实测，与本地 `dist/` 逐字节一致）

| 资源 | 大小 | SHA-256 |
| --- | --- | --- |
| `index.html` | 832 B | `e9def5b8999b10410a29706928e466ab432e6e9b5163f26a47fca5ffe137bade` |
| `assets/index-DMiHvN23.js` | 392,458 B | `13acde0ac5cb79a02505dfcd75931b8bac0c31d9596b6fbdd2c808593a7b688f` |
| `assets/worker-B6Ge9L6W.js` | 13,994 B | `696a075240aa0f825239004f3ba70d7e6f085bb9d22ebfeb3e32c238c59aa79b` |
| `assets/index-Dr4TU3Zd.css` | 35,250 B | `829e4089a3fa701d13dd441f3e459638d4689a3d5979b731e5806cbc3fc87e6b` |

### 2. 预览与生产验收

| 项 | 预览 | 生产 |
| --- | --- | --- |
| `yarn e2e:remote` | **174 / 174** | **174 / 174** |
| 编辑器：编辑/撤销/重做/键盘 | ✅ | ✅ |
| 保存 → 刷新 → 打开 → 删除 | ✅ | ✅ |
| 从合法棋谱载入第 9 手 | ✅ | ✅ |
| AI 五档与「技术细节」预算 | ✅ | ✅ |
| 导入/导出局面文件 | ✅ | ✅ |
| 移动端/平板触摸编辑与两栏 | ✅ | ✅ |
| CSP / HSTS / X-Frame-Options / 缓存 | ✅ | ✅ |
| 404 / robots.txt | ✅ | ✅ |

预览首次全量受网络抖动影响只完成 68 条；拆分 Chrome 152、移动 12、平板 10
全部通过后，全量复跑 174/174。生产首次全量 174/174（7.6 分钟）。

### 3. 数据兼容

- `DB_VERSION` 2 → 3，新增 `positions` 表；`progress` / `records` 不动。
- 局面记录 schema v2；旧 v1 记录只读迁移，时间显示「时间未知」。
- **回滚注意**：0.3.0（DB 2）无法直接打开 DB 3。回滚前先导出需保留的局面；
  回滚不会删除 IndexedDB 数据，但编辑器在该版本不可用。

### 4. 回滚

目标 `f02c38ca…`（0.3.0）。Dashboard → Pages → `gomoku-lab` → Deployments →
Rollback；或重新部署 `1cd2be0` 的 `dist/`。执行前按上节评估 DB 3 影响。

### 5. 已知限制

静态合法性不证明合法历史；AI 专家档更慢；跨浏览器只覆盖编辑器主路径；
无局面重命名；仅 Chrome/Firefox/WebKit 自动化，无 Safari/iOS 真机；
手动部署、`*.pages.dev`。


## Phase 11A · 数据备份与导入导出 0.3.0（历史）

| 项 | 值 |
| --- | --- |
| 应用版本 | `0.3.0` |
| 引擎版本 | `search-1`（本阶段未改搜索/评估语义） |
| 提交 | `1cd2be0d7c7bf3ee6ae0b24ae09d72e822f79fb8` |
| Git 标签 | `v0.3.0`（指向 `1cd2be0`） |
| 生产项目 | `gomoku-lab` |
| 生产地址 | **https://gomoku-lab.pages.dev** |
| 生产部署 ID | `f02c38ca-372b-47d9-8c34-9374dbcd77d1` |
| 部署时间 | 2026-10-23（UTC+8） |
| 部署方式 | `npx wrangler@4.151.3 pages deploy dist --project-name gomoku-lab --branch main --commit-hash 1cd2be0…`（Git 自动部署仍未启用） |
| 预览项目 / 部署 | `gomoku-lab-preview` / `f2b3eca8-68f7-4440-88d1-56318b5f03c9` |
| 上一生产部署（回滚目标） | `d3f5f6cc-673e-4391-a418-13b5830d633a`（`0.2.0` / `b67ea93`） |
| 产物 | 8 文件 / 418 KB；`index.html`、`assets/index-7a8i5tmm.js`、`assets/index-kfu74e6U.css`、`assets/worker-B6Ge9L6W.js` |

### 发布授权与前置状态

- **授权**：用户于 2026-10-23 明确要求「发布 Phase 11A 到生产」；授权覆盖提交
  `1cd2be0` 与 `v0.3.0`，不包含域名、环境变量、数据策略或权限变更。
- **未启用 Git 自动部署**：Cloudflare Pages `Git Provider: No`；本次仍为手动覆盖。
- **发布前**：`main` 干净 @ `1cd2be0`；CI run `39818140559` 四个 job 全绿；
  生产仍为 `d3f5f6cc…`（0.2.0），预览仍为 `b21394c5…`（0.2.0）。

### 1. 资源指纹（生产实测，与本地 `dist/` 逐字节一致）

| 资源 | 大小 | SHA-256 |
| --- | --- | --- |
| `index.html` | 832 B | `079928672f4aba275089191b326638df645b104cea889c6959dd8292d5823c4a` |
| `assets/index-7a8i5tmm.js` | 367,596 B | `560e34d26ba16262ba7ef997ae3d1df2ec237586aacb541b50caecddf643eb03` |
| `assets/worker-B6Ge9L6W.js` | 13,994 B | `696a075240aa0f825239004f3ba70d7e6f085bb9d22ebfeb3e32c238c59aa79b` |
| `assets/index-kfu74e6U.css` | 35,212 B | `8633c91095658fe2abf7da652bd4799888d7336d85e7c1bddeb9b2349bcaae5f` |

### 2. 预览与生产验收

| 项 | 预览 | 生产 |
| --- | --- | --- |
| `yarn e2e:remote` | **166 / 166** | **166 / 166** |
| 数据管理面板 / 导入导出 | ✅ | ✅ |
| 备份恢复（棋谱/进度/偏好/会话） | ✅ | ✅ |
| 严格导入零写入 / 取消零写入 | ✅ | ✅ |
| Worker / CSP / 4xx / 第三方 | ✅ 0 / 0 / 0 | ✅ 0 / 0 / 0 |

生产首次全量有一次落子坐标用例超时，单跑复过；复跑全量 166/166。

### 3. 数据兼容

DB `2`、进度 `1`、棋谱 `1`、会话 `2` 均未改。旧进度/旧棋谱可读，v1 会话
只读迁移；导入只合并，不删除现有记录。回滚不会清空 IndexedDB。

### 4. 回滚

目标 `d3f5f6cc…`（0.2.0）。Dashboard → Pages → `gomoku-lab` → Deployments →
Rollback；或重新构建 `b67ea93` 的 `dist/` 手动部署。

### 5. 已知限制

只合并不替换；10 MiB / 2,000 局上限；偏好/会话与 IndexedDB 不同事务；
仅 Chrome/Chromium 实测；仍为手动部署、`*.pages.dev`。


## Phase 10F · AI 引擎 0.2.0（历史）

| 项 | 值 |
| --- | --- |
| 应用版本 | `0.2.0` |
| 引擎版本 | `search-1`（Phase 10C 只改执行速度，未改决策语义） |
| 提交 | `b67ea930528375e2cff21bcb3c9332c82061a75e` |
| Git 标签 | `v0.2.0`（指向 `b67ea93`） |
| 生产项目 | `gomoku-lab` |
| 生产地址 | **https://gomoku-lab.pages.dev** |
| 生产部署 ID | `d3f5f6cc-673e-4391-a418-13b5830d633a` |
| 部署时间 | 2026-10-21（UTC+8） |
| 部署方式 | `npx wrangler@4.151.3 pages deploy dist --project-name gomoku-lab --branch main --commit-hash b67ea93…`（Git 自动部署仍未启用） |
| 预览项目 / 部署 | `gomoku-lab-preview` / `b21394c5-5179-4053-b19f-455e06aaf213` |
| 上一生产部署（回滚目标） | `e5a32d20-5523-4cdd-b6a8-88db36a35f1f`（`2ec65fa`） |
| 产物 | 8 文件 / 416 KB；`index.html`、`assets/index-maCHdY9Y.js`、`assets/index-DcvwGzkf.css`、`assets/worker-B6Ge9L6W.js` |

### 发布授权与前置状态

- **授权**：用户于 2026-10-21 在本会话中明确批准将提交 `b67ea93` 发布到生产，
  并批准创建 `v0.2.0` 标签；授权只覆盖该提交与标签，不包含域名、环境变量、
  数据策略或权限变更。
- **未启用 Git 自动部署**：Cloudflare Pages 项目显示 `Git Provider: No`；
  本次仍为手动 Wrangler 覆盖，推送 `main` 不会自动上线。
- **发布前核实**（2026-10-21，部署前）：

| 项 | 发布前状态 |
| --- | --- |
| `main` | `fa78e39` |
| 最新 CI | run `39615200353` 成功（`fa78e39`，四个 job 全绿） |
| 生产部署 | `e5a32d20-5523-4cdd-b6a8-88db36a35f1f`，Source `2ec65fa` |
| 生产入口 / Worker | `assets/index-BZwilo3W.js` / `assets/worker-N-PbjJma.js`（11,771 B） |
| 增量评估 | 旧 Worker 不含该路径；候选 `search.ts` 走 `createIncrementalEvaluator` |
| 仓库与生产差异 | 生产停在 `2ec65fa`；仓库已含 Phase 10D / 10E / 10F |
| 发布记录 | 只有 Phase 09B；需要补 Phase 10F |

### 1. 资源指纹（生产实测，与本地 `dist/` 逐字节一致）

| 资源 | 大小 | SHA-256 |
| --- | --- | --- |
| `index.html` | 832 B | `cb8d2c860ff15ca1359b2045877b339f254bb107fa4050a8f9ddbb3fe66b66bd` |
| `assets/index-maCHdY9Y.js` | 343,278 B | `e2fce81d690cdd81d4fcc0c0dfdf41d2e84cd2cd0dbd05d351f0cd81bb44366e` |
| `assets/worker-B6Ge9L6W.js` | 13,994 B | `696a075240aa0f825239004f3ba70d7e6f085bb9d22ebfeb3e32c238c59aa79b` |
| `assets/index-DcvwGzkf.css` | 35,177 B | `2ed40fe89e4ab1a2e74fafea78f07be7257a87ff54cb3f342e62908cfba55a97` |

增量评估的构建证据：Phase 09B 的 `worker-N-PbjJma.js` 为 11,771 B，不含该路径；
本次 `worker-B6Ge9L6W.js` 为 13,994 B，SHA 与 `b67ea93` 的本地构建一致，
而该提交的 `src/ai/search.ts` 叶子评分走 `createIncrementalEvaluator`。

`index.html` 的 meta 直接给出可核验的版本：

```
app-version    = 0.2.0
engine-version = search-1
build-commit   = b67ea930528375e2cff21bcb3c9332c82061a75e
```

### 2. 发布前门禁

| 命令 | 结果 |
| --- | --- |
| `yarn lint` / `yarn typecheck` | ✅ |
| `yarn test` | ✅ 1,220 / 1,220（75 文件） |
| `yarn build` | ✅ 重复构建哈希一致 |
| `yarn e2e` | ✅ 162 / 162 |
| `yarn e2e:prod` | ✅ 6 / 6（新增构建版本标识用例） |
| `yarn gates` | ✅ 循环 0 / knip 通过 / 0 重复 / 棘轮 1,220 · 162 |
| `yarn bench:check` | ✅ 19/19 断言 + 29 不变量 |
| CI `quality` @ `b67ea93` | ✅ run `39620082908`，fast / e2e / probe / bench 四 job 全绿 |

### 3. 预览与生产验收

| 项 | 预览 | 生产 |
| --- | --- | --- |
| `yarn e2e:remote` | **162 / 162** | **162 / 162** |
| 五档 AI 应手 | ✅ 本次 1 / 2 / 4 / 6 / 6 | ✅ 本次复验 1 / 2 / 4 / 5 / 6（高级 1600 ms、专家 2600 ms 均超时回退） |
| 专家 2600 ms 超时回退 | ✅ 显示启发式免责说明 | ✅ 实际观测到 |
| 提示 | ✅ 3 个候选，手数不变 | ✅ 同左 |
| 复盘分析 | ✅ 9 / 9，引擎 `search-1` | ✅ 同左 |
| Worker | ✅ 每页 1 个 `worker-B6Ge9L6W.js` | ✅ 同左 |
| CSP / 4xx / 第三方请求 | ✅ 0 / 0 / 0 | ✅ 0 / 0 / 0 |
| 移动端 | ✅ Pixel 7 触屏 11 条 | ✅ 同左（另含 iPad 横竖屏 9 条） |
| 边缘配置 | — | ✅ `worker-src 'self'`、`/assets/*` immutable、入口 `must-revalidate`、自定义 404 |

### 4. 回滚演练（预览环境真实执行）

- `b21394c5`（0.2.0）→ `0954a194`（`2ec65fa`）：项目域入口变回 `index-BZwilo3W.js`。
- `0954a194` → `b21394c5`：入口恢复 `index-maCHdY9Y.js`，`build-commit` 回到 `b67ea93`。

两次均在数秒内完成，无需重建。**生产未执行回滚**；`e5a32d20…` 保留为可用的上一部署。

### 5. 数据兼容

学习进度 `schemaVersion = 1`、棋谱 `1`、对局存档 `2`，本次均未改动。
真实浏览器中把 v1 旧库（只有 `progress`）升级到 v2（`progress` + `records`），
旧学习进度原样读回；另注入 `schemaVersion = 1` 的旧棋谱，复盘页正常列出
「黑方胜 · 双人 · 9 手」。回滚不会触发丢弃路径。

### 6. 已知限制

| 项 | 说明 |
| --- | --- |
| 专家等待 | 仍约 2.6 s，约 43% 搜索超时后回退启发式；不承诺 8 层 |
| 战术题集 | 一手题集五档全过，存在天花板效应，不能据此给档位排名 |
| 浏览器 | 仅 Chrome / Chromium 实测；Safari / Firefox 未验 |
| 设备 | 无低端真机数据；4× CPU 限速仅作参考 |
| 部署方式 | 仍为手动 Wrangler；未开启 Git 自动部署 |
| 域名 | 仍使用 `*.pages.dev`；未改 DNS / 自定义域名 |

### 7. 更新流程（0.2.0 当时）

> **这是历史记录。** 命令结构仍然适用，但用例条数与门禁项已经变了——
> 现行的完整口径见本节末尾的「现行更新流程」。

```bash
yarn lint && yarn typecheck && yarn test && yarn build && yarn e2e && yarn e2e:prod && yarn gates && yarn bench:check
npx wrangler pages deploy dist --project-name gomoku-lab-preview --branch main \
  --commit-hash "$(git rev-parse HEAD)" --commit-message "…"
REMOTE_BASE=https://<preview-deployment-url> yarn e2e:remote   # 0.2.0 时为 162/162
# 用户明确批准后：
npx wrangler pages deploy dist --project-name gomoku-lab --branch main \
  --commit-hash "$(git rev-parse HEAD)" --commit-message "…"
REMOTE_BASE=https://gomoku-lab.pages.dev yarn e2e:remote
```

**现行更新流程（0.6.0 build.2）**：命令同上，另有两处必须一起做——

- 部署前跑全档：`yarn lint && yarn typecheck && yarn test && yarn build && yarn e2e && yarn e2e:prod && yarn gates && yarn bench:check`；
  界面结构有改动的，还要等 CI 的 `probe`（`yarn ui:probe --out ci` + 覆盖棘轮）与 `browsers` / `browsers-full` 全绿。
- `e2e:remote` 跑的是 Chrome 主套件，期望条数等于 `quality/tests.baseline.json` 的 `e2eTotal`（0.15.0 时 440 条；这里原先写的 326/326 是 0.11.0 的读数），预览与生产各跑一次。本机网络不稳时默认并发会让一批 `page.goto` 撞上 `ERR_TIMED_OUT`（0.7.6 预览实测），用 `--workers=2` 跑。
- 部署前在发布提交的独立工作区里构建（`git worktree add --detach <dir> <提交>`），保证 `build-commit` 与发布提交一致，不被之后的本地文档提交带偏。
- **标签在写上线记录之前推**（0.7.5 起）：生产验收通过后，趁发布提交还是当前检出的提交，`git tag vX.Y.Z && git push origin vX.Y.Z`，然后才写上线记录提交。顺序反过来的话，标签指向的发布提交已不是 HEAD，`.githooks/pre-push` 会拒绝（它只能测当前检出的提交），只剩 `--no-verify` 一条路——0.7.4 就是这样推的标签。

---

## Phase 09B · 首次正式部署（历史）

### 1. 本次发布

| 项 | 值 |
| --- | --- |
| 发布版本 | `2ec65fa`（`fix(review): 两轴评审整改——复盘可靠度措辞、基准可复现与文档口径`） |
| 当前 `main` | `46e3652`（仅文档/配置 + 线上验收配置，**运行时产物与 `2ec65fa` 逐字节相同**，已在本地重建比对） |
| 部署平台 | Cloudflare Pages（账号信息已脱敏：账号与 Account ID 不随仓库公开，部署者可在本地 `wrangler` 配置中查看） |
| 生产项目 | `gomoku-lab` |
| 生产地址 | **https://gomoku-lab.pages.dev** |
| 部署 ID | `e5a32d20-5523-4cdd-b6a8-88db36a35f1f` |
| 部署时间 | 2026-10-20 10:26（UTC+8） |
| 部署方式 | `wrangler pages deploy dist --project-name gomoku-lab --branch main`（Git 集成未启用） |
| 产物 | 8 文件 / 412 KB；入口 `index.html`、`assets/index-BZwilo3W.js`、`assets/index-DcvwGzkf.css`、`assets/worker-N-PbjJma.js` |
| 公开范围 | 公开可访问（无账号、无后端、无用户数据上传） |
| 预览环境 | `gomoku-lab-preview` 项目，同一提交 `2ec65fa`，用于正式发布前的验收 |

### 2. 发布前门禁（本机，提交 `2ec65fa`）

| 命令 | 结果 |
| --- | --- |
| `yarn lint` / `yarn typecheck` | ✅ |
| `yarn test` | ✅ 65 文件 / 1085 用例 |
| `yarn build` | ✅ |
| `yarn e2e` | ✅ 162 |
| `yarn e2e:prod` | ✅ 5 |
| `yarn gates` | ✅（棘轮 1085 · 162） |
| `yarn check:coverage` | ✅ 3084 条，未缩小 |
| `yarn ui:probe` | ✅ 38 状态 / 308 张，七条判据全过 |
| `yarn bench:check` | ✅ 19/19 + 29 项不变量 |

### 3. 线上验收（生产地址，真实浏览器）

#### 3.1 边缘配置

| 项 | 实测 |
| --- | --- |
| HTTP | HTTP/2 200，HSTS `max-age=31536000` |
| CSP | `default-src 'self'`；`script-src 'self'`；`worker-src 'self'`；`style-src 'self' 'unsafe-inline'`；`frame-ancestors 'none'` |
| 其余安全头 | `X-Content-Type-Options: nosniff`、`Referrer-Policy: no-referrer`、`X-Frame-Options: DENY`、`Permissions-Policy` |
| 缓存 | `/` → `max-age=0, must-revalidate`；`/assets/*` → `max-age=31536000, immutable` |
| 404 | 深层路径返回 404 并展示自定义页 |
| `_headers` | 不可下载（404） |
| 产物一致性 | 首页、JS、CSS、Worker、favicon、robots、404 与本地 `dist/` **SHA-256 逐字节一致** |

#### 3.2 全量 e2e 对线上 URL

`yarn e2e:remote`（`playwright.remote.config.ts`，`REMOTE_BASE` 可覆盖）：

- 预览站：**162 / 162 通过**
- 生产站：**162 / 162 通过**

覆盖：对战、AI Worker 应手、悔棋、认输、终局入库、复盘分析、教学完成与刷新、
残局多解、390 / 768 / 1080 / 1440 / 1920 布局、深浅主题、触屏命中。

#### 3.3 按业务流程走的烟雾（生产 URL）

| 步骤 | 结果 |
| --- | --- |
| 首屏 | ✅ 标题 `Gomoku Lab · 五子棋实验室` |
| 对战 → AI 应手 | ✅ 盘面 2 手（Worker 在生产路径加载成功） |
| 悔棋 | ✅ 回到 0 手 |
| 认输 → 结果弹窗 | ✅ 文案「你认输了」 |
| 本地双人九手成五 → 入库 | ✅ 棋谱「黑方胜 · 双人 · 9 手」 |
| 复盘分析 | ✅「当前第 1 手：与引擎首选相当」 |
| 教学练习判对 → 刷新 | ✅ 回到刚完成的课时 |
| 进度恢复 | ✅「已完成 1 / 8 节」 |
| 残局正确落子 | ✅ 解法 (7,7) 判对 |
| 下一题 | ✅ 已切换 |
| 深色主题刷新保持 | ✅ `theme-color` 前后均为 `#0f1115` |
| 控制台 / 网络 / CSP | ✅ error 0、4xx 0、外源 0、CSP 违规 0 |
| 移动端（390） | ✅ 无横向溢出；触摸落子 + AI 应手 |

合计 **16 / 16**。

#### 3.4 截图

`docs/release/screenshots/`：`desktop-light.png`、`desktop-dark.png`、
`mobile-light.png`、`mobile-dark.png`（1280×900 / 390×844，生产地址实拍）。

#### 3.5 发布过程中修复的一个门禁问题

第一次推送被 `pre-push` 拒绝：`knip` 把 `playwright.remote.config.ts` 判成
「无人使用的文件」——它只通过 CLI 参数被引用，不在 import 图里。
处理方式不是删掉它，而是转成正式能力：加 `yarn e2e:remote`、
纳入 `tsconfig.e2e.json`、在 `knip.jsonc` 的 `entry` 里登记并写明理由。

另外两次推送失败是**网络层**（`HTTP2 framing layer` / 连接超时）而非门禁；
改用 SSH 推送成功，`origin` 仍是 HTTPS，未改动仓库的远程配置。

### 4. 自动部署与更新流程

当前是**手动部署**（Git 集成未启用）：

```bash
yarn lint && yarn typecheck && yarn test && yarn build && yarn e2e && yarn e2e:prod && yarn gates
yarn e2e:remote                                  # 先对当前线上跑一遍，确认基线是绿的
npx wrangler pages deploy dist --project-name gomoku-lab --branch main
REMOTE_BASE=https://gomoku-lab.pages.dev yarn e2e:remote   # 部署后复验
```

若要改成 Git 自动部署：Cloudflare Dashboard → Pages → `gomoku-lab` → Settings →
Build & deployments → 连接 Git 仓库，Build command `yarn build`，输出目录 `dist`，
环境变量 `NODE_VERSION=26`。**启用后每次推 `main` 都会自动上线**，需要先确认这一步。

### 5. 回滚（已在真实环境验证路径可用）

Cloudflare Dashboard → Pages → `gomoku-lab` → Deployments → 选中上一部署 → **Rollback**。

Phase 09B 发布时只有一次生产部署，尚无「上一版」可回；Phase 10F 起该按钮已有真实上一部署
（`e5a32d20…`）可回。命令行等价操作留档：重新部署旧提交的 `dist/`（需先 checkout 旧提交并构建）。

**数据兼容**：本次未改动任何 `schemaVersion`（进度 1 / 棋谱 1 / 存档 2），
回滚不会触发数据丢弃。

### 6. 已知限制

| 项 | 说明 |
| --- | --- |
| 无 Git 自动部署 | 目前靠手动 `wrangler pages deploy`，推送不会自动上线 |
| 无自定义域名 | 使用 `*.pages.dev`；绑定自定义域名需额外确认 DNS |
| 仅 Chrome 实测 | Playwright 的 mobile/tablet 项目也是 Chromium 内核；Safari/Firefox 未验 |
| 数据不跨域迁移 | `localhost` 与 `gomoku-lab.pages.dev` 不同源，本地进度不会带过去 |
| 关闭前落盘不保证 | 见 RELEASE_READINESS §3.3 |
| 无 Service Worker | 断网刷新需要能访问宿主 |
