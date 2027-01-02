# 架构

## 分层

```
components / features   ← 展示层，只做渲染与事件转发
        ↓
      store             ← Zustand：对局状态、设置、AI 请求编排、回放与分析管线
      ↙   ↘
analysis   learn        ← 分析结论与教学内容（两条互不依赖的纯逻辑支线）
      ↘   ↙
   ai  →  core          ← 引擎与纯规则
        ↓
     browser APIs       ← Worker / localStorage / IndexedDB / WebAudio
```

**依赖方向严格单向**（箭头读作「依赖」）：`features` 依赖 `components` 与 `store`，`components` 不依赖 `features` / `store`；`store` 向下依赖 `analysis` / `ai` / `core` / `persist` / `lib`；`sharing → core` + `persist`（分享内容复用 `persist/transfer` 的文件格式与校验器，另从 `persist/gameRecords` 取 `GameRecord` 类型；不反向依赖 features/store）；`analysis → ai → core`，`learn → ai → core`，两条支线互不依赖。`core` 不依赖任何其他层，也不碰 React、DOM、时间与随机数。这条约束让规则与引擎可以脱离浏览器直接单测。

由 `yarn check:layers`（`quality/layers.mjs`，在 `yarn gates` 里）机器守。允许表（键可以依赖值里的层；同层随意；`App.tsx` / `main.tsx` 是组装点，可以依赖一切）：

| 层 | 可以依赖 |
| --- | --- |
| `core` | — |
| `ai` | `core` |
| `analysis` | `core`、`ai` |
| `learn` | `core`、`ai`、`lib` |
| `lib` | `core`、`ai` |
| `persist` | `core`、`ai`、`lib` |
| `sharing` | `core`、`persist/transfer`；`persist/gameRecords` 只许 `import type`（`import { type X }` 在 `verbatimModuleSyntax` 下仍会加载模块，不算） |
| `store` | `core`、`ai`、`analysis`、`persist`、`lib` |
| `components` | `core`、`ai`、`learn`、`lib` |
| `features` | 以上全部 |

依赖解析按 TypeScript AST 做，**动态 `import()` 也算 import**。同一份 AST 还查纯逻辑层与 Worker 外壳的「暗门」写法（`Reflect`、以字符串提敏感名字、方括号里运行期拼出的键、Worker 外壳多余的 `self` / 断言 / `any`，裁定 30），以及生产文件引入测试代码（含 `.test.js` 写法）：字面量按其路径过允许表，非字面量在纯逻辑层直接失败；测试与渲染库（`@testing-library/*`、`vitest`、`jsdom`、`fake-indexeddb`）只在纯逻辑四层（`core` / `ai` / `analysis` / `learn`）的生产文件上判红：直接或间接引入都不行，测试文件与 `src/test/` 不进依赖图。纯逻辑层的类型检查另有一道防绕：`check:suppressions` 按 `tsconfig.pure.json` 建类型检查程序，扫程序里 `src/` 下全部文件（含被 import 进来的非纯文件）的 `@ts-nocheck` / `@ts-ignore` / `@ts-expect-error` / 三斜线 reference，并禁纯逻辑层的 `.d.ts`、`declare global` 与顶层环境声明；`@ts-nocheck` 与 `.mts` / `.cts` / `.js` 系文件在 `src` 全范围禁。`check:layers` 另在纯逻辑层禁 `import.meta`（两个 Worker 外壳除外）、裸 `require`、`createRequire`，全仓禁 `import.meta.glob`——它们都能绕开 import 图把别的层拉进来。正因为测试文件不进依赖图、也不受 lint 与类型压制检查，**生产文件引入测试代码**（`*.test.*` 或 `src/test/` 下的文件，静态、再导出、字面量动态 import 都算）一律判红：否则一个伪装成测试的文件能把任何东西运进纯逻辑层（2026-12-01）。lint 侧，纯逻辑层另禁 `Function` 全局与 `.constructor`（`[].constructor.constructor` 就是 Function 构造器）；两个 Worker 外壳禁经 `self` / `top` / `parent` 一类取存储与网络。

另一条：`core` / `ai` / `analysis` / `learn` 的生产文件**直接或间接**都不得引入 React / Zustand（`learn → lib` 合法，但 `lib` 里有 React hook）。
下层要用的领域概念住在下层：`GameMode` 在 `core/types`、`moverAt` 在 `core/game`、`AiInfo` 在 `ai/types`、
`HINT_BUDGET_MS` 与 `DIFFICULTY_FEEL`（每档的「大致感觉」一句话，第七轮从 `SettingsPanel` 搬来，设置面板与对战页空盘的「本局」共用）在 `ai/difficulty`、`RecordSaveState` 在 `lib/record-save`；`StatusPill` 的 props 契约
（`GameStatusDescriptor`）跟组件住，由 `features/battle/status.ts` 推导。

## 各层职责

**`core/`** —— 纯逻辑。
`types.ts` 常量与类型；`board.ts` 索引换算、边界、读格；`rules.ts` 胜负判定与落子合法性；`game.ts` 对局状态机；`branch.ts` 从合法前缀校验并重建探索分支局面；`position.ts` 局面编辑器用的棋盘快照（`Position` 不是 `GameState`：没有手顺与胜负派生）、全盘五连扫描与静态合法性检查（`analyzePosition`），契约见 [`positions/POSITION_MODEL.md`](positions/POSITION_MODEL.md)。全部是不可变纯函数。

**`ai/`** —— 引擎。
`patterns.ts` 单点棋型分析（窗口枚举，含隔子型）；`evaluate.ts` 整盘线段评估；`incrementalEvaluate.ts` 与棋盘同步的增量评估（搜索叶子取分用）；`candidates.ts` 候选点生成；`difficulty.ts` 五档参数表（与每档的显示名 `DIFFICULTY_LABELS`、一句话感觉 `DIFFICULTY_FEEL`）；`transposition.ts` Zobrist 置换表；`threat.ts` 算杀搜索（VCF / VCT）；`search.ts` 搜索主体。`worker.ts` 是 Worker 外壳，`engine.ts` 是主线程侧的请求分发与取消，`lanes.ts` 是两条车道（落子一个 Worker、提示与分析另一个，模块加载时都不建；只读 Worker 首次请求时才建，落子 Worker 由 `main.tsx` 在应用挂载后预热（`warmUp`，免得第一手等 Worker 下载与启动；预热失败不影响挂载，正式请求再建、照常报错）；Worker 由调用方注入，自己不碰），`browserEngine.ts` 只负责新建 Worker 并把它交给车道。

`search.ts` 内部分成两层，这个分工是刻意的：

- `chooseMove(request)` 是**协议层**——把难度换算成搜索选项、负责 `elapsedMs` 计时。
- `searchBoard(board, player, options, now)` 是**主体层**——不读时钟（`now` 注入）、不改传入的棋盘。

`searchBoard` 每次会建一个 `IncrementalEvaluator`（棋盘副本 + 72 条线分），
`negamax` / `searchRoot` 的每一次落子与撤销都与棋盘的写操作**紧邻成对**：
`board[i] = player` → `place(i, player)`，递归返回 → `undo()` → `board[i] = 0`。
叶子取分走 `score(player)`，与 `evaluateBoard(board, player)` 逐位相等
（`incrementalEvaluate.test.ts` 与 `search.equivalence.test.ts` 钉住）。
**新增棋盘写操作时必须同时补上 `place` / `undo`**，否则叶子分数会偏离当前局面。

分开是为了可测：注入时钟让超时行为可以确定性复现，不必依赖真实时间，也不会因机器快慢而 flaky。

`threat.ts` 与 `searchBoard` 同样遵守「不改传入的棋盘」这条硬约定（内部先 `slice()` 一份）。

热路径（`patterns.ts` 的 `buildLine` / `scanDirection`）只**展开** `board.ts` 的边界判断，索引仍走 `idx`：
这两个函数在剖析里合计占 15% 的自耗时（`yarn profile` 的历史读数），而调用点逐候选、逐方向、逐格重复同一套判断。
`board.ts` 仍是这些换算的**语义定义**；展开版本的等价性写在那两个函数的注释里，
并由 `patterns.test.ts` 的随机差分（含界外落点）钉住。

**`bench/`** —— 基准脚本，跑出文档里的全部性能数字（`yarn bench`，独立于 `yarn test`）。它**不参与应用分层**，但会直接依赖 `ai/` 层（搜索、评估、棋型、难度参数），所以 `ai` 改接口时它要跟着改。

**`learn/`** —— 教学内容。
`types.ts` 课程与题目的数据形状；`verify.ts` 判定一手棋有没有达成目标；`hints.ts` 求解与三级提示；`lessons.ts` / `puzzles.ts` 是内容本身；`positions.ts` 是被多处内容共用的局面常量（字符画写法见 `lib/board-lines.ts`）。依赖方向 `features → learn → ai → core`，单向；`learn` 不得被 `ai`/`core` 反向依赖。
**`store` 与 `learn` 之间没有依赖**（`src/store/` 只 import `core` / `persist` / `ai` / `analysis` / `lib`）——
原先这里写成 `features → store → learn → ai → core` 一条链，把两者串了起来，实际是两条并行的支线。

**共用局面为什么值得单独抽一个文件**：同一个局面会被讲解、练习和题库一起引用（`FOUR_THREE` 就被 5 处用），抄几遍的话改一处必漏几处。但它同时是个陷阱——**两道题共用同一块盘面时，题面很容易照着「我以为的差别」写，而盘面其实一模一样**。第四轮审查抓到过一次，见 `docs/TEST_REPORT.md` 的「二之六」。抽常量之后仍要逐题核对题面描述与盘面是否相符。

**`analysis/`** —— 复盘的纯逻辑。
`analyze.ts` 定义单手结论（`MoveVerdict`：同视界分差（不可比时为空）+ 引擎出处，含引擎首选的 `reason`）、分差口径 `horizonLoss`、结论文案与缓存键。口径的理由与实测见 `AI_ENGINE.md` 的「复盘分差的口径」。**只做纯函数，不发请求**——请求编排在 store 层。结论里没有「最佳 / 失误」这类固定档位：把连续的分差压进几个标签等于替玩家下结论，而且阈值一拍脑袋就会把「稍有出入」说成「失误」。

**`store/`** —— 状态编排。
`gameStore.ts` 是对局与 AI 请求的状态机（工厂函数 `createGameStore(engine)`，可注入假引擎测试；第九轮的选项 `replyPauseMs` 是 AI 落子前至少停多久，默认 0，只有 `useGameStore` 传真值）；`useGameStore.ts` 组装真实引擎与存档，是应用唯一的单例入口；`learnStore.ts` 是学习进度（工厂函数 `createLearnStore(storage)`，可注入假存储测试；`progress.lastView` / `lastVisited` 两个位置字段由导航 store 写）；写入走串行 latest-wins 队列，`flush()` 只等队列排空，**不承诺已落盘**；`currentProgress()` 先 flush、读库，返回时重新取内存进度，两处完成项取并集；备份严格写入期间内存若有新变化，再合并并补写——备份导出与导入合并都用它，否则库里的旧值会少掉刚完成的那一项、或在合并时盖掉它；`navigationStore.ts` 是应用内导航：位置以地址为准（路径路由，地址规则是 `lib/routes.ts` 的两个纯函数），切页面、进出子页面 `pushState`，`popstate` 时从地址读；用 `replaceState` 换掉当前这条历史时（冷启动恢复、认不出的子地址回列表、棋谱旧号改道）**保留 hash**——分享链接就是 `/#share=…`，换没了地址栏里的链接就丢了，尚未派发的 `hashchange` 读到的也是空 hash；推入新位置不带旧 hash；点顶栏进教学 / 残局时展开上次那节、冷启动打开裸的根地址且用户未选择或操作对战时回到上次那一页，都在这里做（裁定 17）；位置字段按是否主动修改分别恢复（明确的 `battle`、`null` 不算未修改），落盘交给 `learnStore` 的同一条队列；`settingsStore.ts` 是主题、坐标、音效等偏好——进完整备份的是前三项，**只存本机、不进备份**的另有三项：棋盘材质、落子前确认、对战页新手引导是否看过（`battleIntroSeen`，第六轮；`LocalPreferences` 与 `PreferencesSnapshot` 是两个类型，备份格式只认后者）。`battleIntroSeen` 由 `markBattleIntroSeen()` 置位、幂等，写 localStorage 失败时**不翻转** `persistFailed`（`quietWrite`：用户什么都没改，不该为它弹「设置没能保存」，代价只是下次打开再看一遍引导）；`replayStore.ts` 是回放器（棋谱 + 游标 + 派生局面 + 自动播放 + 播放速度）——**回放位置只有这一个游标**，时间轴、步进按钮、跳到开局/终局、点分析结论跳转全都只经它走，界面上不存在第二份「当前第几手」；`analysisStore.ts` 是分析管线（逐局面排队、请求共享、会话内缓存）；`editorStore.ts` 是局面编辑器的局部快照历史、工具与只读分析状态（`version` 闸门；不碰 gameStore）；`recordNotifier.ts` 是终局入库链（从 `gameStore.ts` 平移出来，阶段 E）：只在「进行中 → 终局」时回调 `onGameEnd`，写入排成串行链、`replacesSeq` 轮到时才读，局号闸门挡住迟到的结果，只写回 `recordSaveState` / `recordedSeq` 两个字段；`SeqHolder` 按局隔离（每局一个持有者），`reset()` 后旧局排队中的写入仍替换旧局自己那条，不会读到被清空的号、也不会顶掉新局的棋谱；`gameStore.ts` 的 `startBranch` 是棋谱探索分支的唯一接管入口——只用合法前缀经 `replay()` 构建，清空旧 AI/提示/保存状态，并在 AI 回合立即续走；`gameStore.resign` **只在 AI 正在思考时才清 `aiInfo`**（第七轮）：那时 `aiInfo` 还是两手之前的，已经对不上现在的棋盘；不在思考时保留——认输不改盘面，AI 最后一手的解释仍对得上（悔棋、开新局照旧清）；`requestCounter.ts` 是**全局唯一**的请求号计数器——对局、提示、分析、编辑器请求共用它。

**`sharing/`** —— 分享协议。`link.ts` 负责版本化外壳、base64url、FNV-1a 完整性校验、严格解码，以及整盘/局面分享内容与 URL 的生成；内容复用 Phase 11A/11B 的文件格式与校验器。`features/sharing/SharePreview.tsx` 负责只读预览与显式导入，`App.tsx` 只识别 `#share=` Fragment（取 token 的 `sharing/token.ts` 无依赖，入口包不必为此带上解码与校验）；它在 `hashchange` 与 `popstate` 两个事件上都从地址重读 token——hash 变了却不来 `hashchange` 的情形是有的（WebKit 的同文档跳转先定性、再异步过导航策略，这期间路径若被「恢复上次那一页」的 `replaceState` 换过，改地址时只派发 `popstate`），同一次跳转两个事件都来时第二次是空操作。离开预览（「返回应用」或后退到普通地址）走 `store/useGameStore.ts` 的 `resumeAfterSharePreview()`：续走 AI，并补上分享通道的恢复（`restore` 的 `resumeAi: false`）为了不在预览里开库而跳过的那次「这局在不在棋谱库」查询。分享链接的路径一律是应用根，不带页面地址。

**`persist/`** —— 存档。
`storage.ts` 负责对局存档的序列化与**结构校验**（localStorage）；`progress.ts` 负责学习进度、`gameRecords.ts` 负责多局棋谱（两者都在 IndexedDB）——它的 `list()` **从不上抛**（每一步失败都落内存兜底），所以把「读不出来」的几种情形**分开报**：`degraded`（列表里含只在本次会话里的记录，或整份列表来自内存兜底）、`libraryUnreadable`（库本身读不出来，列表**只有**本次会话里的记录——这时「空列表」不等于「库是空的」，导出据此如实说明）与 `skipped`（库里读到了但没通过校验；只数库里的，不被并进列表的内存记录抵消）。界面靠这几个信号如实说明，不会把它们一起说成「你还没下过棋」。棋谱的写入有两条：`put` 只写；`putReplacing` 在**一个读写事务**里找旧条（号，或内容身份）→ 写新 → 删旧，终局入库（`saveGameReplacing`）走它，「同一局只留一条」不再靠多个事务加补偿。`delete` 返回 `{ persisted }`——库打不开时只删得了内存兜底里的那份，界面据此不说「已删除」。降级内存兜底的棋谱号从 1,000,000,000,000（`FALLBACK_SEQ_BASE`）起，**每个兜底实例再占一个独立号段**（`FALLBACK_SEQ_STRIDE`，同一会话多次降级不撞号），`get` / `delete` / `putReplacing` 按号段路由，避免与库里自增号撞车、按号删掉库里另一局真实棋谱。库恢复后 `list()` 把内存里的记录补写进库：**一笔事务**里按内容身份去重、写新，并删掉它们各自要替换的旧条（`pendingTargets`：保留「替换谁」与是否独立成条，内存里再终局时一并传给新号）；补写后「兜底号 → 库号」记在 `drainedSeqs`，入库链与界面手里的旧号照样找得到那一条。要删的旧条在写之前一次定好、不再参与查重，同一批里的普通记录按内容合并。`allowContentMatch: false` 限制按号替换时的选旧规则，不改变普通记录补写时的合并；没有旧号且禁止匹配的新记录、标为 `independent` 的探索分支不参与合并，哪怕与来源或其他分支手顺相同也只按显式编号替换；补写失败时同样单独列出。补写同一时刻只跑一趟（并发的 `list()` 复用），按号读改删的调用先等在飞的补写落定再改道——补写拿的是快照、成功后整份丢弃，途中写进内存的会跟着丢。补写没完成时列表 = 库里的 + 仍在内存里的。可选字段 `createdAt`（下完的时间，时钟由 `useGameStore` 注入）不递增 `schemaVersion`，缺失读成 null；`schema.ts` 是**库名、版本与建表的唯一出处**——两个模块共用一个库，各写一份版本号的话，先打开的那个只建自己的表，另一个同版本打开不触发升级、表不存在，事务失败后被内存兜底吞掉，症状是「界面说已保存、刷新就没了」。两处同一条口径：任何一处不符合预期都当作没有数据，宁可重来也不把半成品灌进状态机。

**复盘入口与编号**：`get` 通过旧号读到新编号时，`ReviewScreen` 以 `replace` 纠正当前地址，不额外插入历史。`GameLibrary` 移除条目后把编号交给 `useGameStore` 的装配层；按 `drainedSeqs` 解析后的编号与当前终局相同时，清掉复盘入口，不更新其他局或正在保存的状态。会话里的分支来源号只说明原库编号，不是本机链接。备份和分享保存局面时，预查列表只用来提前跳过重复项，写入返回的 `duplicate` 也必须计为重复。

完整备份中覆盖会话、覆盖显示偏好两段各自在实际应用前复核确认时的页面与状态，已过期的段不再覆盖，已提交的其他段不回滚。单盘预览已判重时，「跳过重复」直接结束，不调用写库。恢复出来的终局只按内容查库，导入或删除后重新核验；查询用不可变对局对象与递增代次双重保护，不给它挂上旧棋谱的替换号。棋谱按持久化字段白名单写出，未终局且无认输标记的旧条目不作和棋展示，计入跳过数。

**为什么分两种存储**：对局存档每次落子都要写、数据小、丢了就丢了；学习进度写得少但**丢了会让人白学一遍**，值得用更耐久的 IndexedDB。进度层在 IndexedDB 不可用时（隐私模式、open 抛错、被其他标签页占用）整体降级为内存态——进度丢了可以接受，白屏不行。学习进度另有一条写入规则：库里那条是**更新版本的应用**写的记录时（`progress.ts` 的 `isNewerThanCurrent`，`schemaVersion` 比当前大），读作空进度，但写入中止、如实报失败、**不覆盖**——那是回滚部署时真实用户的进度。


`positions.ts` 是 Phase 11B 的自定义局面库：同一个 `gomoku-lab` 库的 `positions` 表（`DB_VERSION=4`），保存 `cells + nextPlayer + 可选 provenance + 创建/更新时间 + 内容键`；`contentKey` 唯一索引兜住同标签页/跨标签页重复保存；打不开库时退内存兜底，打开后事务失败则抛错让界面标失败。内存兜底与棋谱库同一套做法：兜底号从 `FALLBACK_ID_BASE` 起、每个兜底实例一个独立号段；降级期间编辑一条**已保存**的局面不沿用库号，而是发兜底号并记下「它要替换哪一条」（`pendingReplaces`）；库恢复后 `list()` 逐条补写（同一时刻只跑一趟）——同 ID 编辑写回原记录、无冲突时新增，只有这两种成功写入才把「兜底号 → 库号」记进 `drainedIds`；跨 ID 同盘面只去重，不改标题/时间、不绑定另一条记录，编辑器保留草稿，用户须明确打开要改的那条；按号读改删等待在飞补写，重查后不再让出执行权就完成内存操作，防止新补写取到旧快照；降级期间把库里的一条改成内存里另一条编辑的同一盘面，与库正常时同一口径拒绝；补写没完成时列表里只列编辑后的那条、不同时列出被它替换的旧记录，`libraryUnreadable` 与 `skipped` 的含义同棋谱库；列表按最近保存排序，删除返回是否真正持久化；读到与盘面不一致的已知手顺时降级为自由摆盘，不丢盘面。内部记录 v1→v2 为只读迁移，旧记录时间显示「时间未知」；旧记录缺 `contentKey` 时，每个会话首次打开局面库后按读取路径的规范化值回填一次（冲突只跳过该条，不中止）。

**偏好（`settingsStore.ts`）写 localStorage 失败不抛**（配额满、浏览器禁用存储）：吞掉异常、置运行时信号 `persistFailed`，由顶栏里的提示 `PrefsSaveFailedBar`（`features/shell/AppHeader.tsx` 的 `HeaderNotices`；学习进度写失败的 `ProgressPersistBanner`、对局存档的两条（上次对局没能恢复 / 当前对局没能自动保存，2026-12-01 第六次审查从对战页棋盘列挪来，裁定 30）也在这里——窄屏另起一行并随顶栏吸顶，宽屏落进顶栏那一行、不占文档流高度，免得把棋盘挤到 320 以下）告知。这两条只管看得见：顶栏随页面重建，读屏播报由 `App` 里、页面之外的 `NoticeAnnouncer` 负责（偏好 `role="status"`，进度与对局存档 `role="alert"`，只在失败时渲染），换页不重念（2026-12-01）。学习进度「失败之后、还没写成功」是 `learnStore` 的 `persistState: 'retrying'`，不记在组件里——提示条随页面重建，换页时新页的组件不知道之前失败过，主题按钮的可访问名与提示文字里也带同一句说明（每页都在）；`persistFailed` 不落盘，成功一次就清掉。**多个标签页**：`persist` 每次整份写三项，所以单项的 setter 先取存储里此刻的值垫底、再盖上自己这一项，并监听 `storage` 事件把另一页的改动并进内存（只读不回写）。本页写入失败期间改过、还没存上的那几项记在 `unsaved` 里：垫底与跟随都跳过这几项（存储只在这几项上落后于本页），其余照常跟存储走；有欠账时收到另一页的改动，把「对方的 + 本页没存上的」写出去，写成功欠账清零（2026-12-01 第六次审查：原先按整页一刀切，写入恢复后把整份旧内存写回、盖掉另一页这期间的改动）；主题因此跨页实时同步，一页改的偏好不会被另一页的旧值盖回去。导出侧还有一条同源的自检：`features/review/DataManagementPanel.tsx` 的 `downloadIfRestorable` 在下载前用**导入解析器**量一遍将要下载的文本，导不回来的文件不下载并说明是哪条上限超了；整体能导但会少掉一段（进度 / 偏好 / 会话段被跳过）或少掉几局、几个局面的，同样不下载。

**`persist/transfer/`** —— 对外交换格式（Phase 11A）。`format.ts` 定义 `gomoku-lab.game`（v1）/ `gomoku-lab.backup`（v2）两个版本化文件形状，备份 v2 含自定义局面，并用 `toGameFile` / `toBackupFile` 把内部记录转成**不含 `seq`** 的载荷；`validate.ts` 把导入文件当不可信输入，先查大小/深度，再用**单次 `replay()`** 做严格手顺校验（把截断变成明确失败），最后核对结束方式、认输方与胜负。`persist/recordIdentity.ts`（不在 `transfer/` 内；`format.ts` 从 `../recordIdentity` 导入）定义规范化的内容身份——重复判断不看自增 `seq`，看先手、手顺、模式、执子、难度与认输方。批量写入 `GameRecordsStorage.importMany` 在**一个 IndexedDB 事务**内去重 + 插入；失败整笔回滚并如实报 `persisted=false`。`restore.ts` 是恢复备份的策略（`restoreImport(plan, deps)`，依赖全部注入，阶段 E 从 `DataManagementPanel` 平移出来）：备份的棋谱段整笔失败则其余各段不动、进度 / 偏好 / 会话各自独立成败、局面逐条去重逐条写；组件只管预览与结果展示。读库、读文件共用的小守卫（`isObj` / `isPlayer` / `isFiniteInt` / `parsePoint`）在 `persist/parse.ts`，`transfer/guards.ts` 只留导入告警相关的类型与构造。session v3 持久化分支来源；外部格式版本与内部 `DB_VERSION` / `schemaVersion` **分开维护**，规范见 `docs/data/FILE_FORMAT.md`。

**`lib/`** —— 跨 feature 共用的小工具与小组件级 hook：主题解析、音效（`sound.ts` 管什么时候建音频、什么时候敲；`knock.ts` 是算「石子敲木盘」波形的纯函数）、动效类名与节奏常量（`motion.ts`）、坐标格式化、类名拼接、媒体查询（`useMediaQuery.ts`）、「页面上某个 `id` 的元素此刻有没有露出过半」（`useInView.ts`，`IntersectionObserver` 阈值 0.5，第七轮；环境没有它时返回 `false`，对战页用它决定要不要给「跳到对局设置」键）、换页时的焦点接管（`useFocusOnMount.ts`）。**这些模块都没有一个 import store**——要碰 store 的东西属于 `store/` 或 `features/`。（`contrast.test.tsx` 是例外，它为了渲染真实组件才引 store，那是测试的本分。原先这里写的是「无状态工具」，但 `useMediaQuery` 早就是个有状态的 hook 了。）

**`components/`** —— 展示。
`ui/` 是与业务无关的原子组件；`board/` 是棋盘（`Board` + `BoardStage` 容器；`Board` 的 `editMode` 只改变编辑回调，ARIA/键盘/命中区与正式对局共用；第六轮起多一个可选的 `onShortcut(action: 'hint' | 'undo')`，见下面「键盘与无障碍」）；`panels/` 是业务面板（第七轮新增 `StoneJar.tsx`——状态条两侧的棋罐，内联 SVG 加一颗 `StoneDot`；`describeAiMove.ts`——AI 引擎面板默认层「这一手做成了…/占了…/AI 在 X 连成五子。」那一句，面板自己与手机横屏的右列共用，住在单独的 `.ts` 里是因为组件文件再导出函数会让 lint 的 fast-refresh 规则红）；`AppErrorBoundary` 是顶层错误边界。面板全部通过 props 接收数据与回调，不直接读 store。

**`features/`** —— 容器。`shell/` 是六个页面位置共用的外壳：`AppHeader`（品牌 + 导航 + 主题；第五轮起由 `App.tsx` 在页面切换之上渲染**唯一一份**，换页不重建）与 `PageShell`（页面外壳、滚动策略、两种正文模式；不再自带顶栏）；`battle/` 是对战页，并承载 `status.ts` 这类纯推导逻辑（第七轮新增三个文件：`MatchIntro.tsx`——空盘时右栏最上面的「本局」，对手 / 执子 / 难度一句话与首访引导；`RulesHelp.tsx`——状态条最右端的「?」，规则与快捷键浮层，通过 `MatchBar` 的 `trailing` 插槽放进去；`battleCopy.ts`——「规则一句」的文案常量，浮层与首访引导共用；第九轮新增 `useWinReveal.ts`——刚连成五子的 0.7 秒里为真，这期间页面还不说谁赢了。AI 那一句要用的 `aiMoveShape.ts` 挂载后才 `import()`，`ai/patterns` 不进首屏）；`learn/` 是课程列表与课程运行器；`puzzles/` 是残局挑战；`review/` 是棋谱库、回放与引擎分析。

**`PageShell` 为什么住在 `features/shell/` 而不是 `components/ui/`**：它原先要渲染 `AppHeader`（读 store）；第五轮顶栏挪到 `App` 之后，它仍与 `AppHeader`、`PageBoundary` 同属页面外壳这一组，留在原处。放进 `components/` 就成了 `components` 依赖 `features`，违反上面的依赖方向（`yarn check:layers` 会红）。同层之间互相引用没有这个问题。

**`PageShell` 的两个模式**（`reading` / `flush`）与**滚动策略**：

| 模式 | 正文 | 谁在滚 | 用在 |
| --- | --- | --- | --- |
| `reading` | 居中限宽列 `max-w-3xl` | `<main>`（顶栏在它**外面**） | 教学 / 残局 / 复盘的列表页 |
| `flush` | 自己管栅格（`wide-layout` 起两栏：棋盘 + `clamp(300px,24vw,380px)` 侧栏） | 页面自己 | 课程讲解、练习、残局详情、复盘回放 |

**顶栏不放进任何内层滚动容器**（第五轮起它是根容器的直接子节点，与页面区域平级），并且自己 `sticky top-0`（`AppHeader`），两件事缺一不可：命中 `wide-layout` 时根容器定高（`h-dvh overflow-hidden`），滚的是内层容器（阅读型的 `main`、棋盘型的侧栏），顶栏本来就停在上面；其余情况滚的是整个文档，顶栏靠吸顶停在视口顶部，不吸顶会跟着滚走。放进内层滚动容器的话，两种情况下它的行为就不一样了。

**对战页不用 `PageShell`**：它是棋盘优先布局（≥1440 多一档三栏、中列棋盘吃剩余高度），硬套一个「阅读列」的壳只会两边都不像。

但**它的两栏条件与其余三页共用** `wide-layout`——这一点是 Phase 05 验收时才对齐的，原先它自有一套 `lg:` 断点，与共享件 `BoardStage` 的解除条件不一致，768–1023 横屏下棋盘会塌成 0×0。来龙去脉与实测见 `docs/ui-redesign/PHASE_05.md` §15.1。

## 关键数据流

```
点击交叉点
   ↓
Board.onPlay(point)
   ↓
GameStore.playHuman → core.applyMove → 新 GameState（version + 1）
   ↓
轮到 AI 时 requestAiMove：分配 requestId，记下当前 gameVersion
   ↓
AiEngine.search → 落子车道 → postMessage → Worker.chooseMove（主线程不受影响）
   ↓
postMessage 回来 → engine 按 requestId 找到挂起的 promise
   ↓
等满 replyPauseMs（第九轮，400 ms，从你的子画出来算起；引擎答得比它慢就不再等）
   ↓
GameStore.applyAiResponse：校验 requestId 与 gameVersion，两者都对上才落子（等的时候悔棋、重开、认输，那一手作废）
```

```
请求提示（只在玩家回合可用，与落子共用同一道门槛）
   ↓
ControlBar.onHint → GameStore.requestHint（purpose: 'hint'，固定 800 ms 短预算；入口是工具栏上那颗「求提示」，
`HintPanel` 只负责渲染候选，它的 props 里没有 `onAsk`）
   ↓
AiEngine.search → 只读车道 → Worker.chooseMove（走同一条引擎、同一套过期校验；落子不在这个 Worker 上排队）
   ↓
GameStore.applyHintResponse：只写 hint / hintUrgency，**不调用 applyMove**
   ↓
Board.marks → 棋盘上按推荐顺序画编号 1/2/3 的标记
```

```
一局结束（五连 / 和棋 / 认输）
   ↓
gameStore 的 notifyGameEnd：只在「进行中 → 终局」这一跃迁上回调
   ↓
useGameStore 装配的 onGameEnd → saveGameReplacing → indexedDbGameRecords.putReplacing（棋谱库，单事务替换）
   ↓
recordSaveState: saving → saved / session / failed —— 结果弹窗如实显示（`session` = 只进了本次会话的内存兜底）
```

```
复盘页打开一局 → replayStore.open
   ↓
position = replay(moves.slice(0, cursor))（纯派生，游标是唯一可变状态）
   ↓
点「开始分析」→ analysisStore 逐局面排队（每手 1 个请求，相邻手共享后续局面；
                 着法与引擎首选不同的手，另插 1 个对照请求：走完引擎首选之后的局面；
                 某一边走完之后对手只有一手必防时，两边各再插 1 个续搜请求：沿那一手应着再走一步）
   ↓
AiEngine.search（purpose: 'analyze'，走只读车道，与对局共用全局请求号）
   ↓
响应按任务配对 → buildVerdict（loss = 两种走法的评分之差，一级不可比时用续搜的二级；仍不可比时为空）
   ↓
面板按分差排序列出前 3 手，标注引擎版本 · 档位 · 预算
```

## 教学内容的判定模型

课程练习与残局题共用一套结构（`learn/types.ts` 的 `Practice`）：**题目只声明局面与目标，不声明答案坐标**。

```ts
type PuzzleGoal =
  | { kind: 'win' }                                  // 一手成五
  | { kind: 'blockFive' }                            // 堵掉对手的成五点
  | { kind: 'makeShape'; shape: ShapeKind }          // 做出指定棋型
  | { kind: 'doubleThreat' }                         // 双四 / 四三 / 双活三
  | { kind: 'forcedWin'; maxPlies: number }          // 某条强制取胜路线的第一步
```

判定（`verify.ts` 的 `judgeMove`）用引擎自己的棋型分析与算杀去证明这一手是否达成目标。三个好处直接落袋：

1. **多解是自然结果**，不需要把每种正确走法都列出来。
2. **出题人没有机会把答案写错**——没有答案表可写。
3. **求解器（`solveMove`）建立在判定器之上**，所以「题目可解」与「玩家做对」用的是同一把尺子，不可能出现「提示指的那一手被判错」。唯一的例外是超时：`forcedWin` 判题给算杀 2000ms、求解给 3000ms，判题那一次没算完时 `judgeMove` 返回「未定」（`inconclusive: true`，界面不落子，只在那一点显示中性的「?」与「暂无结论。」、可以再点同一处重判），而不是判错。

**判错不锁盘。** 走错的子留在盘上圈红环，再点任意空点就换成新的一手，按「没有错子的盘面」判。

**连续冲四要一手手走完**（`forcedWin` 目标：四道残局与第八课的练习）。走对一手后，对方挡在攻方此刻能成五的第一个点上（`winningPoints`，停 `REPLY_PAUSE_MS` 后落下）。每一步仍用 `judgeMove` 在当前盘面上判，目标随已走对的手数递减：`left = maxPlies - 2 × 已走对手数`，`left >= 3` 时是 `forcedWin(left)`，否则是 `win`。走错只换这一手；连成五子才算通过、才记进度。第二步起「要提示」直接给当前这一步的点位（前两级文字说的是第一手）。

`learn/line.ts` 是这套走法的纯逻辑：`goalAfter`（目标递减）、`boardAfter`（把攻、守交替的着法落到题面上）、`solutionLine`（引擎走给你看的完整一条，「看演示」用，时钟注入）。界面只存「已站住的着法、走错的那一手、正在演示的整条」，盘面、目标、胜负都由它们算出来。

三级提示在活三题的合法解中优先选补中间的走法，不限死其他解。四三只说明形成组合棋型，不是无条件胜证；第七课用白方防守兼反先的实盘反例与双四对照。

`content.test.ts` 是这套模型的验收装置：它把全部课程与题目逐个跑一遍求解器，任何一道无解、任何一道开局就已经分出胜负、任何一处手数奇偶对不上，都会在那里被点名。连续冲四的题另外把每一步所有判对的着法逐个走下去，确认都走得到成五、没有死路。

**`forcedWin` 的判定必须在落子前的盘面上做**（`isForcedWinStart`），不能拿落子后的盘面去调 `findForcedWin`：那个函数假定「传进来的盘面轮到攻方走」，而玩家落子之后轮到的是对手——等于白送一手，会把输棋判成赢棋。

## 并发的七条关键约定

**过期响应必须丢弃。** 每个 AI 请求带 `requestId`（只增不减，跨对局也不重复）与 `gameVersion`（发起时的局面版本）。响应回来时两道闸门都要过：`requestId` 必须是当前在飞的那一个，`gameVersion` 必须等于当前棋局版本。悔棋、重新开始、切换执子都会把 `pendingRequestId` 置空，于是所有在飞的旧响应全部作废。这个判断位于 store 的纯函数 action 中，可以脱离浏览器直接单测。

**作废的请求要真的取消。** 闸门只保证旧响应不落子，不保证 Worker 不白算：改造前，作废的那次搜索仍占着 Worker，新请求排在它后面（专家档思考中悔棋再落子，排队约 0.9 秒；连续悔棋会累积到 8.5 秒）。现在 `AiEngine.cancel(requestId)` 把请求从待决表摘掉、以 `SearchCancelledError` 拒绝，并让车道中止那次搜索——落子车道终止 Worker、下一次请求再新建；只读车道取消正在算的那个就终止重建并把排在后面的重发，取消排在后面的只划掉记录。store 不在每条作废路径上手写取消：`gameStore` 订阅 `pendingRequestId` / `pendingHintRequestId`、`editorStore` 订阅分析的请求号，号从某个 id 改走就取消那个 id；`analysisStore` 在 `reset()` 里用发出请求的那个引擎取消。订阅在 `set` 之后触发，状态已经不认那个请求，被取消的拒绝一定被闸门挡下。复盘分析与编辑器分析经 `store/searchDeadline.ts` 的 `withDeadline` 带同样的 15 秒兜底（到时以超时错误取消请求）。

**玩家点击必须被正确忽略。** `playHuman` 在三种情况下直接返回：对局已结束、不是玩家的回合、AI 正在思考。加上棋盘组件的 `interactive` 控制，不会出现同色连下两手或卡在「AI 思考中」。

**引擎失败不能让对局卡死。** Worker 报错时挂起的请求以错误结束，store 把 `aiThinking` 复位、记下错误，并**不动棋局**。AI 面板随即显示错误；只要还轮到 AI 走，面板就会给出「重试」入口，点击即用同一个局面重新发起请求。

这里不能省掉重试：如果只给一句「知道了」，AI 欠着的那一手永远补不上（`playHuman` 被 `canHumanPlay` 挡住），玩家执白时更是连悔棋都没有（盘上只有 AI 的着手，`canUndo` 为假），只剩重开或认输两条路。

**存档必须能还原「结果」。** 手顺能还原出胜负与和棋——最后一手就在手顺里。唯独认输还原不出来，所以 `PersistedSession` 单独存一个 `resignedBy`（由 `winner` 反推）。少了它，认输后刷新页面会让这局复活成进行中，AI 还会接着往下走。

**分析绝不改变棋局，也不挡住落子。** 分析请求 `purpose: 'analyze'`、`gameVersion: 0`：它的过期校验走**三重闸门**——响应必须属于当前这一次分析（`runId`，每次 `start` 递增）、是当前在飞的那一个（`inflight`，局面、对照或续搜请求）、且手序号与局面版本对得上（`moveIndex` / `gameVersion`）。只比手序号是不够的：每一次分析的序号都从 0 开始，上一局的迟到响应会被下一局当成自己的。三类请求（落子 / 提示 / 分析）的 `requestId` 全部来自 `requestCounter.ts` 的同一个计数器——分成多个计数器迟早撞号，撞号意味着迟到的分析响应可能被当成对局请求去兑现。复盘分析在复盘页发起，走只读车道，与落子不在同一个 Worker 上；串行排队、同一时刻最多 1 个在飞，中级档每局面 `ANALYSIS_BUDGET_MS = 1000` ms 预算有界。局面编辑器的分析请求则是 `purpose: 'hint'`、`gameVersion: version`（编辑器自己的快照版本），过期校验是 `version` + `requestId` 双闸门（响应还要求 `response.gameVersion` 与发起时一致），同样走只读车道。离开复盘页 / 编辑器时在飞的请求被取消。

**提示请求与落子请求必须彻底隔离。** 两者走同一条引擎、同一套过期校验，但分别记在 `pendingHintRequestId` 与 `pendingRequestId` 上：**提示在飞时玩家照常落子**（`canHumanPlay` 不看提示状态）。（请求号仍来自同一个只增不减的计数器——分成两个计数器迟早会撞号，撞号意味着迟到的提示响应会去兑现落子请求。）

**反过来的方向是不成立的，这是有意的**：`requestHint` 与 `playHuman` 共用同一道门槛 `canHumanPlay`，所以在 AI 思考期间（以及 AI 报错卡住、手番仍在 AI 时）求提示会被直接拒绝。理由很直接——手番不在玩家，800 ms 算出来的建议在 AI 落子后必然作废，那份计算没有任何用处。两个方向不对称，不要把它读成对称的。

隔离的目的是**提示绝不能改变棋局**。三条硬约束：

1. `applyHintResponse` 里**没有 `applyMove`**。引擎返回的提示响应其实带得有着法（`chooseMove` 不区分用途），所以「提示被误当成落子处理」这类错误会直接在棋盘上留下棋子——`gameStore.test.ts` 里那条测试特意用带真实着法的响应来钉住这一点，而不是靠 `move === null` 顺手挡掉。
2. 提示用固定的短预算（`HINT_BUDGET_MS = 800`）单独算一遍，不占 AI 正式走子的预算。
3. 局面一变（落子 / 悔棋 / 重开 / 认输 / 恢复存档）就整体清空提示。高亮必须跟着局面失效，否则玩家会对着一个已经不存在的局面做决定。玩家落子时 `pendingHintRequestId` 一并清空，于是在飞的提示响应回来时自然对不上号，被丢弃。

`Board` 的标记**原样渲染，不做过滤**——包括画在已有棋子上的点。这里曾经有一条「跳过已占用交叉点」的兜底，本意是防提示过期，实际后果是判题反馈的标记被静默吃掉、什么都不报。一致性改由调用方负责，而两个调用方本来就满足：提示与练习的标记都在局面变化的那一刻清空。

## 棋盘渲染

整张棋盘是一张 SVG，`viewBox` 覆盖棋盘本体加一圈留白。交叉点在 SVG 用户坐标里就是整数 `(x, y)`，不需要任何百分比换算，坐标标签、星位、棋子、连线全部共用同一套坐标。

棋子用径向渐变加一枚椭圆高光，配一个偏移的暗色圆作假投影——比 `filter: drop-shadow` 便宜得多，棋子多了也不会掉帧。

**最后一手是「与所在棋子反色的小点」**（黑子上用 `--c-stone-white-a`、白子上用 `--c-stone-black-b`，半径 0.13 格）。
Phase 03 之前它是一圈 `--c-danger` 的红环：`danger` 是「认输 / 错误 / 判错」的颜色，而最后一手只是正常的落子；
量上也站不住——环的着墨相当于一颗棋子的 36%，却是整块棋盘上**唯一带色相**的东西。
换成点之后着墨少 76%，两色棋子上都清楚（对比度 ≥ 3:1，探针判据 7 守）。

**标记徽标的形状跟着标签走**：一个字是圆，两个字以上就是同高、圆角等于半径的 pill
（`badgeWidth()`）。硬约束是**半宽 < 1 格**——相邻交叉点在 1 格外，半宽不到一格就永远盖不到相邻棋子的**中心**。
为什么不让文字缩进固定的圆里：`DESIGN.md` §7.5.2 定了「棋盘文字在最小支持视口下不得小于 10px」的硬下限，
390 下字号已经贴着它，3 个字塞进直径 17px 的圆只能到 5.7px——此路不通。**让底色随文字生长**。

**命中区是按格铺开的正方形**，边长一整格，相邻格子严丝合缝。用圆形热区会在相邻交叉点之间留下死区。这里有个容易踩的坑：`pointer-events: all` 的命中范围是「内部 + 周界」，而未指定 `stroke` 时 `stroke-width` 的初始值是 1，每个格子会向外多出半格，导致点在交叉点正中反而落到右下相邻那一格——所以必须同时把 `strokeWidth` 置 0。

**触屏按住瞄准**在 `board/TouchAim.tsx`：在棋盘的 svg 上按下才算，之后的挪动与抬起在 `window` 上收（手写笔拖出棋盘再抬也收得到）；
画十字线、预览子和挂到 `body` 的放大镜
（棋盘容器有 `overflow: hidden` 与 `container-type: size`，放不出容器），松手时通过 `onPick` 交回 `Board`。
瞄准状态**不放进 `Board`**：`Board` 一渲染就是 225 格，手指每挪一格都重画整盘会卡。手势数值见 `DESIGN.md` §7.5.8。

**自适应尺寸**用 CSS 容器查询：容器声明 `container-type: size`，棋盘取 `width: min(100cqw, 100cqh)` 配 `aspect-ratio: 1`，即「能容纳的最大正方形」，不需要 JS 测量。

**字号与半径解绑**（`BoardMark.fontSize`）：徽标高度是 `2r`，字号不必等于
`radius × 1.25`。回放编号因此能在保持小半径（棋子仍露在外面）的同时把字号提到
0.51 单位——@390 约 10.84px，守住 `DESIGN.md` §7.5.2 的 10px 下限（F-UI-14）。

**布局预算由 e2e 钉住**（`e2e/layout.spec.ts`）：e2e 覆盖的常规视口下棋盘 ≥ 320px 且为正方形；
**宽度 ≥1024 且高度 ≥900** 时 ≥ 620px（低高度窗口里棋盘受高度约束，1024×768
实测 597px）；两栏/三栏下棋盘与侧栏互不压盖。

**手机横屏的棋盘不在文档流里**（`phone-landscape`，第八轮）：`BoardStage` 固定在左边，根容器（`App` 的 `ROOT_CLASS`）
用同一个变量 `--landscape-board` 让出左边那一条，顶栏、页面工具栏、侧栏照原来的次序排在右边、随文档滚。
变体带 `:root:has([data-board-stage])`，没有棋盘的页面不受影响。两条要记住的约束：棋盘的祖先不能有 `transform`；
`Board` 按吸顶栏补滚焦点格时，要先判顶栏与格子横向有没有重叠。六种棋盘页的 ≥ 320px 由 `e2e/refresh8.spec.ts` 守着；
可用高不到 330px 的横屏例外，见 `ui-redesign/KNOWN_ISSUES.md` M-3。

## 键盘与无障碍

可交互时棋盘是 `role="grid"`：每行一个 `role="row"`，每个交叉点一个 `role="gridcell"`。gridcell 必须有 row 作上下文，平铺 225 个 cell 是无主的；只读棋盘（复盘）退回 `role="img"`，不谎报有交互。

**roving tabindex**：整盘只有一个 `tabIndex=0` 的停靠点（默认天元），其余为 -1。方向键移动焦点、`Home`/`End` 跳到本行两端、`Enter`/`空格` 落子，越界即停不绕回。带 Alt / Ctrl / Meta 的按键棋盘与分段控件（`Segmented`）都不拦（Alt+← / Cmd+← 是浏览器后退）。

**一次按键只确认一次**：方向键可以连发；棋盘的 `Enter` / 空格忽略自动重复，开启「落子前确认」后必须另按一次。预选只属于当前不可变棋盘快照，空盘重开也作废。棋谱库和局面编辑器的删除确认仍可聚焦，但拦截重复回车的默认点击，避免一次长按同时触发删除与确认。

**局面文件导入**：每次选文件（即使超限）都先使前一次读取失效；改名也使它失效。读取完成或报错后，必须仍是同一请求、同一条已选局面、同一个编辑版本才会处理结果。这样慢读取不会覆盖新编辑或清空刚产生的撤销历史。

**棋盘快捷键（第六轮，所有者定）**：`Board` 的可选属性 `onShortcut?: (action: 'hint' | 'undo') => void`。焦点在棋盘上按 `H` / `h` 得 `'hint'`、`U` / `u` 得 `'undo'`——棋盘**只负责认出这个键**，能不能用由调用方判（对战页传的回调与工具栏上「求提示」「悔棋」同一个判断：`interactive && !hintThinking`、`canUndo(...)`，不可用就什么都不做）。带 Ctrl / Meta / Alt 的组合不触发（`onKeyDown` 在认快捷键之前就因修饰键返回了），输入法组合输入中（`isComposing`）不触发；按住不放的重复 keydown 仍 `preventDefault` 但只认第一下（否则连续悔棋会一路退回开局）。**传了 `onShortcut` 才生效**，棋盘的可访问名里才多一句「按 H 求提示、U 悔棋」，棋盘 `grid` 上也才标 `aria-keyshortcuts="H U"`（第七轮：快捷键声明在棋盘上，工具栏的「悔棋」「求提示」只有 `title`，不挂这个属性——它说的是「焦点在这颗键上时按它」）。`Board` 是全站共用的，但**只有对战页接了**这个属性，教学、残局、复盘、局面研究、分享预览里的棋盘不响应这两个键。「?」里的说明在 `HintPanel`（求到提示之后才有）；第七轮起状态条最右端另有一个常驻的「?」（`features/battle/RulesHelp.tsx`），点开也写着这两个键。移动时**必须真的调 `focus()`**——读屏跟的是真实焦点，只改 `tabIndex` 等于原地打转。两处克制：挂载时不抢焦点（页面加载就把焦点拽到棋盘上对读屏用户是绑架），以及轮到 AI 时若玩家已把焦点 Tab 到别处（例如悔棋按钮），思考结束也不抢回来。

**播报只有一处**：`BoardAnnouncer`（`role="status"`）说清「最后一手在哪」与「为什么按了没反应」（AI 思考中 / 等待对手）。状态药丸是同一份信息的可见版本，**不是** live region——两个 live region 会把同一件事念两遍。终局文案直接复用 `describeStatus`，避免同一屏幕上两种说法。求提示的结果也由它念（「提示：首选 H8，共 3 个候选」，失败与无候选各有一句）：播报区里局面与提示是两个子节点，提示出现、撤掉只增删自己的那个，不吞落子播报、收起后不重念；求提示期间那句先撤掉，结果与上一次相同时也会再念。提示面板的错误文字不另设 `alert`。三处例外：全站存储失败的 `NoticeAnnouncer`（见上，只在失败时；对局存档的两条 `alert` 也在这里，裁定 30）、终局弹窗开着时它自己的 `status` 节点（只念打开之后才落定的存档结果，裁定 29）、人机模式下 AI 出错或欠着一手没走时 AI 面板里的那块 `role="alert"`（`components/panels/AiPanel.tsx`，错误原因或「需要重试」，随条件挂载）。复盘页没有这条约束，分析完成由分析面板里常驻的 `analysis-announcement` 念结论。「终局弹窗已被关掉」记在 `gameStore`（`resultDismissedFor` 指向被关掉时的那个 `game` 对象），切页再回来不重弹，下一次分出胜负才重弹；不持久化，刷新后重新弹出是既定设计。终局弹窗随对战页一起挂载时（终局后刷新、AI 获胜后切回），`useFocusOnMount` 见焦点已在模态弹窗里就不再把它抢给正文。终局弹窗的「复盘这一局」（第六轮）：`ResultDialog` 的可选属性 `review?: { state: 'pending' } | { state: 'ready'; onReview: () => void }`。不传就没有这颗键（棋谱不会入库、已确定入不了库、或刷新后恢复的终局——查得到「在库里」却不知道编号）；`pending` 是棋谱还在入库，**有可能**复盘，键照样画出来但原生 `disabled`（弹窗常以「正在存入」打开，存完才冒出一颗键的话主按钮会在手指下换位）；`ready` 是拿到了入库编号。与它配的 `reviewPrimary`（人机输给 AI 时为真）决定谁是 `primary`，**由调用方按输赢定、不随存档状态变**。三颗按钮外层结构不随状态变（同一个 `flex-wrap` 容器、固定 `key`），`pending → ready` 与主次对调时 React 复用节点，已落在上面的焦点不会掉到 `<body>`。`BattleScreen` 里 `onReview` 先 `dismissResult()`（从复盘页回来对战页重新挂载，不然弹窗又盖住棋盘）再 `navigate` 到 `/review/<seq>`。终局弹窗贴下沿，两栏布局下改为停靠在棋盘右侧（`Modal` 的 `beside`：棋盘右边放得下 ≥280px 时），一颗获胜子都不盖。弹窗开着时窗口尺寸变了，当场量一次、下一帧再量一次（三栏布局由 React 里的媒体查询切换，`resize` 那一刻还没换），并用 `ResizeObserver` 盯着棋盘节点。

**焦点环是画出来的 SVG 元素，不是 CSS 的 `outline`**：SVG 里 `outline-width` 与 `outline-offset`
按**用户坐标**解释（1 单位 = 一整格），`outline: 2px` 于是成了两个格子宽的边框，焦点框能横跨半个棋盘。
`index.css` 里把 `svg [role='gridcell']:focus` 的 outline 关掉，改由 `Board` 画一枚 `focus-ring`
（半径 0.56 格）。这枚环是**双色**的——主色环 `--c-focus-ring` 套一圈反色晕 `--c-focus-halo`：
它可能压在木纹两端或黑白棋子上，单色环总有一种底色会糊掉（浅色主题的深绿压在黑子上 2.25:1，
暗色主题的浅绿压在白子上 2.4:1），判据是两者之中至少有一个达到 WCAG 1.4.11 的 3:1，
由 `lib/contrast.test.tsx` 对四种底色逐一守住。它只在棋盘**真的握着 DOM 焦点**时显示（`focus` / `blur` 监听挂在 `<svg>` 上一对，
不是每格一个——225 个处理器会把每次焦点变化都变成整盘重建）。

**环只在键盘聚焦时画（第六轮 F1）**：鼠标点一下落子后，深绿双环若一直挂在那颗子上，与胜利环几乎同形，会被当成「赢了」或「选中了」。`Board` 另记一个 `pointerFocus`（与记「棋盘握着焦点」的 `hasFocus` 分开）：`<svg>` 上 `pointerdown` 置位、`keydown` 清掉（点的正是已聚焦那一格时不会再有 `focus` 事件，所以不能只在 `focus` 里判），`focus` 时问浏览器的 `:focus-visible`——为真（Tab 进盘）就清掉、为假不改。默认值是「键盘」：不认这个伪类（`matches` 抛语法错）的环境仍然画环，宁可多画也不让键盘用户看不到自己在哪。jsdom 对聚焦的 SVG 格子说真，组件测试要模拟「鼠标点进来」得自己把 `matches` 桩成假（`Board.test.tsx` 的 `mouseFocusIsNotVisible`）。这条规则在 `Board` 里，所以用到 `Board` 的所有页面（教学、残局、复盘、局面研究、分享预览）都一样，不只对战页。

**配色有对比度守卫**：`lib/contrast.test.tsx` 直接读 `index.css` 的原文，按两套主题逐对核算
WCAG AA 的 4.5:1。`faint` / `good` / `warn` / `accent` 的值就是按它反推出来的，改色前先跑它。

**动效降级不判 `matchMedia`**：`motion.ts` 只返回类名，是否播动画交给 `index.css` 的 `@media (prefers-reduced-motion: reduce)`。用 JS 判有两个坑——用户中途改系统设置时分支不会更新；jsdom 里 `matchMedia` 缺失，靠它判定会让测试与真实行为脱节。

**布局可以判——但只在一处、且必须订阅。** 对战页 1440 这个断点由 `lib/useMediaQuery.ts` 判，
因为它决定的不是样式而是**设置面板渲染在哪一栏**：用 CSS 各写一份、靠 `display:none` 切换的话，
同一组表单控件在 DOM 里会有两份，而组件测试不加载样式表，`hidden` 在 jsdom 里根本不生效
（读屏软件与 Playwright 的 `getByRole` 都会正确地跳过 `display:none` 的子树，**受害的只有单测**）。

上面那两条理由在这里逐条对应：

1. **「中途改设置不更新」不成立**——那个 hook 用 `useSyncExternalStore` 订阅 `change` 事件，
   拖动窗口跨过断点、换外接显示器都会跟着更新。这是它与 `motion.ts` 那处的关键区别：
   动效无论如何都得由 CSS 决定，而布局这件事 CSS 做不到。
2. **「jsdom 缺失 → 测试与真实行为脱节」是真代价，由 e2e 付**——宽档分支永远不被单测覆盖，
   它由 `e2e/layout.spec.ts` 在真浏览器里守（1440 有左栏 / 1439 没有 / 四个宽度下设置面板
   恰好一份），另加一条反向验证（把常量从 1440 改成 1280，断言必须红）。

**约束：断点值全仓只允许出现在 `BattleScreen` 的 `WIDE_QUERY` 一处**，CSS 里不得再写
一个 1440 的媒体查询。

## 按页加载

对战页随入口；教学、残局、复盘（含编辑器、数据管理）与分享预览各自成块（`features/shell/pages.ts`、`lazyPage.ts`）。
启动时先取地址指向的分块，最多等 120 ms 就挂载应用。快路径直接渲染，避开 React 揭开 `Suspense` 占位时的节流；
慢路径先显示顶栏和「正在载入…」，分块到达后在同一个根里继续渲染。首个请求结束后，等浏览器空闲时再预取其他导航页；
在后台、省流量或慢网（2G / 3G）时不预取。分享预览按需下载，从分享链接进入也不预取其他页面。
分块已到就直接渲染、不经 `React.lazy`；没到时 `Suspense` 的占位与页面同一个外壳（顶栏 + `main`）。分块没下来（断网、发布后旧页面请求的旧块已
不存在——项目没有 Service Worker）落到页面一级的 `PageBoundary`：以页面为 key，给刷新提示，顶栏还在、换一页即重置；
页面自己渲染出错不归它管，原样抛给根部的 `AppErrorBoundary`。门禁 `quality/bundle-budget.mjs` 管两条上限：入口（`index.html`
的入口脚本 + modulepreload）与全部 JS。

入口包不带 Vite 的 modulepreload polyfill（`vite.config.ts` 的 `build.modulePreload.polyfill: false`）。`index.html` 里那条
`<link rel="modulepreload">` 与动态 import 的依赖预载都还在。不认识 modulepreload 的旧浏览器（Safari 17 之前、Firefox 115 之前）
本来也指望不上它：polyfill 住在入口模块体里，入口静态 import 的分块取完之后才执行；关掉后动态 import 的依赖预载由 Vite 的
辅助函数退回 `<link rel="preload" as="script">`。功能不变，入口包少一段新浏览器上进门就返回的代码。

## 错误边界

`AppErrorBoundary` 包在 `App` 外层（`main.tsx`），用 class 组件实现——这是框架约束不是风格选择，React 只有 `componentDidCatch` / `getDerivedStateFromError` 两个 class 生命周期。

两层边界都提示刷新可能丢失未保存的内容，不能假定本机存储可用。
根部兜底界面刻意用**最简 DOM 加内联样式**：不碰 store、不碰主题变量、不碰自有组件。它是最后一道防线，自己再依赖什么就可能跟着一起坏，那就真白屏了。

## 主题

浅色与深色两套 CSS 变量分别挂在 `:root` 与 `.dark` 上，经 Tailwind v4 的 `@theme inline` 暴露成语义色（`bg-surface`、`text-muted`、`border-border`）。组件里不写 `dark:` 前缀，切主题只改 `<html>` 上的一个类。棋盘木纹、棋子渐变同样走 CSS 变量，所以两套主题共用同一份 SVG。

**主题不只改类**：`applyTheme()` 同时更新 `meta[name=theme-color]`（深色 `#0e1211` /
浅色 `#eef0eb`，与 `--c-bg` 同源）。移动端浏览器拿这个值画地址栏——不更新它，
深色主题下会一直挂着一条浅色横条（F-UI-17）。

**安全区内边距**：`index.html` 开了 `viewport-fit=cover`，根容器用
`env(safe-area-inset-*)` 避开横屏刘海与底部手势条；无刘海设备上 `env()` 为 0。

## 测试策略

| 层 | 工具 | 覆盖重点 |
| --- | --- | --- |
| `core` | Vitest | 五连全方向、边缘、长连、重复落子、终局后落子、满盘和棋、悔棋 |
| `ai` | Vitest | 立即取胜、必防对手、活三应对、候选生成、超时回退、评估函数单调性、棋型识别（含隔子型）、置换表与注入时钟、算杀不误报、自对弈可复现 |
| `store` | Vitest | 过期响应丢弃、人机悔棋撤销一轮、终局拒收落子、存档恢复后续走、提示请求不落子且不挤占落子通道 |
| `persist` | Vitest | 序列化往返、各类损坏数据的降级 |
| `components` | Vitest + Testing Library | 225 个交叉点、点击落子、终局禁点、最后一步与胜利标记、坐标开关、标记的编号与色调 |
| `learn` | Vitest | 五种目标的判定与错误理由、求解器与判定器口径一致、三级提示、**全部课程与题目的可解性自检** |
| `features` | Vitest + Testing Library | 练习的判定与随手重来、连续冲四逐手走完与演示、三级提示的揭示节奏、课程翻页与棋盘演示、残局进度 |
| 端到端 | Playwright（本机 Chrome） | 完整对局流、命中位置正确性、悔棋、重开、刷新恢复、认输、提示标记的出现与消失 |

`core` 与 `ai` 的测试全部针对纯函数，不 mock 任何东西。`store` 的测试注入一个可以精确控制应答时机的假引擎，用来构造各种「响应迟到」的时序。
