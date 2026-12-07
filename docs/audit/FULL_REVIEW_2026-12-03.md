# 2026-12-03 第七次全量审查：查出与处置

在 `0.7.7`（`cd53a16`）基线上进行全仓库源码、测试、质量门禁与文档核查：按模块划分六路只读审查并行排查，再分六批采用 TDD（先写失败测试确认变红，再最小修复至全绿）落实整改。全过程严格保持 `ENGINE_VERSION = 'search-1'` 与搜索选招语义不变，不放宽任何测试、包体、覆盖或基准门禁。

## 一、持久化与状态层（第 1 批）

| 模块 / 文件 | 查出问题 | 处置 |
| --- | --- | --- |
| `src/persist/positions.ts` | `drainFallbackOnce` 未按新到旧处理并发兜底改写、v1 记录在重复键分支被写成 `schemaVersion: 2, createdAt: null`；`list()` 在仍有待补写记录时未标记 `degraded`；`get()`/`delete()` 在异常分支意外新建空 `memoryFallback`；`save()` 在降级覆盖已入库记录时未复用既有兜底 ID；IDB 重复检查未区分 `duplicate.id !== id` | `drainFallbackOnce` 倒序去重（保留最新）并继承既有 `createdAt`/`updatedAt`；修正 `degraded` 判定；移除 `get()`/`delete()` 的意外建兜底并在清空时释放；复用既有兜底映射并加 `duplicate.id !== id` 判断 |
| `src/persist/gameRecords.ts` | `list()` 使用补写前快照 `drain.pending`；`drainFallbackOnce()` 未在空兜底时释放；`get()`/`delete()` 在异常分支建空兜底；`putReplacing()` 未检查内存兜底实际存在性，且事务删旧后未联动更新多跳 `drainedSeqs` | `list()` 补写后重读最新兜底状态计算 `degraded`；补充空兜底释放与 `memoryFallback.get(mapped) !== null` 校验；事务删旧后统一重定向相关 `drainedSeqs` |
| `src/persist/progress.ts` | `parseProgress` 未校 `lastVisited.id` 长度范围；`readFromIndexedDb` 依赖请求回调而非事务完整生命周期 | 校验 `0 < id.length <= 200`；改为监听 `tx.oncomplete` / `tx.onerror` / `tx.onabort` |
| `src/persist/transfer/*` | `validate.ts` 将时间字段异常当错误或拒整段进度；`position.ts` 未按 `MAX_TITLE`（80）截断；`format.ts` 未严格重放合法性；`restore.ts` 在空 `games` 备份时仍调用 `importMany` | 对齐 `progress.ts` 的 `lastVisited` 容错与警告策略；标题去空白并截断至 `MAX_TITLE`；`toGamePayload` 改用 `replayStrict`；~~`games.length === 0` 时跳过 `importMany`~~（复核后撤回，见第七节） |
| `src/store/recordNotifier.ts` | 同局「终局 → 悔棋 → 再终局」先发起的慢写后返回会过早覆盖 UI `recordSaveState` | 增加单调递增的 `latestToken` 校验，过时完成只更新 `holder.seq` 不改新请求的 UI 状态 |
| `src/store/learnStore.ts` | `bootstrap()` 失败分支未清理挂起的写入标记；`adoptProgress()` 与晚到 `bootstrap()` 并发会覆盖 `lastView`/`lastVisited` | 失败路径冲刷 `pendingPersist`；晚到 `bootstrap()` 在 `get().loaded` 已为 true 时只合并已完成项 |
| `src/store/settingsStore.ts` | `restorePreferences` 回滚写失败会卡死 `persistFailed`；`storage` 监听未核对 `storageArea` | 加入 `restoring` 守卫防止回滚污染状态（复核后改窄，见第七节）；~~监听检查 `event.storageArea`~~（复核后撤回） |
| `src/store/gameStore.ts` | `resign()` 未清空残余 `aiError` | 认输时置空 `aiError: null` |

## 二、核心规则、AI 引擎与 Worker 调度（第 2 批）

| 模块 / 文件 | 查出问题 | 处置 |
| --- | --- | --- |
| `src/core/game.ts` | `undo` 未防御非整数或 `<= 0` 的 `plies` | 增加 `!Number.isInteger(plies) || plies <= 0` 早退返回原状态 |
| `src/ai/search.ts` | `negamax` 叶子（`depth <= 0`）仍做必然 miss 的置换表 `probe` | 将 `if (depth <= 0) return ctx.evaluator.score(player)` 移至 `table?.probe` 之前（`nodes++` 与超时检查之后），零决策语义变化 |
| `src/ai/threat.ts` | 不允许活三或步数不足 5 手时仍提前生成全部 `candidateMoves`；`isForcedWinStart` 未防越界坐标 | 延迟生成 `candidateMoves` 至活三分枝；~~增加 `!inBounds(move.x, move.y)` 校验~~（复核后撤回：HEAD 上本来就返回假） |
| `src/ai/lanes.ts`、`engine.ts`、`browserEngine.ts`、`patterns.ts` | 同步抛出测试替身下 `inflight`/`sent` 更新滞后；`readLane().abort` 重发异常未清理剩余请求；`dispose()` 后 `warmUp()` 仍建 Worker；`engine.ts` 未拦截重复 `requestId`；`browserEngine` 未监听 `messageerror` | 发送前先登记再在 `catch` 回滚；`abort` 包 `try/catch` 并通知所有未完成请求错误；`createLaneEngine` 增加 `disposed` 守卫；拒绝重复 `requestId`；监听 `messageerror` 上报；补齐 `buildLine` 整数坐标说明注释 |

## 三、编辑器、分享、教学与基础设施（第 3 批）

| 模块 / 文件 | 查出问题 | 处置 |
| --- | --- | --- |
| `src/features/positions/PositionEditor.tsx` | 慢删与慢存/列表刷新存在竞态：连点「确认删除」触发双请求、`positions.list()` 乱序回写、删除 A 返回误清正在保存的 B、`importPosition` 慢读晚到覆盖新局面、`loadRecordPly` 将空字符串 `Number('')` 当第 0 手；「分析中…」原生 `disabled` 导致键盘焦点丢失；`notice` 随节点同挂读屏不稳定 | 细化 `deletingId` 与 `saveBlocked`/`deleteBlocked` 互斥；列表请求引入单调 `listReqId`；`importPosition` 核对导入序号与 `selectionEpoch`；拒绝对空白 `ply` 载入；分析中改用 `aria-disabled`；`notice` 放入常驻 `role="status"` 容器 |
| `src/features/sharing/*` & `src/sharing/link.ts` | `SharePreview` 在 `saveState === 'memory'` 时「保存」按钮仍可点；`ShareLinkDialog` 切换分享选项或重选后旧异步剪贴板结果覆盖新状态，且复制成功无读屏播报；`decodeEnvelope` 对版本与载荷字符、UTF-8 合法性校验偏松 | 禁用 `saveState === 'memory'` 下的保存按钮；`ShareLinkDialog` 增加 `copyEpoch` 并补充 `sr-only` 成功播报；`createReplayPositionShare` 包 `try/catch`；收紧正整数版本、Base64Url 字符集及 fatal UTF-8 解码校验 |
| `src/features/learn/*` | `PracticeBoard` 在 `hints` 为空时直接读 `practice.hints[0]` 可能为 `undefined`，点「重试」卸载时未交接焦点；`StepView` 切课或切步时 `frame` 未复位越界 | 兜底回退至 `goalHint(practice.goal)`；「重试」点击前登记焦点交接至 `promptRef`；`StepView` 在 `step` 变更时重置 `frame = 0` 并限制 `shownFrame` 上界 |
| `src/lib/*` | `sound.ts` 在上下文 `closed` 后不会重建，且构造/节点调用异常可能外泄；`routes.ts` 未校 `seq` 安全整数上界；`useFlushOnHide.ts` 未吞除隐藏页 `flush()` 的未捕获拒绝 | 检测 `state === 'closed'` 自动重置上下文并包裹 `try/catch`；校验 `Number.isSafeInteger(seq)`；`void flush().catch(() => {})` |

## 四、外壳、棋盘、弹窗与复盘界面（第 4 批）

| 模块 / 文件 | 查出问题 | 处置 |
| --- | --- | --- |
| `src/features/shell/lazyPage.ts` | 首次分块加载 reject 后，`React.lazy` 缓存拒绝状态且 `loading` 未重置，后续无法通过 `preload()` 恢复 | 抽出 `makeLazy()` 与 `ensureLoading()`；仅在 `failed` 后的显式 `preload()` 调用中重置 `Lazy` 并重拉，避免渲染阶段无限重挂并允许恢复 |
| `src/components/AppErrorBoundary.tsx` | 捕获非 `Error` 抛出物时读取 `error.message` 可能渲染异常或丢失详情 | `getDerivedStateFromError` / `componentDidCatch` 接收 `unknown` 并统一转为 `Error(String(error))` |
| `src/components/board/Board.tsx` | 悬停点直接落子或切换只读/编辑模式且无 `mouseleave` 时 `hover-stone` 残留；自动回焦未加 `preventScroll: true`；纯装饰 SVG 组缺 `aria-hidden` | 增加 `interactive && !editMode && board[...] === 0` 门控；焦点恢复传 `{ preventScroll: true }`（复核后改为只在从 body 接回时传，见第七节）；为坐标、胜线、棋子、标记装饰组补充 `aria-hidden="true"` |
| `src/components/ui/Modal.tsx` | `besideRef` 同步晚于 `useLayoutEffect` 测量；锚点宽 `0` 时仍按 `0 + SIDE_GAP` 侧停；`open` 期间由 `'bottom'` 切至 `'center'` 仍残留侧停内联样式 | `besideRef` 同步改用 `useLayoutEffect`；锚点 `width <= 0 \|\| right < 0` 时回退居中；改由 `activeSide = dock ? side : null` 控制侧停样式 |
| `src/components/ProgressPersistBanner.tsx` & `src/features/shell/AppHeader.tsx` | 进度失败条点击「重试」后若当次恢复成功被卸载，焦点落回 `document.body` | 由实际持有 `useLearnStore` 订阅的 `HeaderNotices` 接入 `useFocusHandoff`，重试成功后~~将焦点交给顶栏主题切换按钮~~（所有者改判：交给正文 `<main>`，见第七节；失败留在原按钮上） |
| `src/features/review/*` | `ReplayBoard` 自动播放中点「分享棋谱」或「从这里继续对弈」未先暂停；`GameLibrary` 删除并发无锁；`DataManagementPanel` 慢文件后返回覆盖后选预览、确认导入缺同步锁；`download.ts` 未在 `try/finally` 中清理 URL | 点分享/继续对弈前自动暂停播放；~~`GameLibrary` 加 `deletingRef`~~（复核后撤回）；`DataManagementPanel` 增加 `previewSeqRef` ~~与 `importingRef`~~（复核后撤回）；~~`downloadJsonText` 使用 `try/finally` 释放节点与 ObjectURL~~（复核后撤回） |

## 五、质量门禁加固（第 5 批）

- `quality/baseline-guard.mjs`：纳入 `bench/baseline.json` 逐提交防放宽检查（禁止删文件、删局面行、关闭 `gated: true`、删除 `invariants.threat`/`vct` 条目）。
- `quality/tests.ratchet.mjs`：读取 `vitest-report.json` 时阻断 `success === false` 或 `numFailedTests > 0` 的失败报告混过条数校验。
- `bench/gate.mjs`：在 `assertBaselineShape` 中补充 `invariants.evaluateCalls` 与 `invariants.analysisPoints` 的数字类型校验。
- `quality/coverage.ratchet.mjs`：校验量测产物 `measured.measurements` 必须为非空数组，异常结构直接失败关闭。

## 六、文档同步、验证读数与不改动边界

- 同步修正 `docs/AI_ENGINE.md` 中的应用版本与构建来源记录、`src/store/useGameStore.ts`（`五项` 载荷字段注释）、`src/features/learn/LearnScreen.tsx`（与 `navigationStore` 一致性说明）以及 `src/components/ui/Modal.test.tsx`（消除与既有还焦用例矛盾的早期说明）；同步 `docs/ROADMAP.md` 与 `docs/TEST_REPORT.md`（「〇之三十八」）。
- 完整验收结果见 [TEST_REPORT.md](../TEST_REPORT.md)「〇之三十八」。本次不更改 `ENGINE_VERSION`（仍为 `search-1`），未运行线上部署与 `yarn ui:probe` 跨浏览器截图对比（若后续改版或发布再按发布清单一并执行）。

## 七、复核与二次整改（2026-12-08）

上面六节是第一轮整改的作者自述，当时**没有提交**。2026-12-08 对这批未提交改动另开五路只读复核（持久化与传输；store / core / ai；功能界面；外壳、组件与 lib；闸门与文档），每条声称的问题都回到 `cd53a16` 上找触发步骤，每条新测试都在副本里撤掉修复看它红不红。结论与处置：

**复核查出、已修**

| 位置 | 问题 | 处置 |
| --- | --- | --- |
| `Board.tsx` 自动回焦 | 第一轮给所有自动回焦都加了 `preventScroll`，方向键在格子间移焦点也走这一路：320×256（约 400% 缩放）下从天元按 7 次 ↓，焦点格底边落在 277px，超出 256 的视口 | 只在从 body 接回焦点时不滚；焦点本来就在格子上时照常滚。新增 Playwright 用例 `a11y.spec`「高倍缩放下方向键把焦点移出视口，页面跟着滚过去」，撤修复即红 |
| `PositionEditor.tsx` 提示播报区 | 常驻的 `role="status"` 用了 `empty:hidden`：没有提示时是 `display:none`，不在读屏树里，第一条提示照旧可能不播 | 改 `empty:absolute`（与 `ShareLinkDialog` 同一写法） |
| `settingsStore.ts` `restoring` 守卫 | 恢复期间无论成败都不碰欠账：先写失败、回滚那一下写成功时，存储与内存已一致，「偏好没存上」却留着；第一轮还把原有的「storage 事件时写入恢复、欠账清零」用例改成了另一个场景，原场景不再有覆盖 | 守卫只拦「恢复期间写失败」，写成功照常清欠账；原用例恢复，另加「回滚写成功」用例（撤修复即红） |
| `quality/tests.ratchet.mjs` | 含失败用例的报告混进来时，报错标题仍是「安全网变小了」，还建议去改基线 | 单独报「这份报告来自一次没全绿的运行」并直接退出 |
| `quality/baseline-guard.mjs` | 某提交里 `bench/baseline.json` 写坏时抛堆栈；`gated` 为字符串时报错文案显示成「true → true」 | 解析失败给出可读说明（退出码 2）；文案改 `JSON.stringify` |
| 注释 | `lazyPage.ts`「同一页只下一次」、`PageBoundary.tsx`「刷新是唯一可靠的恢复」、`positions.ts` 降级保存「发一个兜底号」与代码不符 | 按现行代码改写 |

**所有者裁定（2026-12-08）**

1. 认输清掉 AI 报错、切步重置演示进度、分享页内存态禁用保存、复制成功额外播报——四处行为变化**全部保留**。
2. 进度重试成功、提示条卸载后，焦点交给**正文 `<main>`**（与换页时 `PageShell` / `BattleScreen` 同一落点；本项目的 `h1` 不可聚焦，`<main tabIndex={-1}>` 就是「主区」的落点），不交给主题切换按钮：后者会跳过页面放进顶栏的按钮，连按两下回车会误切主题。
3. 空棋谱备份跳过 `importMany` 并报告「已写入数据库」——**撤回**到 0.7.7：库打不开时报告不实，收益又极小。
4. 基准基线里 `bench/gate.mjs` 只做判等的字段（各行 `depth` / `nodes` / `budgetMs`、`maxBudgetRatio`、威胁与 VCT 不变量、`evaluateCalls` / `analysisPoints`）**任何改动都要带 `[baseline-down]`**。副本实测：改 `nodes`、改 `found`、改 `evaluateCalls`、改 `maxBudgetRatio` 均被拦（退出 1）；只调行序与键序放行；带标记放行；JSON 写坏退出 2。

**复核后撤回的多余改动**（`cd53a16` 上没有触发路径，或新测试在 `cd53a16` 上照样绿）：`GameLibrary` 的 `deletingRef`（它还会把另一条的「确认删除」静默吞掉）及其用例；`DataManagementPanel` 的 `importingRef`（`disabled={busy}` 早已挡住连点）及其用例；`download.ts` 的 `try/finally`；`threat.ts` 的 `inBounds`（越界本来就返回假）及其用例；`settingsStore` 的 `storageArea` 检查。

**补的测试缺口**：`link.ts` 的 base64url 字符集（换回 `+` / `/`、字节与校验和不变）与严格 UTF-8（标题里塞 0xff、重算校验和）各一条，在 `cd53a16` 的 `link.ts` 上都红；`PositionEditor`「删除在飞期间另存新局面」改成载入棋谱手数后另存一条新记录，在 `cd53a16` 上红（原写法更新的是已有记录，测不出差别）。

**核实为真、保留的**：引擎两处（`search.ts` 叶子不查表、`threat.ts` 候选延后生成）经 81 个局面的确定性探针，改前改后选点、分数、深度、节点数、`ttHits`、VCF/VCT 结果逐字节相同，`ENGINE_VERSION` 不变（推理见 `AI_ENGINE.md` §置换表）。持久化层没有发现回归，0.7.7 的「兜底库空了才释放」「`drainedSeqs` 链式改道」都还在；`positions.ts` 的 v1 记录补写成 `createdAt: null` 后从列表消失是这一轮最重的真问题，修复正确。

**仍未覆盖、知情即可**：`positions.ts` 倒序去重与复用兜底号、`gameRecords.ts` 几处释放与检查，单独撤都不红、一起撤才红（互为冗余的防御）；`Board` 四处装饰 `aria-hidden`、`browserEngine` 的 `messageerror`、`Modal` 锚点宽 0 回退居中没有专门用例。

验证读数见 [TEST_REPORT.md](../TEST_REPORT.md)「〇之三十八」末尾的复核段。
