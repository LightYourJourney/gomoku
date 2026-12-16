# Phase 13B.0 — search-3 性能基线与搜索流程图

> **结论先行：本机在高负载状态下完成了完整可复现的诊断基线，但尚未建立“干净环境性能基线”。**
> 正式结果 `meta.overloaded = true`（开始 27.92 / 23.02 / 37.27，结束 25.87 / 23.86 / 36.81；8 核，1/5/15 分钟窗口全部高于核数），因此本文件所有真实时钟耗时、P90/P95 与超时率只能作为**高负载行为诊断**，不能当作 search-3 的常态性能，也不能与 Phase 13A 的读数直接比较。
>
> 性能测量代码、局面、原始记录与复现命令已经固化；在满足 `meta.overloaded = false` 的空闲机器上重跑 `EVAL_MODE=baseline13b` 即可获得正式干净基线，无需改代码。
>
> 引擎版本：`search-3`；应用版本：`0.12.1`；代码基线：`fe89041`（Phase 13A）＋本阶段新增脚本（运行元数据记录 `dirty: true`）。

> **后续补充（2026-12-16 09:44 UTC，Phase 13B.1 改动前）**：同一命令在低负载窗口重跑成功，环境判定 **clean**（1/5/15 分钟负载开始 `6.61/3.61/2.78` → 结束 `7.86/4.45/3.13`，`meta.overloaded=false`），结果归档为 [`runs/2026-12-16_09-44-24-273-phase13b-baseline.json`](runs/2026-12-16_09-44-24-273-phase13b-baseline.json) / [`.md`](runs/2026-12-16_09-44-24-273-phase13b-baseline.md)，并用作 Phase 13B.1 的修改前对照（见 [RESULTS.md](RESULTS.md)）。本文件下方 13B.0 正文与 07:16 高负载原始数据保持历史原样。
> 本阶段**没有修改** `src/ai`、`src/core`、难度参数、`ENGINE_VERSION`、UI 或公开接口；`src/` 的 `git diff` 为空。

---

## 1. 实际运行环境

| 项 | 值 |
| --- | --- |
| 机器 | Apple M3 × 8 逻辑核，16 GiB 内存 |
| OS | macOS 27.2.1（Darwin 27.2.0，arm64） |
| Node.js / Yarn | v26.15.0 / 1.22.22 |
| V8 | 14.6.202.34-node.58 |
| 浏览器 / Worker | 本基准在 Node 中直接调用与 `worker.ts` 相同的 `searchBoard` 路径；未在真实浏览器 Worker 中计时（见 §2、§6） |
| 运行时间 | 2026-12-16 07:16–07:17 UTC（本地 15:16–15:17） |
| 负载（开始，1/5/15 min） | **27.92 / 23.02 / 37.27** |
| 负载（结束，1/5/15 min） | **25.87 / 23.86 / 36.81** |
| `meta.overloaded` | **true**（CPU 核数 8） |
| 其他明显占用 CPU 的进程 | 多个 `claude` 会话、VS Code/Code Helper、Chrome、iTerm2、WindowServer、Python、MediaAnalysis 等；未终止、未调整其他进程，也未修改 `overloaded` 判定标准 |
| 复现命令 | `EVAL_OUT_DIR=docs/ai-research/phase13b/runs EVAL_MODE=baseline13b EVAL_PERF_REPEATS=3 yarn eval` |
| 原始数据 | [`runs/2026-12-16_07-17-46-666-phase13b-baseline.json`](runs/2026-12-16_07-17-46-666-phase13b-baseline.json) ／ [`.md`](runs/2026-12-16_07-17-46-666-phase13b-baseline.md) |
| 评测器代码指纹 | `abd39507fdb8aaf5`（`bench/eval/*.ts` 内容；不含 `bench/profile/phase13b*.ts`，剖析脚本范围说明见 runs/README） |

运行期间多次检查 `uptime`，1 分钟负载曾从 170+ 回落到个位数，但 5/15 分钟窗口始终高于 8；按现有 `meta.ts` 标准仍判为 overloaded。本次没有为了获得“好看”的基线而降低标准，也没有把高负载数据包装成干净结论。

### 尚未完成的干净基线

以下条件满足后重跑即可（输出不会覆盖旧文件，按时间戳新建）：

1. `uptime` 的 1/5/15 分钟负载均明显低于 8（建议 < 4），且 `yarn eval` 自身运行期间不并发其他重任务；
2. 运行 `EVAL_OUT_DIR=docs/ai-research/phase13b/runs EVAL_MODE=baseline13b EVAL_PERF_REPEATS=3 yarn eval`；
3. 检查新结果的 `meta.overloaded === false` 且 `environmentQuality === 'clean'`，再更新本文件/基线摘要。

---

## 2. 实际搜索调用链与流程图

仓库中**没有** `src/workers/` 目录；Worker 外壳位于 `src/ai/worker.ts`、`src/ai/browserEngine.ts` 与 `src/ai/lanes.ts`。实际一次 AI 请求的执行顺序如下：

```text
[UI / store 调用]
  -> createAiEngine.search(request)                  [src/ai/engine.ts]
       登记 pending(requestId)；调用注入的 post(request)
  -> post 由 createLaneEngine 注入                     [src/ai/lanes.ts]
       按 request.purpose 选车道（play / read）
  -> playLane.post(request)
       若上一请求仍在飞：terminate Worker、取消旧请求
       Worker 未创建则 spawn 新 Worker（warmUp 会提前创建 play Worker）
       worker.postMessage(request)  ── 结构化克隆 board + 元数据 ──┐
                                                              │
[Worker 线程 src/ai/worker.ts]                                 ▼
  -> scope.onmessage -> chooseMove(request)          [src/ai/search.ts]
       1) params = DIFFICULTY_PARAMS[difficulty]
       2) options = searchOptionsFor(params, { budgetMs, diagnostics: purpose==='hint' })
       3) startedAt = Date.now(); searchBoard(board, player, options, Date.now)
            │
            ▼
        runSearch(board, player, options, now):      [src/ai/search.ts]
          a. own = board.slice()（不改输入）
          b. diagnostics? computeUrgency + buildSuggestions（仅 hint/analyze 诊断路径，play 默认不走）
          c. 空盘捷径 -> CENTER（opening，depth 0/nodes 0）
          d. candidates = candidateMoves(own)         [src/ai/candidates.ts]
               遍历所有非空格，取半径 2 邻域空位（Uint8Array seen + Point[]）
          e. 无候选 -> no_move
          f. 己方有 isWinningPoint -> win 捷径（depth 0/nodes 0）
          g. 对方有 isWinningPoint -> 对堵点跑 bestGreedy -> block 捷径
          h. deadline = startedAt + options.budgetMs
          i. 若 threatPlies > 0：
               findForcedWin(own, player, {
                 maxPlies: threatPlies, allowThrees: threatThrees,
                 deadline: startedAt + floor(budgetMs * 0.35), now
               }) -> 命中则直接返回 reason='win', depth=0, nodes=forced.nodes
                  （VCF 命中是 reason='win' 且 nodes>0；规则捷径 nodes=0）
          j. 创建 SearchContext：
               - createIncrementalEvaluator(own)       [src/ai/incrementalEvaluate.ts]
               - createTranspositionTable()（transposition=true）[src/ai/transposition.ts]
               - killers[maxDepth+2][2]
               - computeKey(own, player)
               - greedy = bestGreedy(own, candidates)
          k. 迭代加深 depth = 1 .. options.maxDepth：
               searchRoot(own, player, key, depth, ctx, hint)
                 - orderMoves(own, candidateMoves(own), player, width, ctx, 0, hint)
                     * 每个候选先 analyzeFast(board, point, player)
                       一旦 five -> 立即返回 winNow（不会给剩余候选打分）
                     * 再 analyzeFast(board, point, opponent)
                     * threatScoreWith(board, point, player, mine)
                       + threatScoreWith(board, point, opponent, theirs)
                       + tableMove 1,000,000 / killer 500,000 加分
                     * 记 priority：对方 five=2；己方 winningPoints>=2=1
                     * Array.sort 降序，slice(0, width)
                     * 若截断漏掉 strongest 优先级的着法，替换末位
                 - 对 kept 顺序：落子 + evaluator.place + 生成 childKey
                     -> negamax(board, opponent, childKey, depth-1, ply+1, -Infinity, -alpha, ctx)
                       * ctx.nodes++；hasExpired 检查 now() >= deadline
                       * depth<=0 -> settleLeaf（增量成五点标记、强制应手最多 4 步）
                       * depth>=1 -> tt.probe（深度足够才返回分数/界）；
                         tt.moveFor 取上一层最佳着法只用于排序
                       * orderMoves（同上）-> winNow 返回 WIN_SCORE - ply
                       * 遍历候选：落子 + evaluator.place；递归；undo
                       * lowerBound >= beta 时记录 killer；按 alpha/beta 写 TT
                     -> evaluator.undo + 撤销棋子
                   * 若 hasExpired 返回 null -> 丢弃该层，reason='timeout'
                   * hint = 该层最佳着法
          l. 返回 SearchOutcome { move, score, depth, nodes, ttHits, reason, diagnostics }
       4) chooseMove 组装 SearchResponse（elapsedMs = Date.now()-startedAt）
  -> worker.postMessage(response) ── 结构化克隆响应 ──┐
                                                      │
[主线程]                                              ▼
  -> playLane 过滤已终止的 Worker 事件
  -> engine.handleResponse(response)
       按 requestId 兑现 pending Promise；未知 requestId 丢弃
  -> store 再按 requestId/gameVersion 闸门决定是否落子
```

### 取消、超时与 Worker 调度

- **超时是协作式的**：`negamax` 每个节点、`searchRoot` 的候选循环、VCF 的 `attack`/`searchForcing`/`timeUp` 都会读注入的 `now()` 并检查 deadline；不会在节点计算中途强制打断。`searchBoard` 使用 `Date.now`，测试与固定深度剖析可注入假时钟。
- **取消是终止式**：主线程 `cancel(requestId)` 会拒绝 pending Promise 并调用 `lanes` 的 `abort`；落子车道对在飞请求直接 `worker.terminate()` 并在下一次请求重建 Worker。只读车道（hint/analyze）串行排队：取消队首会终止并重建 Worker、重发队列剩余请求；取消队尾只划掉记录，迟到响应因 `requestId` 不匹配被 `engine.handleResponse` 丢弃。
- **Worker 通信量**：请求携带 `board`（`Uint8Array(225)`）与元数据；响应携带着法/分数/深度/节点/耗时/候选/紧急度。Node `structuredClone` 代理测得请求中位 **2.38 µs**（min/max 2.21–2.54 µs）、响应中位 **2.47 µs**（min/max 2.31–3.17 µs）（见 [PROFILING.md §5.1](PROFILING.md)）；相对 250–2600 ms 预算可忽略。浏览器真实 Worker 启动与调度未在本次 Node 基准中测量（`warmUp()` 在应用挂载时提前建好落子 Worker，消除首手冷启动）。

---

## 3. 基线设计：复用了什么、调整了什么

### 3.1 复用 Phase 13A 框架

- 引擎调用统一走 `bench/eval/engine.ts` 的 `runEngine`（与生产 `chooseMove` 使用同一个 `searchOptionsFor` + `searchBoard`，真实时钟正式难度）。
- 元数据、环境负载判定、非覆盖式结果写入使用 `bench/eval/meta.ts`；统计使用 `bench/eval/stats.ts`（最近秩分位数）；算杀探针使用 `findForcedWin`，与主搜索分开计时。
- 独立规则扫描（`bench/eval/prover.ts` 的 `hasFive` / `winningPoints`）在构造局面时确认：8 个局面都**无五连、双方均无立即成五点**，因此样本不会落入空盘 / 一手成五 / 必防这样的规则捷径。

### 3.2 局面与样本分配（为什么从 6/90/30 变为 8/120/40）

Phase 13A 性能基准有 6 个工作负载（Opening 2、Middle 2、End 1、shortcut 1）× 5 档 × 3 次重复 = 90 次主搜索，以及 6×5 = 30 行算杀探针。但 Phase 13B.0 要求四类（Opening / Middle / Tactical / Near-full）且**每类尽量多个棋盘**；原 6 个局面里 Tactical 没有独立类别、Near-full 只有 1 个棋盘，还有一个 shortcut-direct-win 局面只走一手成五捷径。

本次调整为 **8 个局面 × 5 档 × 3 次重复 = 120 次运行样本**（其中 `search/timeout` 102 次、VCF 命中 18 次），算杀探针仍按“每档每局面一次”设计，变为 **40 行**（入门/初级 `threatPlies=0` 共 16 行为未启用占位行；中/高/专家共 24 行启用）。`meta.sampleSize = 144`（120 次运行样本 + 24 行启用的算杀探针；16 条占位行不计入实际样本）。理由：满足四类各两个不同棋盘的要求，同时保留 3 次重复与全五档；新增局面不改变任何引擎行为。

P90/P95 在每档 24 个样本、每类别仅 6 个样本下只作描述性读数。注意每档 24 个是“8 棋盘 ×3 重复（或 2 棋盘 ×3 重复）”的**伪重复**，有效独立棋盘只有 8 / 2 个；不把它们当作 24 个独立棋局样本。

| 局面 | 类别 | 轮到 | 根候选数 | 来源与说明 |
| --- | --- | --- | --- | --- |
| `opening-adjacent` | Opening | 黑 | 28 | 黑天元、白贴身应一手（沿用 Phase 13A `performance.ts`） |
| `opening-diagonal` | Opening | 黑 | 32 | 黑天元、白斜向应手（沿用 Phase 13A `performance.ts`） |
| `quiet-midgame` | Middle | 白 | 81 | Phase 13A 题库中的安静中盘，双方各五子 |
| `middle-real-ply6` | Middle | 黑 | 46 | 由 `replay()` 重建的真实对局前 6 手（沿用 `bench/profile/workloads.ts` 的 real-game-ply6） |
| `four-three-truncation` | Tactical | 黑 | 174 | Phase 13A 四三截断专项题（8 个重叠强威胁诱饵 + 角部诱饵） |
| `four-three-basic` | Tactical | 黑 | 58 | Phase 13A 干净四三题；目标并列第一但低档仍会走错 |
| `nearly-full-8-holes` | Near-full | 白 | 8 | `nearlyFullBoard()` 默认 8 个空位（构造上无五连） |
| `nearly-full-4-holes` | Near-full | 黑 | 4 | `nearlyFullBoard(custom 4 holes)`，更极端的满盘扫描样本 |

每个局面在构造时都会检查：无五连、双方无立即成五点、候选数 > 0（`bench/eval/phase13b-baseline.ts` 的 `validateWorkload`）。逐次搜索记录（`rows`）包含：局面/类别/难度/重复号/轮到谁、引擎版本、Node/平台、运行前 1/5/15 分钟负载、完整搜索配置（width/maxDepth/budgetMs/threatPlies/threatThrees/transposition）、根候选数、候选宽度、最终着法与坐标键、合法判定、`reason`、实际深度、节点数、置换命中、引擎耗时与墙钟耗时、`timeoutClass`、`timedOut`、`budgetTouched`、`fallbackDepth0`、`vcfHit`（`reason='win'` 且 `nodes>0`）与异常字段。

### 3.3 统计口径

- **全部运行样本**：本次 8 个局面都无规则捷径，因此所有 120 次都是真实搜索调用；其中 VCF 命中的 18 次（`reason='win', depth=0, nodes=3–5`）保留在“全部”统计里，因为它们对应用户实际等待。
- **主搜索样本**：只统计 `reason` 为 `search` / `timeout` 的样本，排除算杀命中。中/高/专家各 18 次；入门/初级无 VCF，仍为 24 次。
- `budgetTouched`：样本超时，或引擎返回耗时 / 墙钟耗时 ≥ 该档预算。
- `timeoutClass` 复用 Phase 13A `goals.ts` 的 `timeoutClassOf`（同一实现，非复制）：`timeout-completed-depth`（有已完成层）、`timeout-fallback-depth0`（零层贪心兜底）、`shortcut`、`none`、`search-depth0`。
- 分位数采用最近秩（nearest-rank）。

---

## 4. 基线结果（高负载诊断）

原始数据：`runs/2026-12-16_07-17-46-666-phase13b-baseline.json`。所有 120 次运行合法率 **100%**、引擎异常 0、规则捷径 0、零层兜底 0；总计 **15 次超时**，全部为 `timeout-completed-depth`（高级 3 次、专家 12 次）；算杀命中 18 次（中/高/专家各 6 次，全部来自两个 Tactical 局面）。

### 4.1 各难度汇总（全部运行样本，每档 24 次）

| 档位 | 合法率 | P50 ms | P90 ms | P95 ms | 最大 ms | 平均节点 | 平均深度 | 超时率 | 完成层 / 兜底 | VCF 命中 | 触及预算 | 配置（宽/深/预算/算杀） |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 入门 | 100% | 1 | 3 | 4 | 5 | 11.5 | 1.00 | 0% | 0 / 0 | 0 | 0 | 6 / 1 / 250ms / 关 |
| 初级 | 100% | 10 | 33 | 34 | 41 | 54.1 | 2.00 | 0% | 0 / 0 | 0 | 0 | 10 / 2 / 500ms / 关 |
| 中级 | 100% | 103 | 219 | 221 | 250 | 416.6 | 3.00 | 0% | 0 / 0 | 6 | 0 | 10 / 4 / 1000ms / 5 手 |
| 高级 | 100% | 178 | 1600 | 1600 | 1601 | 5044.4 | 4.38 | 12.5% | 3 / 0 | 6 | 3 | 12 / 6 / 1600ms / 9 手 |
| 专家 | 100% | 385 | 2600 | 2601 | 2601 | 11815.3 | 5.00 | 50.0% | 12 / 0 | 6 | 12 | 14 / 8 / 2600ms / 13 手 |

**读法**：专家 P50 为 385 ms，是因为 24 个样本里有 6 个 Tactical 算杀命中（1–8 ms）和 6 个 Near-full 快速完成（P50 64 ms、最大 385 ms）；在真正进入主搜索的 18 个样本里，专家 P50/P90/P95 为 2600/2601/2601 ms，超时率 66.7%（12/18），全部保留已完成层（全部 depth 6），没有任何零层兜底。高级主搜索超时率 16.7%（3/18）。

主搜索样本（排除算杀命中）：

| 档位 | 样本 | P50 ms | P90 ms | P95 ms | 最大 ms | 平均节点 | 平均深度 | 超时率 | 完成层 / 兜底 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 入门 | 24 | 1 | 3 | 4 | 5 | 11.5 | 1.00 | 0% | 0 / 0 |
| 初级 | 24 | 10 | 33 | 34 | 41 | 54.1 | 2.00 | 0% | 0 / 0 |
| 中级 | 18 | 128 | 221 | 250 | 250 | 554.3 | 4.00 | 0% | 0 / 0 |
| 高级 | 18 | 1228 | 1600 | 1601 | 1601 | 6724.3 | 5.83 | 16.7% | 3 / 0 |
| 专家 | 18 | 2600 | 2601 | 2601 | 2601 | 15752.3 | 6.67 | 66.7% | 12 / 0 |

实际完成深度分布（全部运行样本）：

- 入门：1 层 ×24
- 初级：2 层 ×24
- 中级：0 层 ×6（Tactical VCF 捷径），4 层 ×18
- 高级：0 层 ×6（Tactical VCF），5 层 ×3，6 层 ×15
- 专家：0 层 ×6（Tactical VCF），6 层 ×12，8 层 ×6（Near-full）

### 4.2 不同局面阶段 × 难度（每格 6 个样本，仅诊断）

| 难度 | Opening P50 / 最大 / 超时 | Middle P50 / 最大 / 超时 | Tactical P50 / 最大 / VCF | Near-full P50 / 最大 / 超时 |
| --- | --- | --- | --- | --- |
| 入门 | 1 / 3 ms / 0 | 2 / 3 ms / 0 | 2 / 5 ms / 0 | 1 / 1 ms / 0 |
| 初级 | 5 / 7 ms / 0 | 7 / 11 ms / 0 | 19 / 41 ms / 0 | 17 / 33 ms / 0 |
| 中级 | 176 / 221 ms / 0 | 128 / 250 ms / 0 | 2 / 8 ms / 6 命中 | 17 / 219 ms / 0 |
| 高级 | 1350 / 1600 ms / 1 | 1286 / 1601 ms / 2 | 2 / 5 ms / 6 命中 | 42 / 178 ms / 0 |
| 专家 | 2600 / 2601 ms / 6 | 2600 / 2601 ms / 6 | 2 / 6 ms / 6 命中 | 64 / 385 ms / 0 |

按类别的关键观察（n=6，仅描述现象）：

- **Opening / Middle**：中高难度主要花在迭代加深主搜索上；专家档在两类 12/12 全部触及 2600 ms 预算，完成层数全部为 6（目标上限 8 层）。高级 Opening 1/6 超时（depth 5）、Middle 2/6 超时（depth 5）。
- **Tactical**：两个四三题在中等以上都被 VCF 以 `reason='win', depth=0` 命中（3–5 节点，约 1–8 ms，18 个命中行总范围），完全没有进入主搜索；这掩盖了排序缺陷，也解释了 Tactical 延迟分布几乎为 0。低档关闭 VCF，在 2–41 ms 内完成 1/2 层并走错（Phase 13A 已记录）。
- **Near-full**：候选只有 4–8 个，但中/高/专家均能在预算内完成深度上限（4/6/8 层）；专家 6/6 完成深度 8（P50 64 ms、最大 385 ms），没有超时。它慢在**棋盘扫描**而不是分支搜索，见 [PROFILING.md](PROFILING.md)。
- **与 Phase 13A 的差异**：Phase 13A 性能基准的专家搜索超时率 75%（9/12 搜索样本）、P50 2600 ms，但那组 6 个局面中 Tactical 与 Near-full 构成不同、负载也更高；本次 Tactical 用算杀命中快速返回、Near-full 完成 8 层，因此混合后专家超时率降到 50%（12/24 全样本，或 12/18 主搜索样本）。**这是局面组合和负载不同的结果，不能解读为引擎变快或变慢。**

### 4.3 算杀独立探针

- 非 Tactical 的 6 个局面（Opening、Middle、Near-full）在中等/高级/专家均返回“未找到”，**每次只消耗 1 个节点**；每次调用 `candidateMoves` 2 次、`analyzeFast` 8–120 次（来自 CPU Profile `vcfProbes[].calls`；基线探针 JSON 不记录调用次数）；本次基线探针墙钟 0.11–0.75 ms（另一次负载更高的采样剖析运行到 1.6–4.0 ms），相对 350–909 ms 的算杀预算可忽略。
- 两个 Tactical 局面：上界 5/9/13 手都命中 `(5,7)`，手数 5，节点 3–5；本次基线探针耗时约 0.85–3.83 ms（高负载下墙钟会跳；四三专项记录中单次探针最高 65 ms，不能引用绝对毫秒）。无探针触及 35% 预算上限。

---

## 5. 搜索流程图中的关键计数/语义提醒

1. `candidateMoves` 每次从所有已落子出发扫描 5×5 邻域，而不是增量维护；每层节点都会重新生成。
2. `orderMoves` 通常对候选逐一打分（双方各一次 `analyzeFast` + `threatScoreWith`），除非己方在某候选上立即成五（`mine.five`）提前返回 `winNow`，不会给剩余候选打分；然后 `slice(0, width)`。截断保护只在“必防点/己方双成五点会被全部截掉”时替换末位。
3. 叶子取分走增量评估器 `score(player)`，**不调用** `evaluateBoard`（后者在搜索里恒为 0 次）；叶子先 `hasFivePoint` 结算双方立即成五，再最多强制应手 4 步。
4. 搜索根节点**不写**置换表；内部节点只在 depth ≥ 1 且未超时时写表，深度不足的表项仍可提供排序用最佳着法。
5. VCF 在主搜索**之前**运行，预算上限 35%；命中即返回 depth 0/nodes=findForcedWin 节点数的 `win`，不进入主搜索。VCT 实现存在但 `threatThrees` 五档全为 false。
6. 真实时钟下 `timeout` 返回已完整搜完的最后一层；`depth=0` 才是贪心兜底。

---

## 6. 本基线的局限与未验证项

- **不是干净性能基线**：负载 23–37（且运行前后有更大波动）下，毫秒数和超时率只代表“这台机器在这种负载下”的行为；不能推断空闲机器上的 P90/P95、完成深度或专家实际能搜多深。等待低负载重跑之前，不应据本表调整难度预算。
- **样本量与伪重复**：每档 24 次（8 棋盘 ×3 重复）、每类别 6 次（2 棋盘 ×3 重复）；有效独立棋盘只有 8 / 2 个，P90/P95 是描述统计；`budgetTouched` 与超时率高度相关。
- **局面分布有限**：8 个局面是构造/复用局面，Tactical 与 Near-full 属 `synthetic`（不可由合法手顺到达）；不是完整对局分布抽样。
- **仅 Node 同进程路径**：没有在浏览器 Worker/主线程测量 `postMessage` 调度、Worker 冷启动或真实 UI 等待；Node `structuredClone` 只是代理下界。`purpose='hint'/'analyze'` 的 diagnostics 路径（`computeUrgency`、`buildSuggestions`、`analyzePoint`/`analyzeDirection`）没有进入本基线或 CPU Profile，需另行测量。
- **未修改引擎**：本阶段没有实现任何优化，因此也没有“优化前 vs 优化后棋力”结论；所有改动仅为评测/剖析工具。
- **未重跑**：`yarn e2e`、`yarn bench:check` 未在本阶段重跑（无 UI/引擎改动；`yarn test` 已含新增评测器测试）。旧 `bench:check` 仍冻结跳过 hard/expert 行。

---

## 7. 复现与数据关系

- 基线原始 JSON/Markdown：`runs/2026-12-16_07-17-46-666-phase13b-baseline.*`
- 被取代的试跑（旧负载读数、旧格式/旧口径）保存在 [`runs/superseded/`](runs/superseded/)，不用于结论；见 [`runs/README.md`](runs/README.md)。
- 剖析与专项分析见 [PROFILING.md](PROFILING.md)、[BOTTLENECKS.md](BOTTLENECKS.md)、[OPTIMIZATION_OPTIONS.md](OPTIMIZATION_OPTIONS.md)。
