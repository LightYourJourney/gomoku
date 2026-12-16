# Phase 13B.0 — CPU Profiling 与独立验证

> 所有数据来自本次真实运行；正式 CPU 剖析运行于 Apple M3 × 8 核、Node v26.15.0，**处于高负载**（开始负载 19.18/20.99/37.27，结束 25.72/22.36/37.39，`overloaded = true`）。CPU 剖析与普通性能基线分开运行；热点解释以**采样命中占比**为主口径，并说明噪声与局限。
>
> 正式原始数据：
> - CPU 剖析：`runs/2026-12-16_07-16-36-109-phase13b-cpu-profile.json` / `.md` 及同时间戳 4 个 `.cpuprofile`
> - 独立微基准：`runs/2026-12-16_07-17-54-378-phase13b-micro.json` / `.md`
> - 四三专项：`runs/2026-12-16_07-16-49-245-phase13b-fourthree.json` / `.md`（见 [BOTTLENECKS.md](BOTTLENECKS.md)）
> - 被取代的早期试跑保存在 `runs/superseded/`，不用于结论
>
> 评测器代码指纹 `abd39507fdb8aaf5` 只覆盖 `bench/eval/*.ts`，**不包含 `bench/profile/phase13b*.ts`**；剖析脚本版本由 `commit`/`dirty` 与本文档记录保证。

---

## 1. 方法

| 项 | 做法 | 原因 |
| --- | --- | --- |
| 剖析器 | Node 内置 `node:inspector` 的 V8 CPU Profiler（复用 `bench/profile/inspector.ts`），采样间隔 100 µs | 不引入重量级依赖；不用函数内插计时避免改变内联/优化 |
| 项目 | `bench/profile/phase13b.profile.ts`（四类局面主搜索）＋ `phase13b-fourthree.profile.ts`（四三专项）＋ `phase13b-micro.profile.ts`（独立单价/内存/Worker 代理） | 三类数据分开，不与正式真实时钟基线混在一次运行里 |
| 主搜索配置 | 固定时钟（`() => 0`）、固定深度（8 个局面全部 depth 4；每类另取一个代表局面 depth 5）、**关闭 VCF**、开启置换表、hard 宽度 12 | 节点数确定、可复现；Tactical 题在 hard/expert 会被 VCF 直接短路，关闭 VCF 才能观察主搜索内部 |
| VCF | 单独 `vcfProbes`：固定时钟、不限时、`maxPlies=5/9/13`，先预热一次再记录；不计入主搜索份额 | 避免把 VCF 命中误当成主搜索热点；探针耗时是**墙钟**（`performance.now`），不是 CPU 时间 |
| 计数与采样分离 | 每类先跑一趟开启 `src/ai/metrics.ts` 计数器的运行，再跑一趟关闭计数器的采样运行；脚本断言两趟每个任务的**节点/深度/着法/分数/置换命中**全部一致 | 计数器调用不污染采样；完整结果一致说明测量未改变固定深度搜索路径/结果 |
| 每类独立 Profiler | 每个类别单独 `Profiler.start/stop` | 防止不同类别时长互相稀释份额 |
| 微基准 | 引擎函数单价使用 `process.cpuUsage`（user+system CPU 时间，**含本进程后台线程**），Worker 克隆用墙钟；强 GC 测堆增量 | 高负载下墙钟含调度空档，CPU 时间更适合比较单价；量级仍需谨慎 |

### 为什么主口径改为采样命中占比而不是 `timeDeltas`

现有 `bench/profile/inspector.ts` 的 `share` 用 `timeDeltas`（两次采样之间的墙钟差）归因。高负载下进程会被调度器抢占，采样间隔虽然设为 100 µs，但本次实际平均 `timeDelta` 达到 **367–728 µs/采样**（见下表“平均 timeDelta”），意味着大段未运行时间会被加到“下一个被采样函数”头上。直接证据：near-full 类别里 `node:inspector` 只有 **1 个采样命中**（`sampleShare` 0.1%），时间差占比却有 **11.0%**，显然是调度空档造成的假象。因此：

- **主口径**：`sampleShare = 函数采样命中数 / 总采样数`，用于所有结论；
- 原始 JSON 保留 `timeShare`/`selfUs` 作为追溯，并在文档中标注“参考”；
- 采样命中本身只估计相对 CPU 时间，**不是调用次数**；精确调用次数来自独立计数趟。共享机的高负载使点估计仍有采样噪声，不要过度解读 1–2 个百分点的差异。

---

## 2. 四类局面的任务与采样规模

每类任务（全部固定 depth 4；标 @5 的为代表局面追加 depth 5）：

| 类别 | 任务（局面@深度） | 节点合计 | 采样数 | 平均 timeDelta µs/采样 | GC 样本 | program 样本 | 匿名帧样本 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Opening | opening-adjacent@4、opening-diagonal@4、opening-diagonal@5 | 7,125 | 4,768 | 694 | 0.5% | 1.3% | 8.7% |
| Middle | quiet-midgame@4、quiet-midgame@5、middle-real-ply6@4 | 5,213 | 5,657 | 728 | 0.7% | 1.4% | 9.5% |
| Tactical | four-three-truncation@4、four-three-basic@4、four-three-basic@5 | 3,497 | 2,931 | 367 | 0.3% | 1.5% | 8.6% |
| Near-full | nearly-full-8-holes@4、nearly-full-8-holes@5、nearly-full-4-holes@4 | 829 | 696 | 410 | 0.0% | 1.0% | 11.1% |
| **合计** | 12 个任务（计数趟 + 采样趟各 12，共 24 次运行；另有 24 次 VCF 探针运行，未纳入采样） | 16,664 | **14,052** | — | 74 | 191 | 1,280（9.1%） |

- 采样总量 14,052；函数样本 13,787（98.1%），GC 样本 74（0.53%），idle 0，program 191（1.36%）。
- 每类任务在计数趟与采样趟之间的节点/深度/着法/分数/置换命中逐一相等（脚本断言），未出现测量导致搜索偏差。

---

## 3. 模块/功能归属（采样占比，主口径）

> 归属按**函数自身**所在文件汇总；被 V8 内联成匿名帧的代码无法精确归属，单列为“匿名帧”。`board.ts`/`types.ts` 的辅助函数被候选生成、`analyzeRuns` 等共享，不能全部算给候选生成。

| 归属 | Opening | Middle | Tactical | Near-full | **全部类别合计** |
| --- | --- | --- | --- | --- | --- |
| 棋型识别 / 方向扫描 / 排序打分（`patterns.ts`） | **60.3%** | **62.7%** | **62.9%** | 6.8% | **59.1%** |
| 棋盘辅助（`board.ts`：`inBounds`/`idx` 等） | 12.5% | 13.6% | 14.4% | **34.5%** | 14.5% |
| 搜索递归 / 根搜索 / 叶子结算（`search.ts`） | 6.5% | 6.0% | 5.2% | 14.8% | 6.5% |
| 棋盘辅助（`types.ts`，匿名内联帧） | 5.2% | 5.6% | 5.4% | 6.0% | 5.4% |
| 候选生成（`candidates.ts`，`candidateMoves` 自身 5.12%） | 3.5% | 3.3% | 4.2% | **35.2%** | 5.1% |
| 局面评估（`evaluate.ts`） | 7.5% | 4.4% | 4.5% | 0.3% | 5.3% |
| 增量局面评估（`incrementalEvaluate.ts`） | 1.6% | 1.2% | 1.0% | 0.6% | 1.2% |
| 置换表（`transposition.ts`） | 0.7% | 0.6% | 0.5% | 0.4% | 0.6% |
| 调用计数轻量判空（`metrics.ts`） | 0.3% | 0.3% | 0.1% | 0.3% | 0.3% |
| GC 样本 | 0.5% | 0.7% | 0.3% | 0.0% | 0.5% |
| program 样本 | 1.3% | 1.4% | 1.5% | 1.0% | 1.4% |
| 其他 / 分析器噪声（node:inspector、task_queues 等，四舍五入） | 0.1% | 0.1% | 0.0% | 0.1% | 0.1% |

补充（**均为本次正式运行的精确分组值**）：
- 全部类别中，`patterns.ts` 59.1% 里 `scanDirection` 一项 39.0%、`analyzeFast` 7.4%、`threatScoreWith` 3.4%、`isOwn` 3.2%、`isEmptyAt` 3.2%、`analyzeRuns` 2.3% 等。
- 全部类别中，`search.ts` 6.5% 里 **`orderMoves` 自身 2.5% + `isKiller` 0.31%** 属于排序控制，`negamax` 3.0%、`settleLeaf` 等属于递归/叶子/根控制。
- **棋型扫描本身占 59.1%**；把 `orderMoves`/`isKiller` 加上约 **62.0%**；再把共享的 `board.ts`（14.5%）+ `types.ts`（5.4%）及纯 `candidateMoves`（5.1%）计入，与候选生成/排序相关的总计算约 **87%**（辅助函数不能精确拆给生成或排序；前一次不同负载运行中该合计也在约 80% 量级，核心结构一致）。
- **纯 `candidateMoves` 函数自身在全部类别 5.1%**（`candidates.ts` 分组 5.1%），但在 Near-full 达 **35.2%**，加 `board.ts` + `types.ts` 辅助后这一阶段约 **75.7%**（35.2 + 34.5 + 6.0）。
- **评估合计（evaluate + incrementalEvaluate）全部类别 6.5%**（Opening 9.1%、Middle 5.6%、Tactical 5.5%、Near-full 0.9%；按分项未舍入和计算）。增量评估接入后，评估已不是主要成本。
- GC 样本占比 0–0.7%（全部 0.53%），分配频繁但回收不是当前 CPU 主瓶颈。
- 注：表中四舍五入后各行之和可能为 99.9–100.1%；`types.ts` 行中的匿名内联帧已包含在函数样本中，不重复计入 GC/program。

---

## 4. 热点函数与调用次数

### 4.1 采样命中 Top 20（全部类别合计，14,052 个采样，严格按 hits 排序）

| 函数 | 文件 | 采样占比 | 采样命中数 | 功能 |
| --- | --- | --- | --- | --- |
| `scanDirection` | `patterns.ts` | **39.03%** | 5,485 | 棋型方向扫描（无物化 9 格窗口） |
| `analyzeFast` | `patterns.ts` | 7.42% | 1,042 | 单点棋型快判（调用 `scanDirection`×4） |
| `inBounds` | `board.ts` | 6.96% | 978 | 边界判定（含 `Number.isInteger`） |
| `(匿名)` | `types.ts` | 5.43% | 763 | 匿名内联帧（无法精确归属） |
| `candidateMoves` | `candidates.ts` | 5.12% | 719 | 根/节点候选生成 |
| `idx` | `board.ts` | 4.69% | 659 | 坐标→一维索引 |
| `scoreSegment` | `evaluate.ts` | 4.52% | 635 | 评估线段窗口扫描（增量 `place` 触发） |
| `threatScoreWith` | `patterns.ts` | 3.42% | 480 | 排序打分（快速四五 + `analyzeRuns`） |
| `isOwn` | `patterns.ts` | 3.23% | 454 | `analyzeRuns` 内闭包 |
| `isEmptyAt` | `patterns.ts` | 3.23% | 454 | `analyzeRuns` 内闭包 |
| `negamax` | `search.ts` | 3.03% | 426 | 递归/Alpha-Beta 循环主体 |
| `(匿名)` | `board.ts` | 2.65% | 372 | 匿名内联帧 |
| `orderMoves` | `search.ts` | 2.50% | 351 | 候选排序与截断 |
| `analyzeRuns` | `patterns.ts` | 2.31% | 325 | 三/二便宜口径 |
| `place` | `incrementalEvaluate.ts` | 0.70% | 98 | 增量落子更新受影响线段 |
| `scoreLine` | `evaluate.ts` | 0.58% | 81 | 按对手子切段 |
| `isKiller` | `search.ts` | 0.31% | 43 | 杀手着法判定 |
| `(匿名)` | `patterns.ts` | 0.29% | 41 | 匿名内联帧 |
| `(匿名)` | `search.ts` | 0.28% | 39 | 匿名内联帧 |
| `(匿名)` | `metrics.ts` | 0.23% | 32 | 匿名内联帧 |

其后为 `store` 0.19%、`undo` 0.17%、`shapeScore` 0.16%、`probe` 0.12% 等（均 <0.25%）。

各别类别 Top 5：
- **Opening**：`scanDirection` 40.7%、`analyzeFast` 7.3%、`scoreSegment` 6.6%、`inBounds` 5.9%、匿名 types.ts 5.1%。
- **Middle**：`scanDirection` 40.8%、`analyzeFast` 8.0%、`inBounds` 6.4%、匿名 types.ts 5.5%、`idx` 4.2%。
- **Tactical**：`scanDirection` 41.4%、`analyzeFast` 8.1%、`inBounds` 6.8%、匿名 types.ts 5.4%、`idx` 5.2%。
- **Near-full**：`candidateMoves` 35.2%、`inBounds` 19.7%、`negamax` 13.9%、`idx` 10.1%、匿名 types.ts 6.0%。

### 4.2 调用次数（单独计数趟，主搜索关闭 VCF；与采样趟完整结果一致）

| 类别 | 节点 | `candidateMoves` | `orderMoves` | `orderCandidates` | `analyzeFast` | `threatScoreWith` | `ttProbe` | `ttStore` | 平均候选/次排序 | `analyzeFast`/候选 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Opening | 7,125 | 1,536 | 1,533 | 64,793 | 129,954 | 129,770 | 1,613 | 1,520 | 42.3 | 2.01 |
| Middle | 5,213 | 1,237 | 1,234 | 94,173 | 189,178 | 188,762 | 1,277 | 1,221 | 76.3 | 2.01 |
| Tactical | 3,497 | 985 | 982 | 67,959 | 136,852 | 136,046 | 1,026 | 743 | 69.2 | 2.01 |
| Near-full | 829 | 368 | 365 | 1,786 | 3,562 | 3,432 | 373 | 262 | 4.9 | 1.99 |
| **合计** | 16,664 | 4,126 | 4,114 | 228,711 | 459,546 | 458,010 | 4,289 | 3,746 | 55.6 | 2.01 |

读法与未直接计数的函数：

- `orderMoves` 每个内部节点一次（占全部节点约 0.22–0.44，因叶子上直接 `settleLeaf`）；平均每次排序打 **55.6 个候选**，hard 宽度只有 12，**按总打分候选/宽度上限估算约 78% 的候选打分会被 `slice(0, width)` 丢弃**（228,711 个打分候选，至多保留 4,114×12 ≈ 49,368；若某节点 `mine.five` 提前返回 `winNow` 会少打分，因此这是上界估计）。
- `analyzeFast` 总调用次数/`orderCandidates` = **2.01**：每个未提前成五的候选在代码中确实调用己方和对方各一次 `analyzeFast`；但总量比还混入根捷径 `isWinningPoint`、`bestGreedy`/`threatAt` 等非排序调用，并被 `mine.five` 早退抵消；near-full 的 `threatScoreWith/orderCandidates = 1.92` 就是早退/稀疏的痕迹。因此不能把 2.01 当作每个候选严格恰好两次的证明，只是数量级吻合。
- `scanDirection` 没有独立的 `metrics` 计数器：每次 `analyzeFast` 最多扫描 4 个方向，因此其调用次数**上界约为 459,546 × 4 ≈ 1.84M**（本次安静搜索大多不提前 break）；`analyzeRuns` 同样没有独立计数器，每次无四/五的 `threatScoreWith` 调用一次，**上界为 458,010 次**。这两个是结构性推导上界，不是精确计数。
- `evaluateBoard` 调用次数为 0：搜索叶子走增量评估 `score()`；`evaluate.ts` 的 `scoreSegment/scoreLine` 只在增量 `place` 更新受影响线段及初始化时被调用。

### 4.3 独立微基准验证（`process.cpuUsage`，CPU µs；每格为 min / 中位）

| 局面 | `candidateMoves` µs/次 | `analyzeFast` µs/点·方 | `analyzeFast+threatScoreWith` µs/点·方 | 根排序打分+sort µs/全候选 | 增量评估初始化 µs | 增量 place+score+undo µs/步 |
| --- | --- | --- | --- | --- | --- | --- |
| opening-adjacent（28 候选） | 15.3 / 25.4 | 2.53 / 4.16 | 3.99 / 5.04 | 240.3 / 243.0 | 235.6 / 267.0 | 7.61 / 7.76 |
| quiet-midgame（81 候选） | 25.3 / 25.5 | 2.41 / 2.44 | 3.73 / 3.94 | 875.7 / 1180.7 | 112.5 / 113.0 | 5.89 / 7.59 |
| four-three-truncation（174 候选） | 87.4 / 109.6 | 1.71 / 2.34 | 2.93 / 3.70 | 965.0 / 973.7 | 198.5 / 277.3 | 5.23 / 7.93 |
| four-three-basic（58 候选） | 26.3 / 30.6 | 2.13 / 3.09 | 3.19 / 4.53 | 361.3 / 361.3 | 118.6 / 119.2 | 7.34 / 7.87 |
| nearly-full-8-holes（8 候选） | **321.1 / 337.7** | 1.68 / 1.73 | 2.94 / 2.94 | 370.0 / 387.0 | 28.4 / 29.8 | 2.67 / 2.73 |

- 这组微基准独立验证了 CPU 剖析的结论：`scanDirection`/`analyzeFast`/`threatScoreWith` 是每个候选的固定大头；`candidateMoves` 在 Near-full 上（min 321 µs）比 Opening（min 15.3 µs）贵约 **21 倍**而候选只有 8 个；根排序一次 0.24–0.97 ms（CPU min；中位在 quiet-midgame 到 1.18 ms），与四三专项里 0.46–1.16 ms（中位）/0.42–1.13 ms（min）处于同量级（不同运行/负载）。
- 微基准也说明为什么 `inBounds`/`idx` 被单独看：`candidateMoves` 每调用一次要遍历所有已落子 × 5×5 邻域并逐个做 `inBounds`（含 `Number.isInteger`），Near-full 有 200+ 颗子，成本随棋子数快速增长。
- `process.cpuUsage` 量的是**整个进程** user+system CPU（含 V8 后台 GC/JIT 线程），在共享机上批间波动较大（正式 micro JSON 中多行 `(max−min)/median` 超过 50%，个别慢批可把中位拉高）；表中同时保留 min 与中位，相对比较优先用 min 并注明统计量。

---

## 5. 分配、内存与 GC

### 5.1 GC 与内存实测

- CPU 采样中 GC 样本占比：Opening 0.5%、Middle 0.7%、Tactical 0.3%、Near-full 0.0%，**全部 0.53%**。分配频繁，但分代回收处理短命对象很便宜，**GC 不是当前主瓶颈**。
- 强 GC 后 `heapUsed` 增量（`measureRetained`，200 个增量评估器 / 20,000 条置换表）：
  - 增量评估器：约 **1,912 B/实例**（heap 增量 382,464 B；external 差值为 -167,957 B，受分配器抖动影响不稳定，不计入）；
  - 置换表：约 **190.5 B/条**（20,000 条 heap 增量 3,810,312 B；external 差值为 -289,800 B，不计入）。专家档若在 10–20k 节点内写入上万条目，会占 MB 级内存。
- Worker 通信代理（Node `structuredClone`，墙钟中位）：请求 **2.38 µs**（min 2.21 / max 2.54，含 225 字节棋盘，JSON 近似 1,781 字节），响应 **2.47 µs**（min 2.31 / max 3.17，JSON 近似 180 字节）。仅结构化克隆下界，不含浏览器线程调度/Worker 启动。

### 5.2 最频繁的数据结构分配（静态代码路径 + 调用计数推导）

> 以下为代码分配点清单；V8 逃逸分析可能标量替换一部分短命对象，所以不把“分配次数 × 对象大小”当作精确 CPU 成本。GC 占比已经很低。

| 分配点 | 数据结构 | 频率（本次计数/推导） | 说明 |
| --- | --- | --- | --- |
| `candidates.ts` `candidateMoves` | `Uint8Array(225)`、`Point[]`、每候选 `{x,y}` | 每个内部节点/根/VCF 节点一次；本次主搜索共 4,126 次调用 | 每次从全部棋子重建邻域集 |
| `patterns.ts` `scanDirection` | 每方向 `winningSteps: number[]` | ≤ 1.84M 次（`analyzeFast`×4 方向上界） | 即使为空也分配小数组 |
| `patterns.ts` `analyzeFast` | `winningPoints: Point[]`、命中时 `{x,y}` | 459,546 次 | 返回对象也每调用新建 |
| `patterns.ts` `analyzeRuns` | `ShapeCount` 对象 + `isOwn`/`isEmptyAt` 两个闭包 | 上界 458,010 次（`threatScoreWith`） | 三/二便宜口径 |
| `search.ts` `orderMoves` | `scored: {point,score,priority}[]`、`kept` 切片、`points` map | 每个内部节点；共 4,114 次排序、228,711 个打分对象 | 大多数打完即被截断丢弃 |
| `evaluate.ts` `scoreSegment` | `winningIndices: number[]` | 增量 `place`/初始化中每段一次 | 每个受影响线段、黑白各扫一次 |
| `incrementalEvaluate.ts` | 初始化 72 条线的 typed arrays + 每深度 Frame（复用，不每步新建） | 每请求初始化一次；Frame 复用 | 约 1.9 KB heap/实例 |
| `transposition.ts` `toggleStone`/`toggleTurn` | 每个 ZobristKey `{hi,lo}` | 每条边一次（内部节点落子） | 可改为就地整数对但收益小 |
| `transposition.ts` `store` | Map 条目 + `TtEntry` 对象 | 3,746 次 | 置换表仅 0.6% 采样 |
| `search.ts` `negamax`/`searchRoot` | 调用栈/局部对象、候选迭代 | 每节点 | `orderMoves` 返回对象 |

---

## 6. Worker 通信分析

- 实际代码位于 `src/ai/worker.ts`（Worker 入口）、`src/ai/browserEngine.ts`（spawn）、`src/ai/lanes.ts`（两条车道调度）、`src/ai/engine.ts`（requestId/pending 状态机），不是 `src/workers/`。
- 落子车道同一时刻只允许一个在飞请求：取消/新请求会 `terminate()` 旧 Worker；`warmUp()` 在应用挂载时提前创建 Worker，避免首手冷启动。只读车道（提示/分析）串行排队，取消队首时会终止重建并重发剩余项。
- 搜索本身是同步函数 `chooseMove`，没有细粒度取消信号；deadline 只在 `searchRoot`/`negamax`/VCF 循环中协作检查，取消通过终止 Worker 实现。`SearchResponse` 的 `elapsedMs` 只覆盖 `chooseMove` 内从 `Date.now()` 到返回，不包含 Worker 启动、消息传递与主线程调度。
- Node `structuredClone` 代理显示序列化在微秒级（见 §5.1），相对 250–2600 ms 预算可忽略；**尚未**在真实浏览器 Worker 中测量 `postMessage` 排队和启动耗时，故不能给出浏览器端完整端到端开销结论。

---

## 7. VCF 独立探针（不混入主搜索份额；**耗时均为墙钟**）

固定时钟、不限时 `findForcedWin`，先预热一次，`allowThrees=false`：

| 局面类别 | 上界 5/9/13 的结果 | 节点 | 采样/耗时观察（`performance.now` 墙钟） | 调用特征 |
| --- | --- | --- | --- | --- |
| Opening / Middle / Near-full（6 个局面） | 全部未找到 | 1 | 本次正式运行 0.12–0.72 ms（高负载下曾有 1.6–4.0 ms 的采样运行） | 每次 `candidateMoves` 2 次，`analyzeFast` 8–120 次；无递归展开 |
| `four-three-truncation` | 全部找到 `(5,7)`，5 手 | 4 | 本次正式运行 3.82 / 5.81 / 5.66 ms（上界 5/9/13；另一次专项在高负载下单次到 65 ms） | `candidateMoves` 12–14 次，`analyzeFast` 1,619–1,850 次 |
| `four-three-basic` | 全部找到 `(5,7)`，5 手 | 3–5 | 本次正式运行 0.93 / 1.58 / 1.58 ms（上界 5/9/13；另一次专项 2.0–4.6 ms） | `candidateMoves` 9–15 次，`analyzeFast` 336–607 次 |

对常规局面，VCF 只占 1 个节点，成本可忽略；对本次两个 Tactical 题，VCF 用 3–5 个节点在几毫秒内命中并完全跳过 1–2.6 秒主搜索——这是搜索路径的“捷径收益”，但也会掩盖主搜索排序问题。VCT (`allowThrees=true`) 当前五档全关，本次未展开其性能测量。

---

## 8. 剖析结论摘要（详细回答见 BOTTLENECKS.md）

1. **CPU 主要去向**：`scanDirection` 39.0% + `analyzeFast` 7.4% + `threatScoreWith` 3.4% + `analyzeRuns`/`isOwn`/`isEmptyAt` 8.8%（加其余 `patterns.ts` 匿名等）≈ `patterns.ts` **59.1%**；再加 `orderMoves`/`isKiller` 2.8%、共享 `board.ts`/`types.ts` 辅助 19.9%（主要来自候选扫描和 runs 分析）、`candidateMoves` 自身 5.1%，候选生成+排序相关合计约 **87%**。评估合计 6.5%，搜索递归/根搜索/叶子 6.5%，TT 0.6%，GC 0.5%。
2. **调用次数最多**：`analyzeFast` 459,546 > `threatScoreWith` 458,010 > `orderCandidates` 228,711 > `ttProbe` 4,289 > `candidateMoves` 4,126 > `orderMoves` 4,114（TT 探针次数高于后两者）；`scanDirection`/`analyzeRuns` 未单独计数，上界约 1.84M / 458k。
3. **重复计算**：排序对每个未早退候选双方各做一次 `analyzeFast`（总次数/排序候选 ≈2.01，含非排序调用与早退，属近似），随后在无四/五时 `analyzeRuns` 再沿方向扫描一遍（复用 `inBounds`/`idx`）；`candidateMoves` 每个节点重新扫全盘；约 78% 的排序候选被打分后因宽度丢弃（上界估计）；根节点捷径检查也重复候选扫描；VCF 独立再调 `candidateMoves`。
4. **最频繁分配**：`scanDirection` 每方向小数组、`analyzeFast` 的 `winningPoints`、`analyzeRuns` 对象+闭包、`orderMoves` 的 `scored` 对象数组、`candidateMoves` 的 seen 数组+Point 数组、`scoreSegment` 的 `winningIndices`。GC 占比仅 0.53%。
5. **随棋盘复杂度增长最快的环节**：`candidateMoves` 及其 `inBounds`/`idx`（Near-full 占采样约 75.7%，`candidateMoves` 单价约 321 µs CPU min，是 Opening 的约 21 倍）；其次是候选数驱动的排序成本（Middle 每次排序 76.3 个候选；Tactical 四三截断 174 个根候选排序一次约 1.1–1.2 ms CPU）。
6. **最值得优化**：① 排序/棋型扫描（最大绝对 CPU，且有 78% 候选被丢弃的结构性浪费）；② 候选生成与棋盘辅助（全阶段约 25%，Near-full 约 76%）；③ 增量评估热路径（约 6.5%，Opening 9.1%，但天花板低）。
7. **看似复杂但不值得优化**：置换表（采样 0.6%，Phase 13A 节点节省仅 0–6%）；GC/临时对象单独优化（0.53%）；`evaluateBoard`（搜索 0 次调用，仅参照/测试）；`analyzePoint`/`analyzeDirection`/`shapeScore`/`doubleThreat`（不在搜索热路径或调用极少）；VCF 在常规局面的成本（1 节点，亚毫秒到几毫秒）；Worker 通信克隆（微秒级，远小于预算）；递归/Alpha-Beta 控制自身（`search.ts` 含排序控制共 6.5%，单独优化收益有限）。
