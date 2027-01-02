# 发布检查清单

> 用法：每次发布前从第一项开始，逐项打勾；**不允许跳项**。
> 任何一项失败 → 不发布；已发布则按 [ROLLBACK_PLAN.md](ROLLBACK_PLAN.md) 回滚。
> 这是下次发布的空白模板，不是已通过的记录。未验证的项目保留空框，列为阻断项。
> 只有 E 栏的三项真机/读屏验收允许项目负责人**就本次发布逐项书面决定例外**；
> 未获明确例外仍阻断，已知失败不能以「未验」替代。例外不是通过，不能由发布指令、历史操作或自动化结果推定。
> [0.15.0 的记录](DEPLOYMENT_RECORD.md)：生产托管验收 440/440，预览首轮 439/440（一条超时，重跑通过）；E 栏三项由项目负责人在同一预览实测签核，无验收例外。
> 那是 0.15.0 那一次的结果：换了提交就要重验，不能作为下一次发布的验证。

## A. 发布前（代码与门禁）

- [ ] `git status` 干净，发布提交就是评审过的那个提交
- [ ] `yarn lint` 通过
- [ ] `yarn typecheck` 通过
- [ ] `yarn test` 全过（条数以 `quality/tests.baseline.json` 为准，棘轮只许涨）
- [ ] `yarn build` 通过
- [ ] `yarn e2e` 全过（条数以 `quality/tests.baseline.json` 为准，棘轮只许涨）
- [ ] `yarn e2e:prod` 全过（条数以 `quality/tests.baseline.json` 为准，棘轮只许涨）
- [ ] `yarn e2e:browsers` 和 `yarn e2e:browsers:full` 都通过（Firefox / WebKit 专项与核心全量，分别核对 [e2eBrowsersTotal / e2eBrowsersFullTotal](../../quality/tests.baseline.json)）
- [ ] 同一提交的 CI 检查四份 Playwright 报告（主套件、prod、两组跨浏览器）：`yarn check:e2e-skips` 通过，无跳过、预期失败或重试才过的用例
- [ ] `yarn gates` 通过（循环 / 死码 / 重复 / 测试条数棘轮 / 包体积 / 分层 / 类型压制）
- [ ] 基线守卫通过（`yarn gates` 的最后一道 `check:baseline`，`quality/baseline-guard.mjs`：自 HEAD 之前第一父链上最近的正式 `vX.Y.Z`（可带 `+构建号`）起逐个提交与父提交比，包含发布提交和并入的旁支；没有前序标签或范围为空时不自动放行，测试条数、包体预算、探针覆盖、基准基线（`bench/baseline.json`：删行、删不变量、取消断言、改判等期望值）都没有放宽；真要调低时**那个提交**的信息里单独一行 `[baseline-down]` 并写明理由）
- [ ] `yarn ui:probe --out ci && yarn check:coverage` 通过（棘轮读的是这次探针的产物）
- [ ] `yarn ui:probe --out <临时目录>` 的全部判据通过，核对覆盖行数与截图并保留本次产物（[覆盖基线](../../quality/coverage.baseline.json)）
- [ ] `yarn bench:check` 通过（[基准与不变量](../../bench/baseline.json)）
- [ ] 本次改动若涉及规则/引擎/store/persist，新增的失败测试已先写后过
- [ ] 本次改动若涉及命中区/响应式，已有 Playwright 用例并在真实浏览器复核

## B. 构建产物

- [ ] `dist/` 只含预期文件：`index.html`、`assets/*`、`favicon.svg`、`og.jpg`、`robots.txt`、`404.html`、`_headers`、`_redirects`、`THIRD_PARTY_NOTICES.txt`
- [ ] `yarn check:bundle` 核对实际依赖版本和完整许可证；预览与生产 `/THIRD_PARTY_NOTICES.txt` 均与本地文本相同，不是回退的 HTML；
      文件末尾带着标题字体的 OFL 全文（构建时由 `vite.config.ts` 从 `src/assets/fonts/OFL.txt` 追加，门禁不查这一段）
- [ ] 无 `.map`、无 `.env`、无 `localhost` / `127.0.0.1`
- [ ] `dist/index.html` 无内联 `<script>`；资源路径带正确的 base
- [ ] Worker chunk 存在，且被 `index-*.js` 以同源相对路径引用
- [ ] 页面地址的改写规则随产物部署：线上直达 `/learn/rules`、`/review` 与刷新都回到应用，`/assets/不存在.js` 仍是 404（不是 HTML），
      `/foo` 是 404 页（`public/_redirects`，阶段 C）
- [ ] 子路径部署时：`VITE_BASE=/xxx/ yarn build` 后，HTML/JS/CSS/favicon/Worker 全部带前缀
- [ ] 产物体积无异常增长（2026-12-16 0.12.1 准备时本机 `check:bundle` 实测：入口 JS gzip 114,685 B、全部 JS gzip 169,727 B；`check:bundle` 的预算是入口 JS gzip ≤ 118,000 B、全部 JS gzip ≤ 178,000 B——本机读数比 CI 小约 1 kB，贴线时以 CI 为准）

## C. 安全与元数据

- [ ] `public/_headers` 随产物一起部署；目标平台**确实支持**自定义响应头
- [ ] 线上 `Content-Security-Policy` 与仓库一致；`script-src 'self'`，无 `'unsafe-eval'`
- [ ] `X-Content-Type-Options`、`Referrer-Policy`、`X-Frame-Options`、HSTS 均已下发
- [ ] 真实浏览器走完主流程，**0 条 `securitypolicyviolation`**
- [ ] 无第三方资源请求；Network 面板只有同源请求
- [ ] 控制台 0 error / 0 warning
- [ ] `robots.txt` 可访问且内容符合公开策略
- [ ] `title` / `description` / `favicon` / `theme-color` 正确；深色下 theme-color 变深
- [ ] `yarn audit --groups dependencies` 无 advisory；新增依赖已评估（本阶段无新增运行时依赖）

## D. staging 冒烟（真实托管环境）

- [ ] `REMOTE_BASE=<预览站完整地址> yarn e2e:remote` 通过（替换占位符；不传会访问生产站）。这条只跑 Chrome 主套件，不替代本机生产冒烟或下列托管检查。记下**最终预览**的部署 ID、提交与结果；其他 ID 的整套通过不能算作本次，资源等价核对单列

- [ ] 首屏渲染出棋盘，状态条说轮到玩家
- [ ] AI 应手正常（Worker 在生产路径加载成功）
- [ ] 落子音效在首次交互后可播放（受浏览器自动播放策略限制）
- [ ] 刷新后对局恢复；学习进度与棋谱仍在
- [ ] 教学：完成一节 → 「下一节」出现；重进已完成课程仍有出口
- [ ] 残局：三级提示出现「解」标记；走另一头多解同样判对
- [ ] 复盘：能进入、时间轴可跳转、结论卡片文案与路径一致
- [ ] 深浅主题切换正常；`prefers-reduced-motion` 下无持续动画
- [ ] 390 / 768 / 1440 三档无横向溢出、棋盘完整可见
- [ ] 不存在的路径返回 404 且 404 页可返回应用
- [ ] 缓存头：`/assets/*` 为 `immutable`，入口为 `must-revalidate`
- [ ] 首页 meta 的 `app-version` / `engine-version` / `build-commit` 与目标提交一致（`curl` 即可）
- [ ] 回滚演练完成一次（见 ROLLBACK_PLAN §5）

## E. 公开发布前（额外）

- [ ] 用户明确授权发布，并确认域名与公开范围
- [ ] 已决定是否允许搜索引擎索引（当前 `robots.txt` 为允许）
- [ ] **Mac Safari**：在预览站直达复盘页、回对战落子，验证 AI 应手及音效；刷新恢复对局，终局后可入库、复盘并打开分享链接
- [ ] **iPhone Safari 真机**：竖屏、横屏分别落子，试触控确认与取消、悔棋、终局弹窗和页面滚动；切后台返回、刷新后核对已保存的手顺
- [ ] **真实读屏（如 VoiceOver）**：不看棋盘完成选点和落子，核对坐标、棋色、AI 应手与终局播报；打开、关闭弹窗并切页，焦点不丢、无重复播报
- [ ] 在 F 栏逐项记录结果。Playwright WebKit、触屏模拟、ARIA 断言不能代替上述实测。若有明确例外，保留「未验证」并附本次授权、影响与补验计划，**不得勾选实测项**
- [ ] 在发布说明中写明：无后端、数据只存本机、换域名/换浏览器不会带走进度
- [ ] 在发布说明中写明：关闭页面前的最后一次写入是尽力而为，不是保证
- [ ] 知悉 GitHub Pages 无法落地安全头；若选它，发布说明必须注明
- [ ] 生产验收通过后**先打标签并推送**（`git tag vX.Y.Z && git push origin vX.Y.Z`，此时发布提交还是当前检出的提交），**再**写上线记录提交——顺序反了 pre-push 钩子会拒绝推标签（见 `DEPLOYMENT_RECORD.md`「现行更新流程」）

## F. 签核

| 项 | 记录 |
| --- | --- |
| 发布提交 | |
| 门禁执行时间 | |
| staging URL | |
| 冒烟执行人 / 时间 | |
| Mac Safari（机型 / 系统与浏览器版本 / 日期 / 结果与证据） | 未验证 |
| iPhone Safari（机型 / iOS 版本 / 方向 / 日期 / 结果与证据） | 未验证 |
| 读屏（设备 / 软件版本 / 浏览器 / 日期 / 结果与证据） | 未验证 |
| 逐项例外（仅限真机/读屏：版本与 SHA / 决定人 / 日期 / 影响 / 补验计划） | 无 |
| 回滚演练结果 | |
| 公开发布授权 | 待本次确认 |

## 历史签核摘录（当时的基线与例外，不作为本次验收）

> **Phase 09A 状态**：A–C 已在本地执行并全部通过（见
> [RELEASE_READINESS.md](RELEASE_READINESS.md) §9）。
>
> **Phase 09B 状态（2026-10-20）**：A–D **已在真实生产环境执行并通过**——
> 线上 <https://gomoku-lab.pages.dev>，提交 `2ec65fa`，全量 e2e 162/162、
> 业务流程烟雾 16/16。逐项读数见 [DEPLOYMENT_RECORD.md](DEPLOYMENT_RECORD.md) §3。
> E 中「Safari / Firefox 冒烟」仍未做；自定义域名未绑定。
>
> **Phase 10F 状态（2026-10-21）**：用户已明确批准提交 `b67ea93` 的生产发布与
> `v0.2.0` 标签；A–D **已在真实生产环境执行并通过**——
> 应用 `0.2.0`、提交 `b67ea93`、部署 `d3f5f6cc…`；预览与生产线上 e2e 均 162/162，
> 定向验收（五档、专家超时、提示、复盘、Worker、CSP、旧库）全过。
> `ui:probe` 与覆盖棘轮由 CI `probe` job 执行（本阶段未改界面）。
> E 中「Safari / Firefox 冒烟」仍未做；自定义域名未绑定。
>
> **Phase 11A 状态（2026-10-23，已发布）**：应用 `0.3.0`、提交 `1cd2be0`、
> 生产部署 `f02c38ca…`、标签 `v0.3.0`；预览与生产线上 e2e 均 166/166，
> 单测 1,280 / UI 探针 308 张全过。回滚目标 `d3f5f6cc…`（0.2.0）；
> 数据格式与恢复语义见 [docs/data/](../data/)。
>
> **Phase 11B 状态（2026-10-24，已发布）**：应用 `0.4.0`、提交 `d20eca9`、
> 生产部署 `07a264f2…`、标签 `v0.4.0`；预览与生产线上 e2e 均 174/174。
> 发布时单测 1,331 / Firefox+WebKit 12 / UI 探针 308 张全过；阶段验收补充测试后
> 当前基线 1,379 / 183 / 18。`DB_VERSION 2→3` 新增
> `positions` 表；回滚到 0.3.0 不能直接打开已升级的库，回滚前先导出需要保留的局面。
>
> **Phase 11C/11D 状态（2026-10-28，已随 0.5.0 发布）**：棋谱探索分支与分享链接完成；
> 当前仓库基线 1,447 单测 / 192 E2E / 20 跨浏览器专项 / 301 跨浏览器全量 / 7 生产冒烟。
> 生产已为 `0.5.0`（热修 `db8881c`，部署 `f3301897…`）。
>
> **Phase 12 状态（2026-11-01）**：备份 v2、DB v4、session v3、进度失败提示、分支来源持久化；生产 `6301201` / 部署 `16bed862…` / 标签 `v0.6.0+build.3`；Chrome 192、Firefox/WebKit 301、prod 7。
>
> **Phase 11E 状态（2026-10-28，已随 0.5.0 发布）**：独立审计发现 4 个 P1（分享预览自动续走 AI/
> 写入、同手顺不同配置误删、接近 10 MiB 备份校验 O(n²)、局面文件读前未查大小），
> 均已修复并反向验证；旧版本夹具、对抗输入与真实浏览器 A–F 通过。当前基线
> 1,418 单测 / 190 E2E / 20 跨浏览器专项 / 301 全量；CI `40720509578`（App 热修）/ `40733324228`（部署文档）全绿。
> `0.5.0` **已发布**：生产 `db8881c` / 部署 `f3301897…`；回滚目标 `bb679255…` → `c299d837…`。完整备份不含自定义局面（P2）
> 已在 UI/文档明示，发布前需确认。
