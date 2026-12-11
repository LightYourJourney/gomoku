# AGENTS.md

Gomoku Lab 的开发约定。通用工程原则（想清楚再写、保持简单、最小改动、目标驱动）见上层 `~/AGENTS.md`，这里只写本项目特有的部分。

## 动手之前

1. 确认当前处于哪个阶段（见 `docs/ROADMAP.md`），一次只推进一个阶段，做完一个验收一个。
2. 改规则或引擎之前先读 `docs/RULES.md` 与 `docs/AI_ENGINE.md`，那里写明了已定的语义与已知局限。
3. 接口契约在 `docs/ARCHITECTURE.md`。要改分层或数据流，先改文档再改代码。

## 硬性约束

- **不使用 `enum`**。`tsconfig.app.json` 开了 `erasableSyntaxOnly`，一律用 `as const` 对象加联合类型。
- **`core` / `ai` / `analysis` / `learn` 的算法部分不得引入 React、DOM、Zustand、localStorage、IndexedDB、Worker**。引擎逻辑本身（`patterns` / `evaluate` / `candidates` / `difficulty` / `search`）与全部 `core` 模块必须是能脱离浏览器直接单测的纯逻辑。
  - `learn/` 是教学内容层：`types.ts` / `verify.ts` / `hints.ts` / `lessons.ts` / `puzzles.ts` / `positions.ts` / `shape-labels.ts` 全是纯逻辑，依赖方向 `features → learn → ai → core` 单向，**不得被 `ai`/`core` 反向依赖**。`store` 不依赖 `learn`、`features`、`components`；它从 `core` / `persist` / `ai` / `analysis` / `lib` 取纯逻辑（`settingsStore` 用 `lib/theme`、`analysisStore` 用 `analysis` 是不碰 DOM 的纯模块；`lib/theme` 里的 `applyTheme` 会写 `document.documentElement`，不算纯模块）。棋盘的字符画解析器住在 `lib/board-lines.ts`（内容与测试共用）。
  - **这些方向由 `yarn check:layers` 机器守**（在 `yarn gates` 里）：跨层 import 必须在允许表内，`core` / `ai` / `analysis` / `learn` 直接或间接都不得引入 React / Zustand。允许表在 `quality/layers.mjs`；改它就是改分层，先改 `docs/ARCHITECTURE.md`。纯逻辑层与 Worker 外壳的「暗门」写法它也按 AST 判红（裁定 30）：`Reflect`、以字符串提浏览器全局或 Function 构造器的名字（含 `'a' + 'b'` 拼接、`join`、`fromCharCode` 折叠后）、方括号里运行期拼出的键、Worker 外壳里 `self as unknown as WorkerScope` 之外的 `self` / 类型断言 / `any`；把名字藏进远处的数据再拼之类的混淆仍靠审查。它只看 import；DOM 全局由两道守：**类型级**是 `tsconfig.pure.json`（`yarn typecheck` 的一部分）——`core` / `ai` / `learn` / `analysis` 的生产文件在不含 DOM / WebWorker 类型库的配置下编译，`top`、`parent`、`addEventListener`、`new Blob()` 这类名单列不全的写法也直接报类型错（2026-11-26 起）；**名单**是 `yarn lint`——`.oxlintrc.json` 在同四层上开了 `no-restricted-globals`（裁定 23）。另有两道防止前两道被绕开（2026-11-27 起）：**类型压制**是 `yarn check:suppressions`——纯逻辑层任何 `@ts-nocheck` / `@ts-ignore` / `@ts-expect-error` / 三斜线 reference 都红（`@ts-nocheck` 在 `src` 全范围禁），否则一行注释就能让类型级检查对一个文件失效；**依赖解析**是 `check:layers` 的一部分——动态 `import()` 与 `@testing-library` / `vitest` / `jsdom` 等测试库都按普通 import 算，非字面量动态 import 在纯逻辑层直接红。2026-11-30 又堵了五种绕过：`check:suppressions` 按 `tsconfig.pure.json` 建类型检查程序，查程序里 `src/` 下的**全部**文件（含被纯逻辑层 import 进来的 `src/lib` 文件），三斜线指令按 AST 判（前面有注释也躲不掉）；纯逻辑层目录下不许有 `.d.ts`，生产文件里不许 `declare global` 或顶层 `declare const / function / …`（给类型检查器补一个全局名字就能把 DOM 请回来）；`src/` 下不许有 `.mts` / `.cts` / `.js` 系文件；`check:layers` 在纯逻辑层禁 `import.meta`、裸 `require`、`createRequire`，全仓禁 `import.meta.glob`；lint 加 `no-new-func`。2026-12-01 再堵三种：`check:layers` 判红生产文件引入测试代码（`*.test.*`、`src/test/`——测试文件不进依赖图也不受检查，伪装成测试就能运送任何东西）；纯逻辑层 lint 禁 `Function` 全局与 `.constructor`；Worker 外壳禁经 `self` / `top` / `parent` 取存储与网络。这些只放开下面两个 Worker 外壳与测试文件。2026-12-08 再堵两种：`check:suppressions` 在 `src` 非测试代码（含两个外壳）判红 `oxlint-disable` / `eslint-disable`（一行注释就能让 lint 那一道失效）；`check:layers` 在纯逻辑层与外壳判红把 `Function` 当值用（`new Function` / `Function(…)` / 起别名）。
  - **例外**：`ai/worker.ts` 与 `ai/browserEngine.ts`。前者是 Worker 的入口，后者负责创建 Worker——只有这两个文件允许触碰 Worker，且只做消息收发，不含任何搜索逻辑。`ai/engine.ts` 与 `ai/lanes.ts` 虽然也住在 `ai/` 下，但它们连 Worker 都不碰（发送 / 中止函数、新建 Worker 的 `spawn` 都是注入进来的），仍是可单测的纯状态机。
- **时钟一律可注入。** `Date.now()` 的**调用**只允许出现在 `ai/search.ts` 的时间预算里，
  且超时行为必须仍然可以通过 `budgetMs` 参数在测试里强制触发——不要把它改成不可覆盖的常量。
  别处需要时钟就走**参数注入**：`ai/threat.ts` / `ai/search.ts` / `learn/verify.ts` / `learn/hints.ts`
  的签名都是 `now: () => number`，调用方把 `Date.now` 传进去（判题见 `features/learn/PracticeBoard.tsx`，求解见 `features/learn/solutionCache.ts`，
  棋谱的入库时间见 `store/useGameStore.ts` 传给 `saveGameReplacing` 的 `now`），
  测试里换成假时钟。**不要在函数体内直接写 `Date.now()`**——那样时间就固定不住了。
  （这条原先写的是「只允许出现在 `ai/search.ts`」，比事实更绝对：注入式的用法一直存在。）
- **`core` 是对局状态的唯一真相**。棋盘与手顺都由 `replay()` 从手顺重建，不要写增量维护的旁路。
- **状态不可变**。`applyMove` / `undo` / `resign` 返回新对象，不原地修改。
- **AI 请求必须绑定 `requestId` 与 `gameVersion`**，两道闸门都过才允许落子。任何新增的「可能改变棋局」的异步路径都要走同样的校验。
- **教学题的答案是算出来的，不许写死坐标**。题目只声明局面与目标谓词（`PuzzleGoal`），判定走 `learn/verify.ts` 的 `judgeMove`。新增或修改题目之后必须让 `learn/content.test.ts` 全绿——它逐个跑求解器，无解、开局已分胜负、手数奇偶对不上都会在那里被点名。
- **`forcedWin` 类目标必须在落子前的盘面上判**（`isForcedWinStart`）。拿落子后的盘面调 `findForcedWin` 等于白送攻方一手，会把输棋判成赢棋。
- **提示请求是只读的**。`purpose: 'hint'` 的响应只允许写提示状态，**不许调用 `applyMove`**；局面一变就要整体清空提示。提示与落子请求分别记录在 `pendingHintRequestId` / `pendingRequestId` 上，互不挤占，但**共用同一个只增不减的请求号计数器**——分成两个计数器迟早会撞号，撞号意味着迟到的提示响应会去兑现落子请求。
- **界面文案一律简体中文。**
- **包管理器固定 yarn。**

## 测试

- 新增或修改 `core` / `ai` / `store` / `persist` 的行为，必须先写失败测试。这些层全是纯函数或可注入依赖的，没有理由不做 TDD。
- 组件测试用 Testing Library，断言用户能看到的东西（`data-testid`、可访问角色、文本），不要断言内部 state。
- **命中区、布局、滚动这类只在真实浏览器里成立的约束，单元测试抓不到**（jsdom 不做命中测试）。改了棋盘命中区或响应式布局，必须补一条 Playwright 用例并在真实浏览器里复核。
- **布局预算有量化判据**（`e2e/layout.spec.ts`）：**e2e 覆盖的常规视口下**棋盘
  ≥ **320px** 且为正方形（任务书六档各一条）；**在 `height: 900`、宽度 ≥1024 时**
  棋盘 ≥ **620px**（低高度窗口里棋盘受高度约束，1024×768 实测 597px，仍远高于
  320 底线）；两栏/三栏下棋盘与侧栏互不压盖、状态条与工具栏互不相交。
  **高度极小的横屏窗口棋盘会低于 320**：`320 + 顶栏 + 工具栏` 物理上放不下。
  第五轮起对战页在「横屏、高 ≤ 480、宽 < 1024」改成并排（`phone-landscape`），900×480 / 915×412 已过 320，
  只剩视口高不到约 406 的横屏（863×360 → 276px、844×390 → 306px）与课程 / 残局 / 回放页（没有并排这一档）仍低于 320。**这一档不是合规、也不是项目约定**——它没有「≥320」的合规断言
  （只有一条 ≥200 的边界断言：不塌、正方形、工具栏在），属于
  `docs/ui-redesign/KNOWN_ISSUES.md` M-3 记录的规范冲突（§7.5.1 的绝对措辞待调整）。
  改断点、栅格或棋盘容器的高度策略时，这几条断言必须仍然全绿。
- 不允许为了让测试通过而删除有效断言、跳过用例或替换成无意义的 mock。
- **写完一条声称能抓住某个缺陷的用例，就把修复临时撤掉跑一次**，确认它真的会红。这是本项目验证测试本身有鉴别力的固定做法，历史记录见 `docs/TEST_REPORT.md`。
- `yarn bench`（`bench/` 下的**测量脚本**）不属于 `yarn test`：它只输出数字、不做断言，跑一次要一两分钟。**写进文档的每一个性能数字都必须来自它，不许估。**
  例外是 `bench/strength/*.test.ts`——那是**评测器自测**（不是测量本身），已纳入 `yarn test`。评测器算错会得出漂亮的错误结论，这类断言必须每次提交都跑。
- `yarn profile`（`bench/profile/`）是**剖析**入口：V8 采样 + 调用计数，产出的是份额与单价，同样不进 `yarn test`、同样必须真跑。它允许对**测量工具自身**做一致性自检（例如「两条走法必须得到相同的叶子数与分值和」）——那是对工具的自检，不是性能断言。剖析数字必须注明测量时的机器负载；绝对耗时跨运行不可比时以占比与比值为准。
  它还会跑旧版 vs 新版的**固定深度 A/B**（`upgrade.ab.profile.ts`）：两边都必须走打包管线，**轮数必须是偶数**（严格交替下两边当「先跑」的次数才相等）。协议与噪声底见 `docs/ai-research/SEARCH_OPTIMIZATION.md` §1。
- `yarn tactics`（`bench/strength/tactics.run.ts`）对五档跑标准战术局面。**判据只能来自 `core/rules` 与 `proof.ts` 的独立证明器，不得拿搜索引擎的分数当正确答案**；必败局面只记录、不计入通过率。它的自测在 `bench/strength/proof.test.ts`，纳入 `yarn test`。

## 提交前

```bash
yarn lint && yarn typecheck && yarn test && yarn build && yarn e2e
```

五条全绿才算完成。改了棋盘交互或布局，再加一次真实浏览器目视复核。

### 两道闸门，各管各的

| | 跑什么 | 什么时候跑 | 挡不住什么 |
| --- | --- | --- | --- |
| **快档** | `lint` / `typecheck` / `test` / `build` / `yarn gates`（八道防退化闸门，最后一道 `check:baseline` 逐提交查自上个发布标签以来基线有没有被调低） | **本地 `git push` 自动拦**（`.githooks/pre-push`，热跑 30–45 秒，看机器负载）+ CI 的 `fast` job | e2e、探针、基准 |
| **全档** | 上面 + `e2e` + `e2e:prod` + `e2e:browsers` + `e2e:browsers:full` + `check:e2e-skips` + 探针 + 覆盖棘轮 + `bench:check` | 只有 CI（`.github/workflows/quality.yml`） | — |

**「本地绿了、推得出去」不等于「安全网没缩水」**：快档不含 e2e 与探针，
而「某颗控件从所有扫描里消失」这类退化（Phase 02 真发生过一次）**只有探针 + 覆盖棘轮抓得到**。
所以改了界面结构、布局或扫描范围之后，要等 CI 的全档绿，不能本地绿了就放心。

**绕过与调松都是违规，不是选项**：`git push --no-verify` 是明确接受的逃生门（代价自负），
但**闸门自己的那几份文件**是 **review 必看项**：**`quality/` 整目录**、**`bench/gate.mjs`**、
**`package.json` 的 `scripts`**（从 `gates` 串里删掉一道没人会发现）、**`vite.config.ts` 的 `test` 段**
（`include` 缩小，用例就悄悄不跑了），以及 `knip.jsonc` / `.jscpd.json` /
`bench/baseline.json` / `quality/*.baseline.json` / `quality/bundle-budget.mjs`（阈值写在脚本里）/ `quality/layers.mjs`（允许表写在脚本里）/ `quality/e2e-skips.mjs`（运行期跳过与 flaky 判据写在脚本里）/ `quality/no-ts-suppressions.mjs`（类型压制、声明补名与 lint 禁用注释的判据）/ `quality/baseline-guard.mjs`（基线放宽与 `[baseline-down]` 放行判据）/ `quality/tests.ratchet.mjs` 与 `quality/coverage.ratchet.mjs`（两个棘轮）/ `quality/lib.mjs`（它们共用的读文件与形状校验）/ `tsconfig.pure.json` / `.oxlintrc.json` / `playwright*.config.ts`（加 `retries` 会让重试才过的用例混过去——`check:e2e-skips` 对 flaky 判红，别去掉）/ `.githooks/`，
以及 **`.github/workflows/quality.yml`**——最后这个是决定「闸门跑不跑」的总开关
（一个 `continue-on-error` 就能让它变成只打印不判红）。
工具坏了或环境变了，正确动作是**更新钉住的版本并说明**，不是放宽配置。

阶段收尾（以及任何改了构建配置、Worker 或资源路径的改动）再加一条：

```bash
yarn e2e:prod
```

它自带一次 `yarn build`，跑在 `dist` 产物上（独立端口与配置，见
`playwright.prod.config.ts`）——Worker 的 module 路径、CSS 打包、代码分割
在构建之后与 dev 下并不一样，只有这条通道能发现差异。

改了编辑器交互、音频或 Worker 相关行为时，再跑：

```bash
yarn playwright install firefox webkit   # 首次
yarn e2e:browsers
```

它用 Playwright 自带 Firefox/WebKit 跑编辑器主路径（配置见
`playwright.browsers.config.ts`），CI 的 `browsers` job 会守这条线。

## 文档同步

以下改动必须同步更新文档，否则视为未完成：

| 改动 | 要更新的文档 |
| --- | --- |
| 规则语义、坐标约定、状态机 | `docs/RULES.md` |
| 分层、接口契约、数据流、渲染方案 | `docs/ARCHITECTURE.md` |
| 搜索算法、评估、难度参数、引擎局限 | `docs/AI_ENGINE.md` |
| 阶段进度 | `docs/ROADMAP.md` |
| 测试结果、浏览器验证、发现的问题 | `docs/TEST_REPORT.md` |
| 教学内容、题库、判定与提示模型 | `docs/ARCHITECTURE.md` 的「教学内容的判定模型」一节 |

## 不要做的事

- 不要为了抽象而抽象。没有第二个棋类，就不要写「通用棋类框架」。
- 不要提前构建当前阶段用不到的能力。
- 不要把未经搜索验证的随机着法包装成高难度 AI。难度必须来自真实的参数与算法差异，否则如实标注为未开放。
- 不要用固定阈值把每一手都断言成「最佳 / 好棋 / 失误」。分析结论必须注明引擎、预算与局限。
- 不要在棋盘上用 emoji 或临时占位图形充当最终视觉。
