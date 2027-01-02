# Gomoku Lab · 五子棋实验室

一款**纯前端、无需后端**的五子棋 Web 应用：五档真实强度的 AI 对战、提示、互动教学、残局挑战与对局复盘。
无后端、无账号、无云数据库、不调用任何第三方大模型 API——规则与 AI 全部自研。
页面和分块从**同源**加载，对局、教学与复盘都在本机计算。没有 Service Worker；
断网时刷新页面或首次进入尚未加载的模块，可能无法打开。

**线上地址：<https://gomoku-lab.pages.dev>**（Cloudflare Pages；应用 `0.15.0`、引擎 `search-7`、提交 `c74db7d`，标签 `v0.15.0`）。

发布历史见[路线图](docs/ROADMAP.md)与[部署记录](docs/release/DEPLOYMENT_RECORD.md)，玩法与键位见[使用说明](docs/USAGE.md)。
项目实现了键盘操作和读屏播报，并用浏览器自动化检查触屏布局。0.15.0 发布前，项目负责人在预览部署上实测签核了
iPhone Safari、Mac Safari 与 VoiceOver（范围见[部署记录](docs/release/DEPLOYMENT_RECORD.md)）；自动化 WebKit 不等于真机，
每次发布要验的项目见[发布检查清单](docs/release/RELEASE_CHECKLIST.md)。
最终审计与残留问题见 [FINAL_AUDIT.md](docs/ui-redesign/FINAL_AUDIT.md) 与 [KNOWN_ISSUES.md](docs/ui-redesign/KNOWN_ISSUES.md)。

![桌面端浅色主题](docs/screenshots/desktop-light.png)

## 快速开始

```bash
yarn install
yarn dev          # 开发服务器
```

需要 Node `^22.22.2 || ^24.15.0 || >=26`（按当前锁文件，开发依赖 `jsdom` 的 `engines` 最严；版本不够时 `yarn install` 直接报
engine 不兼容）与 yarn 1.x。CI 钉在 Node 26.13.1（`.github/workflows/quality.yml`），仓库里没有别的版本固定文件。

打开终端里提示的地址即可开始对局。首次开局默认玩家执黑、AI 初级难度。
玩法、键位与常见问题见 **[docs/USAGE.md](docs/USAGE.md)**。

## 命令

| 命令 | 作用 |
| --- | --- |
| `yarn dev` | 启动开发服务器 |
| `yarn build` | 类型检查 + 生产构建，产物在 `dist/`，含随包生成的 `THIRD_PARTY_NOTICES.txt`（运行时依赖的许可全文，以及自托管标题字体的 OFL 全文） |
| `yarn preview` | 预览生产构建 |
| `yarn typecheck` | 类型检查（应用代码 + E2E 代码 + 基准脚本 + 纯逻辑层的无 DOM 检查 `tsconfig.pure.json`） |
| `yarn test` | 单元 / 组件测试（Vitest） |
| `yarn test:watch` | 单元测试监听模式 |
| `yarn lint` | oxlint |
| `yarn e2e` | 端到端测试（Playwright + 本机 Chrome）：桌面 / 移动触屏 / 平板触屏 |
| `yarn e2e:prod` | 生产构建冒烟：自带一次 `yarn build`，跑在 `dist` 上 |
| `yarn e2e:browsers` / `yarn e2e:browsers:full` | Playwright 自带 Firefox / WebKit 专项与核心全量；首次先运行 `yarn playwright install firefox webkit` |
| `yarn e2e:remote` | 对部署站点跑 Chrome 主套件（默认生产站，`REMOTE_BASE=…` 可指向预览部署），不含本机 `prod.spec.ts` |
| `yarn bench` | 引擎基准（约一两分钟），数字见 [docs/AI_ENGINE.md](docs/AI_ENGINE.md) 的「实测」 |
| `yarn bench:check` | 引擎基准**数值门禁**：`yarn bench` + 断言。只断言余量充足的行（`bench/baseline.json` 里 `gated` 冻结），跳过的逐行打印原因 |
| `yarn bench:render` | 首屏、落子和回放的浏览器实测；分别报告事件返回和目标 DOM 出现的耗时，说明见 [docs/TEST_REPORT.md](docs/TEST_REPORT.md) |
| `yarn bench:learn` | 教学/残局判题与求解的纯函数耗时（CPU 最小值最慢 9.08 ms 求解 / 4.32 ms 判题；空载 wall 4.81–5.15 / 2.39–2.97 ms），写 `bench/learn-last-run.json` |
| `yarn bench:blocking` | 真实浏览器页内耗时探针：提示点击 → DOM 变更（需先 `yarn preview --port 5192`；数字随机器负载变化） |
| `yarn bench:queue` | AI 请求在 Worker 里的**排队时间**探针：思考中悔棋再落子、连续悔棋堆积、求提示后落子，以及 Worker 重建代价（需先 `yarn build && yarn preview --port 5192`）。不改产品代码，只在页面里给 Worker 的收发打时间戳 |
| `yarn bench:library` | 棋谱库**规模**探针：库里有 0 / 200 / 1000 / 5000 条时的入库耗时、打开复盘页耗时、DOM 节点数与长任务（先 `yarn build && yarn preview --host 127.0.0.1 --port 5192 --strictPort`，另开终端运行；`SIZES=0,50 yarn bench:library` 可快速验证空库与分页） |
| `yarn bench:navigation` | 导航行为探针：点进子页面后按浏览器后退落在哪里；停在复盘页刷新时先渲染哪一页（需先起 5192 的预览服务） |
| `yarn bench:review-loss` | 复盘「分差」口径的三项测量：旧公式在引擎自对弈上的偏差（为什么不用它）、随机着法与入门档自对弈下现行口径的有亏损 / 零亏损 / 未算分差各多少手。结果是确定的，与机器负载无关；数字见 [docs/AI_ENGINE.md](docs/AI_ENGINE.md) 的「复盘分差的口径」 |
| `yarn bench:smooth` | 流畅度探针（自带一次 `yarn build`，自己起预览）：冷浏览器里整局第一手从按下到棋子出现的耗时与长任务，以及首访时标题字体比首次绘制晚到多少。只看量级和方向，没有阈值，不进闸门 |
| `yarn bench:split` | 按页拆包能省多少的**估算**（各页面独占的应用代码体积）。不是门禁口径，真拆包后以 `yarn check:bundle` 为准 |
| `yarn strength` | **AI 棋力评测**：配对赛 + 置信区间 + 搜索指标。`STRENGTH_MODE=smoke/standard/extended`、`STRENGTH_A/B=<难度>`；报告写 `bench/strength/results/` |
| `yarn tactics` | **战术探针**：五档各答一遍标准战术局面，只问一手、不下完整对局。判据来自 `core/rules` 与独立证明器，不拿引擎自己的分数当答案；不进常规门禁 |
| `yarn eval` | **统一评测入口**（Phase 13A）：`EVAL_MODE=tactics/search/matches/perf` 分别跑战术题、搜索质量、配对赛与性能，是真实搜索与完整对局，几十秒到数十分钟；评测器自测在 `bench/eval/*.test.ts`，随 `yarn test` 每次都跑。用法见 [EVAL_SYSTEM](docs/ai-research/phase13a/EVAL_SYSTEM.md) |
| `yarn profile` | **搜索热点剖析**：V8 采样（固定深度 / 真实预算）、热点单价、增量评估生命周期；结果解读见 [CPU_PROFILE](docs/ai-research/CPU_PROFILE.md) |
| `yarn strength:bundle` | 把任意源码树（含 `git worktree`）的引擎打成独立包，用于**版本对照** |
| `yarn gates` | 八道防退化闸门串跑（`check:cycles` + `check:deadcode` + `check:dupes` + `check:tests` + `check:bundle` + `check:layers` + `check:suppressions` + `check:baseline`）。**pre-push 钩子跑的就是它**，见 [AGENTS.md](AGENTS.md) |
| `yarn check:tests` | 测试条数棘轮：单测/e2e 条数不许跌，跳过数不许涨。删用例、加 `.skip` 都会红，要减就显式改 `quality/tests.baseline.json`。e2e 的跳过有两道：**静态**扫 `e2e/` 下所有 `.ts`（含 `helpers/`），代码里出现 `skip` / `fixme` / `fail` 就算——`playwright --list` 对跳过的用例不打标记；**运行期**由 `yarn check:e2e-skips` 读 Playwright JSON 报告，被跳过或预期失败的用例一条也不许有（CI 的 e2e / browsers / browsers-full 三个 job 跑完就查），别名、helper 里的跳过静态认不出也逃不掉；重试后才通过（flaky）的用例同样判红 |
| `yarn check:coverage` | 覆盖棘轮：探针扫到的状态、每行的控件与棋盘，必须是入库基线的**超集**。**基线**的来源是 `docs/ui-redesign/screenshots/ci/measurements.json`（2026-11-15 重拍，写在 `quality/coverage.baseline.json` 的 `source` 里）。**脚本没有默认值**：必须用 `--current` 指定本次探针产物（`yarn check:coverage` 里固定传 `docs/ui-redesign/screenshots/ci/measurements.json`，与 CI 完全一致）；不给就退出 2 并打印用法——曾经那个默认值指向旧快照，本地跑永远恒绿。**改了界面之后要在 CI 的 probe job 里跑**（本地单跑用的是上一期产物，不是这次的新量测） |
| `yarn check:bundle` | 核验实际安装版本的 React、React DOM、scheduler、Zustand、Tailwind CSS 和 Vite 核心代码的完整许可声明；JS 体积预算：入口（`index.html` 的入口脚本 + `modulepreload`）gzip 后 ≤ **118,000 B**、`dist/assets` 全部 JS gzip 后 ≤ **178,000 B**（`quality/bundle-budget.mjs`）。上限按 2026-11-18 拆包后的实测（入口约 98.5 kB、总量约 147.7 kB）留出约 10% 余量，之后 0.9.0、第六轮、第七轮与第九轮四次经所有者裁定上调（理由写在该文件开头）：真要涨，先说明为什么这笔代码必须进主包 |
| `yarn check:cycles` | 循环依赖闸门（madge）。**范围只到 `src/`**——`bench/`、`e2e/` 是脚本，循环风险低，但别以为全仓都查过。有环即红并点名环路 |
| `yarn check:dupes` | 重复代码闸门（jscpd）。范围 `src/`、排除测试、**阈值 0**（零容忍），已接受的 2 个文件（教学内容字面量）显式豁免并在 `TECH_DEBT.md` 写明理由。**它只认逐字相同的克隆**：复制粘贴会红，**改掉标识符的复制不会**——别把它当成「重复实现」检测器 |
| `yarn check:deadcode` | 死代码闸门（knip）。基线写在 `knip.jsonc` 里，**理由也在里面**——放行的是「只被签名引用的类型导出」整类（见 `TECH_DEBT.md` §1.3 的裁定），真·多余导出照样会红 |
| `yarn check:layers` | 分层闸门：跨层 import 必须在允许表内（表在 `quality/layers.mjs`），纯逻辑层直接或间接都不得引入 React / Zustand / 测试库，也不许 `import.meta`、非字面量动态 import 这类绕路写法。**改允许表就是改分层**，先改 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| `yarn check:suppressions` | 类型压制闸门：纯逻辑层不许 `@ts-ignore` / `@ts-expect-error` / 三斜线指令 / 用 `declare` 补全局名字，`src` 全范围不许 `@ts-nocheck`，非测试代码不许 lint 禁用注释（`quality/no-ts-suppressions.mjs`） |
| `yarn check:baseline` | 基线守卫：自上一个发布标签起逐提交与父提交比，测试条数、包体预算、探针覆盖、基准基线只许往严里改。真要调低，在**那个提交**的信息里写 `[baseline-down]` 和理由（`quality/baseline-guard.mjs`） |
| `yarn check:e2e-skips <报告.json>…` | e2e 的运行期判据：读 Playwright JSON 报告，条数必须等于基线，跳过、预期失败、重试才过的用例一条也不许有。不在 `yarn gates` 里，CI 的四个 e2e job 跑完各查一次 |
| `yarn ui:probe` | UI 探针：真实 dev server + 本机 Chrome，对一批受控界面状态 × 视口 × 主题截图，并量 DOM 指标（尺寸、字号、命中区、对比度、溢出）。`--out <目录>` 相对 `docs/ui-redesign/screenshots/`（不带时是 `before/` 基线，那里已有量测就拒绝覆盖）；`yarn check:coverage` 读的是 `--out ci` 的产物 |

提交前的完整清单见 [AGENTS.md](AGENTS.md)。

`git push` 会被本地 pre-push 钩子拦一道（快档：lint / typecheck / test / build / 八道闸门，
热跑 30–45 秒，看机器负载）。**但它不含 e2e 与 `ui:probe`** —— 本地绿了只说明快档过了；
改了界面结构、布局或扫描范围的人，要等 CI 的全档绿。装钩子靠 `yarn install`（`prepare` 里配的）。

![教学课程](docs/screenshots/phase3-lessons.png)

## 已实现的能力

**规则（`src/core`）**
15×15 自由规则：黑先，横竖斜任意方向连续五枚或更多即胜（长连有效、无禁手），棋子下满且无人成五判和。规则是零依赖的纯函数，与 React 完全分离。

**对战**
人机对战或本地双人、执黑或执白、**入门 / 初级 / 中级 / 高级 / 专家五档 AI**、悔棋、重新开始、认输、终局弹窗、棋谱记录、敲木盘的落子声与连成五子的五下轻敲、最后一步标记、坐标开关、浅色 / 深色 / 跟随系统、可选的棋盘材质（榧木 / 胡桃 / 青石）、手机上按住棋盘可以瞄准（十字线加放大镜），也可以打开落子前确认。

五档的差异来自**真实的参数差异**（候选宽度、深度上限、时间预算、算杀开关），不是给同一套搜索贴标签；档位差异由自对弈测试守住。

**AI（`src/ai`）**
跑在 Web Worker 里，不阻塞主线程。棋型识别（窗口枚举，**能看见隔子型**）、候选点生成、Negamax + Alpha-Beta + 迭代加深、Zobrist 置换表、杀手着法、算杀搜索（连续冲四）、时间预算与超时回退；叶子评估走**与全盘评估逐位一致的增量实现**。每个请求绑定棋局版本，过期响应一律丢弃。

**AI 提示**
用一段固定短预算单独算一遍，给出至多三个推荐着法与紧急程度，棋盘上用 1/2/3 标出。唯一必防只列该点，多处必防会说明「无法全堵」；直接成五与「有必胜路线」分开显示。提示走只分析请求：与 AI 正式走子共用引擎但互不挤占预算，**只写提示状态、绝不落子**。结论的来历如实标出（搜满档位深度 / 限时内取已搜完的层 / 一步贪心兜底），不把猜测说成结论。

![AI 提示](docs/screenshots/phase2-hint.png)

**互动教学与残局（`src/learn`）**
8 节课从规则讲到做杀，每节「讲解（带棋盘图解与可逐步播放的演示）→ 一道练习」。15 道残局题分六类（一步获胜 / 挡住直接胜着 / 构造活四 / 双重威胁 / 连续冲四 / 强制获胜路线）。

判定看的是**棋型而不是答案坐标**：题目只声明目标，判定用引擎自己的分析与算杀证明这一手是否达成。多解是自然结果，出题人没有机会把答案写错，提示与判定用的是同一把尺子。走错的子留在盘上圈红、给出算出来的理由，直接点别处换掉；连续冲四的题要一手手走到五子；另有三级渐进提示。

![练习反馈](docs/screenshots/phase3-practice-bad.png)

**复盘（`src/features/review`）**
每局结束自动存入棋谱库（本机 IndexedDB），列表里每一局带一张终局缩略盘，可逐手回放（手数像印刷棋谱那样印在棋子上、自动播放）并让引擎逐手分析：分差、与引擎首选是否一致、几处最大亏损。结论区注明引擎版本、档位与预算。复盘页还提供**导出/导入**：单盘、全部棋谱或完整备份（棋谱 + 进度 + 偏好 + 可选会话 + 自定义局面），导入严格校验、只合并不删除。

**局面研究**
从复盘页进入：自由摆放黑白、擦除、设置下一手、撤销/重做、从合法棋谱载入某一手、保存/重开；保存后显示最近保存时间并可删除，旧记录不会伪造时间。自由摆盘与「来自棋谱的已知手顺」明确区分。AI 可选五档难度（预算随档位变化），只对静态可搜索的局面做只读分析，显示候选、深度、节点、耗时与可靠度；编辑或切档位后旧结果自动失效。

![复盘分析](docs/screenshots/phase4-analysis.png)

**键盘与无障碍**
棋盘是一张 ARIA grid：单一 Tab 停靠点、方向键移动焦点、`Enter` / `空格` 落子，每格的可读名带坐标与状态；对战页里焦点在棋盘上时，`H` 求提示、`U` 悔棋（按住不连发，带修饰键或输入法组合中不触发）。焦点环只在键盘聚焦时画，鼠标点一下落子后不会留在那颗子上。对局状态变化由棋盘播报区这一处 `aria-live` 播报（「AI 正在思考」「最后一手在 H8」……）；例外见 [DESIGN.md](DESIGN.md) §1.2。落子、面板与「思考中」的转圈在系统要求减少动态时自动关闭。见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

**错误边界与存档**
顶层错误边界兜住渲染异常，给一个说明与「重新加载」而不是白屏。每步尝试自动存档，刷新时从最近一次成功写入的存档恢复；轮到 AI 时会继续应手。存储不可用时，未保存的内容可能在刷新或关页后丢失。

![桌面端深色主题](docs/screenshots/desktop-dark.png)

## 技术栈

React 19 · TypeScript 6 · Vite 8 · Tailwind CSS 4 · Zustand 5 · Web Worker · IndexedDB · Vitest 5 · Playwright

动效用**纯 CSS**（`@keyframes` + `prefers-reduced-motion` 媒体查询），没有引入动画库——Phase 1 曾装过 `motion` 但全库零引用，属于提前引入，当时即移除；Phase 5 做完动效也没有装回来。

## 部署

纯静态产物，任何静态托管都能放：

```bash
yarn build                 # 产物在 dist/
```

部署到**子路径**时带上 `VITE_BASE`（末尾要有斜杠）：

```bash
VITE_BASE=/gomoku/ yarn build
```

产物的资源路径（含 Worker 的 chunk）都会带上该前缀，可以这样核对：

```bash
grep -o 'src="[^"]*"' dist/index.html          # 应看到 /gomoku/assets/...
grep -o '/gomoku/assets/worker-[^`]*' dist/assets/index-*.js
```

应用**没有后端、没有跨域依赖，也不调用任何第三方接口**：页面加载后只请求同源的
静态资源（HTML / JS / CSS / 图标与 Worker chunk），不发送任何用户数据。静态资源本身
当然要走 HTTP/HTTPS，这不是「零网络请求」——准确说法是**零第三方运行时请求、零数据外发**。

`public/_redirects`、`public/_headers`、`404.html` 是原样复制进产物的，**不会**自动加 `VITE_BASE` 前缀；部署到子路径时要按托管平台自己改。页面地址是路径路由（`/learn/…`、`/review/…`），静态托管只将应用路由改写到入口，不能把不存在的资源或任意未知路径回退成 HTML。细节见 [docs/release/DEPLOYMENT_PLAN.md](docs/release/DEPLOYMENT_PLAN.md)。

## 目录结构

```
src/
├─ core/       纯规则与对局状态机（零 React、零 DOM）
├─ ai/         棋型、评估、搜索与 Worker 适配
├─ learn/      课程与题库：目标判定、求解与提示（纯逻辑）
├─ analysis/   复盘分析：逐手判定与选出最值得讲的一手（纯逻辑）
├─ store/      Zustand 状态（对局 / 设置 / 学习进度 / 导航 / 回放 / 分析 / 局面编辑）
├─ persist/    存档与棋谱（IndexedDB，含降级）
├─ sharing/    分享链接编解码（`link.ts`；入口包只带取 token 的 `token.ts`）
├─ lib/        主题、音效、动效类名、坐标格式化等无状态工具
├─ components/ 展示层（棋盘 / 面板 / 原子组件 / 错误边界）
├─ features/   按功能组织的容器组件（外壳 / 对战 / 教学 / 残局 / 复盘 / 局面研究 / 分享预览）
└─ test/       测试专用夹具（如 `boardFromLines`，只被测试引用）

docs/          架构、规则、AI、路线图、测试报告、使用说明与截图
e2e/           Playwright 端到端测试（桌面 / 移动 / 平板 / 生产构建 / Firefox 与 WebKit）
bench/         引擎基准、渲染探针与棋力评测；`bench/strength/*.test.ts` 纳入 `yarn test`，
               棋谱库小规模探针纳入 `yarn e2e:prod`（不对耗时设阈值）
quality/       防退化闸门的脚本与基线（`yarn gates`、覆盖棘轮、e2e 跳过检查）
```

## 测试与实测

测试条数以[仓库基线](quality/tests.baseline.json)为下限，是否通过请核对[对应提交的 CI](https://github.com/LightYourJourney/gomoku/actions/workflows/quality.yml)。
单测、Chrome 主套件、本地生产冒烟、Firefox / WebKit 专项与全量分别计数，不把重复跑的场景加在一起。
本地生产冒烟还会检查版本标识、分享预览、慢网直达、省流量模式、分块加载失败和棋谱库探针。

关键实现都有反向验证记录（改坏实现确认用例会红），详见 [docs/TEST_REPORT.md](docs/TEST_REPORT.md)。
性能复测：`yarn bench`（引擎）与 `yarn bench:render`（浏览器）。旧版 Phase 07 的 **0.20 ms** 是
派发点击至事件返回的中位数，不是 React 提交或绘制耗时。新版逐手等到目标棋子出现在 DOM 中，
再记录第二项耗时；[测量边界与复测](docs/TEST_REPORT.md#render-probe)中有对照。

## 已知限制

如实列出，不粉饰：

- **无禁手**：自由规则，长连也算胜。不做连珠式的三三 / 四四 / 长连禁手。
- **算杀只用 VCF**：VCT（含活三的算杀）实现与测试都在，但实测代价是 VCF 的 38–520 倍，故默认关闭——这是一处**有意的漏杀**。
- **专家档不保证搜到底**：中盘的宽局面上够不到深度上限 8 层（构造基准最多 6，真实对局的中盘观察到 7）；开局头几手与接近满盘时搜得满。难度来自预算，不是承诺。
- **分析缓存只在复盘页打开期间有效**：缓存随页面的 store 创建，离开即失效；来回翻看同一局会重跑。
- **分析固定用「中级」档 + 每局面 1,000 ms 预算**，结论区标注了这一点；没有「深挖某一手」的入口。
- **满盘和棋的末手不参与分析**：那一手之后已无棋可走，没有可比的首选着法，直接跳过而不是编造结论。
- **Worker 无降级路径**：极老的浏览器不支持 module worker 时无法运行 AI（其余功能不受影响）。
- **基准做断言，但只对余量充足的行**：`yarn bench:check` 断言的是两半——(1) 基线耗时
  ≤ 预算 20% 的行（19 条）的 `depth`/`nodes` 必须与基线**完全相等**，余量不足的 6 条**跳过并打印原因**；
  (2) 与机器速度无关的不变量（棋型判定、VCT 结果、调用次数，共 29 项）。
  耗时列只打印不判定。**为什么这么分**：实测过一次 `hard|开局` 在负载下从「搜完」翻成「超时」——
  按「所有 search 行都断言」会在这台机器上**代码没改就红**；`gated` 由 `bench/baseline.json` 冻结，
  不由当次运行结果决定。

## 文档

- [docs/USAGE.md](docs/USAGE.md) —— 玩法、键位与常见问题
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) —— 分层、数据流与接口契约
- [docs/RULES.md](docs/RULES.md) —— 规则定义与边界情形
- [docs/AI_ENGINE.md](docs/AI_ENGINE.md) —— 引擎原理、难度参数与已知局限
- [docs/data/FILE_FORMAT.md](docs/data/FILE_FORMAT.md) —— 棋谱/备份文件格式与严格校验边界
- [docs/data/BACKUP_RESTORE.md](docs/data/BACKUP_RESTORE.md) —— 导出、导入、合并与失败语义
- [docs/data/SCHEMA_MIGRATION.md](docs/data/SCHEMA_MIGRATION.md) —— 内部版本与迁移规则
- [docs/positions/POSITION_MODEL.md](docs/positions/POSITION_MODEL.md) —— Position 与 Game 的边界、静态分级
- [docs/positions/EDITOR_DESIGN.md](docs/positions/EDITOR_DESIGN.md) —— 编辑器工具、撤销重做、布局与无障碍
- [docs/variations/BRANCH_MODEL.md](docs/variations/BRANCH_MODEL.md) —— 棋谱探索分支的数据模型与边界
- [docs/variations/STATE_TRANSITION.md](docs/variations/STATE_TRANSITION.md) —— 从回放到分支对局的状态迁移
- [docs/variations/PHASE_11C.md](docs/variations/PHASE_11C.md) —— Phase 11C 实现、测试与已知限制
- [docs/sharing/LINK_FORMAT.md](docs/sharing/LINK_FORMAT.md) —— 分享链接编码与校验
- [docs/sharing/SECURITY_MODEL.md](docs/sharing/SECURITY_MODEL.md) —— 分享链接安全边界
- [docs/sharing/PHASE_11D.md](docs/sharing/PHASE_11D.md) —— Phase 11D 实现、测试与已知限制
- [docs/audit/PHASE_11E_AUDIT.md](docs/audit/PHASE_11E_AUDIT.md) —— Phase 11A–11D 独立审计、P1 修复与 RC 判断
- [docs/release/PHASE_11_RELEASE_REVIEW.md](docs/release/PHASE_11_RELEASE_REVIEW.md) —— Phase 11 发布评审：RC 通过，0.5.0 已发布
- [docs/ROADMAP.md](docs/ROADMAP.md) —— 各阶段与各次发布的进度、长期待办
- [docs/TEST_REPORT.md](docs/TEST_REPORT.md) —— 测试覆盖、浏览器验证与性能实测
- [docs/release/RELEASE_READINESS.md](docs/release/RELEASE_READINESS.md) —— 发布就绪评估（分级结论、门禁读数、未验证项）
- [docs/release/DEPLOYMENT_PLAN.md](docs/release/DEPLOYMENT_PLAN.md) —— 托管平台对比与部署步骤
- [docs/release/ROLLBACK_PLAN.md](docs/release/ROLLBACK_PLAN.md) —— 回滚路径、数据影响与演练
- [docs/release/RELEASE_CHECKLIST.md](docs/release/RELEASE_CHECKLIST.md) —— 发布前 / staging / 公开发布清单
- [docs/release/DEPLOYMENT_RECORD.md](docs/release/DEPLOYMENT_RECORD.md) —— 已发生的部署（含 0.5.0 与热修）：版本、地址、验收读数、回滚与更新流程
- [docs/release/RELEASE_NOTES_0.15.0.md](docs/release/RELEASE_NOTES_0.15.0.md) —— `0.15.0` 发布说明（当前线上版本；其余各版在 `docs/release/` 下按版本号命名）
- [docs/release/RELEASE_NOTES_0.4.0.md](docs/release/RELEASE_NOTES_0.4.0.md) —— `0.4.0` 局面研究发布说明
- [docs/release/RELEASE_NOTES_0.6.0.md](docs/release/RELEASE_NOTES_0.6.0.md) —— `0.6.0` 数据格式与可靠性发布说明
- [docs/release/RELEASE_NOTES_0.5.0.md](docs/release/RELEASE_NOTES_0.5.0.md) —— `0.5.0` 分支/分享发布说明
- [docs/release/RELEASE_NOTES_0.3.0.md](docs/release/RELEASE_NOTES_0.3.0.md) —— `0.3.0` 数据备份/导入导出发布说明
- [docs/release/RELEASE_NOTES_0.2.0.md](docs/release/RELEASE_NOTES_0.2.0.md) —— `0.2.0` AI 引擎性能版发布说明（历史）
- [docs/ai-research/BENCHMARK_PROTOCOL.md](docs/ai-research/BENCHMARK_PROTOCOL.md) —— 棋力评测协议：两种模式、局面库、赛制与统计
- [docs/ai-research/BASELINE_STRENGTH.md](docs/ai-research/BASELINE_STRENGTH.md) —— 基线测量与它的局限
- [docs/ai-research/PHASE_10A.md](docs/ai-research/PHASE_10A.md) —— 评测基础设施的阶段报告
- [AGENTS.md](AGENTS.md) —— 参与开发前的约定
- [docs/HISTORY_REWRITE.md](docs/HISTORY_REWRITE.md) —— 2026-10-21 的历史重写说明（旧提交哈希不再可解析）

## 移动端

![移动端](docs/screenshots/mobile-light.png)

## License

[MIT](LICENSE) © 2026 Yanjin Li
