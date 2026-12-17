# Phase 13B.1 — 四三战术候选保护：实现与边界

> 本文件是 Phase 13B.1 的实现说明（含独立审查后的加固）。修改前的调研与 A/B/C 方案比较见 [DESIGN_DECISIONS.md](DESIGN_DECISIONS.md)；实验数据见 [RESULTS.md](RESULTS.md)；完整回归与审查处置见 [REGRESSION_REPORT.md](REGRESSION_REPORT.md)。

## 1. 结论

采用**方案 B（组合威胁识别与排序）**，并在独立审查发现「仅靠 124,000 组合分仍会被攻防总分 >124,000 的防守候选挤出宽度」后，复用 `orderMoves` 已有的 priority 末位替换机制增加**己方四三候选保护等级 1**（对手立即成五仍是更高等级 2）；不新增候选名额、不改 `width`。同时为避免普通局面为每个单冲四候选付昂贵精确分析，加入**零分配必要条件下预筛**。

- 修正的是通用的四三组合语义与候选保护，不是给某个坐标开特例。
- 候选上限仍由 `orderMoves` 的 `slice(0, width)` 与 priority 末位替换决定（长度 ≤ `width`）。
- 不修改难度参数、VCF 开关、公开接口、UI 或棋盘规则。
- 因同一局面下的排序/着法可能变化，`ENGINE_VERSION` 从 `search-3` 显式递增到 **`search-4`**。

## 2. 原机制（为什么四三被截断）

一次搜索的排序链路：

1. `candidateMoves()` 生成邻域候选，**包含**四三目标（不是候选生成遗漏）。
2. `orderMoves()` 对每个候选调用 `analyzeFast()` 两次（己方/对方），再调用 `threatScoreWith()`。
3. `analyzeFast()` 只判成五与四（不判三），看到四三目标的一个冲四后返回 `fast.four=true`、一个成五点。
4. 旧 `threatScoreWith()` 在 `fast.four` 分支**直接返回 14,000**，跳过了「冲四 + 另一方向活三」的跨方向组合；而 `shapeScore`/`doubleThreat` 领域模型本身早已能把 `four:1, openThree:1` 计为四三（124,000）。
5. 旧排序里，对手活四诱饵的防守分（`winningPoints.length >= 2` → 120,000）远高于四三的 14,000，因此 `four-three-truncation` 的 (5,7) 排在 **第 22/174**；宽度 6–20 的 `slice(0, width)` 全部将其截掉。
6. 现有 priority 替换只保护「对手立即成五」和「己方 ≥2 个成五点」；四三只有 1 个成五点，priority=0，得不到保护。

## 3. 修改内容

### 3.1 `src/ai/patterns.ts`

`threatScoreWith()` 保留原快速分支，仅在 `fast.four`（单个冲四）时检查另一方向活三：

```ts
// fast.five -> WIN_SCORE
// fast.winningPoints.length >= 2 -> SHAPE_VALUE.openFour (120,000，不变)
if (fast.four) {
  countCall('fourThreePrechecks')
  const winningPoint = fast.winningPoints[0]
  // 除冲四直线方向外，另一方向在 ±4 步内必须至少有 2 颗己方已有棋子，
  // 才可能形成「落点 + 试放一子 = 活四」的活三；否则无需昂贵精确分析。
  score = SHAPE_VALUE.four
  if (winningPoint === undefined || hasOtherDirectionWithTwoStones(board, point, player, winningPoint)) {
    countCall('fourThreeChecks')
    const counts = analyzePoint(board, point, player)
    if (doubleThreat(counts).fourThree) {
      countCall('fourThreeHits')
      score = shapeScore(counts)
      fourThree = true
    }
  }
}
```

- `fast.five`、`fast.winningPoints.length >= 2` 分支以及无四/五时的 `analyzeRuns` 便宜口径**完全不变**，活四、双四、普通活三/眠三/二的既有行为不受影响。
- **精确检查预筛**：只有单冲四且其他方向（跳过冲四所在直线方向）在窗口内已有 ≥2 颗己方棋子时才调用 `analyzePoint`。这是活三的必要条件（活三需落点 + 至少两颗已有己方子 + 试放一子成活四），不会漏判；绝大多数普通单冲四候选只多一次 4 方向 ×8 格扫描，不分配数组、不调用 `analyzePoint`。
- `threatScoreWith()` 新增可选输出对象 `ThreatScoreOut`（由 `orderMoves`/`bestGreedy` 复用同一对象，避免热路径每候选新建对象）；`threatScoreDetail()` 仅作测试/诊断包装。
- 计数器（`src/ai/metrics.ts`，默认关闭）：`fourThreePrechecks`（进入单冲四检查分支）、`fourThreeChecks`（通过预筛实际调用 `analyzePoint`）、`fourThreeHits`（确认为四三）。
- 连续活三、隔子活三、隔子冲四、边角以及黑白一致均由 `analyzePoint()` 的精确四方向实现自然覆盖；预筛只依赖原有棋盘/方向语义，不针对任何测试题目/坐标/题目 ID 写判断。

### 3.2 `src/ai/search.ts`

1. `orderMoves()`：`threatScoreWith` 的同时取回 `fourThree` 标志（复用输出对象，不重复分析）；保留原 priority 公式并加入己方四三：
   ```ts
   const priority = theirs.five ? 2 : mine.winningPoints.length >= 2 || mineScore.fourThree ? 1 : 0
   ```
   - priority 2（对手下一手立即成五）仍高于一切；
   - priority 1 原有「己方双成五点」，现并列加入「己方四三」；当宽度截断漏掉全部最高优先级候选时，仍沿用既有逻辑替换末位（不增加名额，`kept.length ≤ width`）。
   - 这修复了独立审查构造的反例：某候选同时是对方四三防点（124,000）与己方活三（10,000+），总分 >124,000 会排在己方四三之前。
2. `bestGreedy()`（超时零层兜底）：与 `orderMoves` 一致，遇到己方双成五点或四三同样提前保住该候选，避免兜底被对手防守分+普通进攻分挤掉。
3. 新增导出 `orderRootCandidates(board, player, width, hintMove?)`：**仅测试/诊断用**，直接复用真实 `orderMoves`，供 `src/ai/fourThree.test.ts` 验证候选上限/去重/合法性、供 `bench/eval/phase13b1.ts` 探针对照；不改变生产调用路径。

### 3.3 `src/ai/metrics.ts` 与 `src/ai/version.ts`

- `metrics.ts` 增加 `fourThreePrechecks`、`fourThreeChecks`、`fourThreeHits` 三个默认关闭计数器；`current === null` 时仍为空操作，不改变搜索任何分支或结果。
- `version.ts`：`ENGINE_VERSION: 'search-3' → 'search-4'`。复盘分析内存缓存键 `v2:${ENGINE_VERSION}:${contentKey}:${difficulty}:${budgetMs}` 与存储/导出元数据都自动随版本隔离，旧 `search-3` 分析结论不会被冒充为 `search-4` 结论；研究阶段应用版本 `0.12.1` 不变；随后已随 0.13.0 发布（`0cfc7e2` / `v0.13.0`，应用版本 `0.13.0`、生产 `828d64b8…`）。

## 4. 方案 A / B / C 的选择理由（摘要）

完整比较见 [DESIGN_DECISIONS.md](DESIGN_DECISIONS.md)：

- **A（额外战术名额/上限）**：需要额外候选配额与去重/防膨胀策略，候选集扩为 `width + K`，增加搜索节点，且不修正排序分本身；没有证据表明需要。
- **B（组合威胁识别与排序，选用）**：直击根因，复用已有 `analyzePoint`/`doubleThreat`/`shapeScore`，候选总数仍 ≤ `width`，语义统一、改动局部。审查后保留 B 的评分修正，并只复用已有 priority 末位替换保护四三，不引入新候选槽位。
- **C（动态宽度/分层候选集）**：实现与策略面最大，在 B 已让四三自然排到诱饵之前后无必要，且会改变普通局面搜索树。

## 5. 候选上限与安全性质（及测试）

- **不扩张候选池**：`orderMoves` 仍只做 `scored.slice(0, width)` 与原有 priority 末位替换；返回的候选数 ≤ `width`。`src/ai/fourThree.test.ts` 用 `orderRootCandidates()` 在宽度 1/2/6/10/14/20 逐项断言 `kept.length ≤ width`、无重复、均在棋盘内且为空点、且包含四三目标；宽度 1 也无需额外名额。
- **高总分防守候选也不能挤掉四三**：测试构造 Q=(7,11)（白方四三防守分 124,000 + 黑方斜向活三 10,000+，总分 > 目标 124,000），断言 priority 1 在宽度 1 时仍把目标保留下来的搜索首选；仅靠分数时会被 Q 挤出。
- **预筛不改判定**：`patterns.test.ts` 新增 1500 轮随机簇局面差分，对每个满足单冲四 + 唯一成五点的空点，比较 `threatScoreWith` 与直接 `analyzePoint` 口径（四三→`shapeScore`，否则 14,000）逐点相等；另覆盖单冲四+眠三/活二保持 14,000、隔子四三/贴边四三等。
- **多威胁不无限扩张**：7 个对手活四诱饵 + 1 个己方四三的合成局面，关闭 VCF、深度 2、宽度 6，根候选保留数 ≤6，搜索返回四三目标。
- **对称/换色一致**：连续活三、隔子活三、贴边四三均以 8 种二面体变换 × 黑白互换验证得分 124,000；合成搜索局面在 8 种变换 × 黑白互换下关闭 VCF 仍选中变换后的四三目标。
- **不误抬普通单冲四/其它棋型**：单冲四（含另一方向眠三/活二）保持 14,000；活四/双四/成五/无四分支不变。现有 `patterns.test.ts` 的双四/活四断言与 `search.equivalence.test.ts` 的四个固定深度局面全部继续通过（`quiet-midgame` 节点数因排序变化 860→862 为显式 golden 更新，着法/分值/深度/命中数不变）。
- **对手立即成五优先**：合成局面中给白方四连后，黑方仍返回必防点（`reason='block'`），不会为四三放弃必须的防守；priority 2 仍高于四三的 1。
- **VCF 掩盖排除**：专项矩阵全部 `threatPlies: 0`；`four-three-truncation` 深度 2、宽度 6/10/14/20 的目标排序名次（含上一层 hint 加分的真实根排序）、截断保留、搜索选中分别记录。深度 1 的失败与 `four-three-basic` 低档失败属于 B 层（深度/静态评估），按任务书保留给 Phase 13B.2，不用增加深度或 VCF 掩盖。

## 6. 边界与后续

- 这次只精确处理「四三」组合。`fast.four` 候选通过必要条件预筛后仍需调用精确 `analyzePoint`；预筛显著减少了普通局面的精确检查次数（深搜正常局面约 87%–95% 跳过，见 [RESULTS.md](RESULTS.md)），但四三密集/大规模深搜仍有成本，需在低负载窗口继续评估。
- `four-three-basic` 入门/初级仍走错，即使关闭 VCF、深度 1/2、宽度 6–40；这是 Phase 13B.2 的搜索深度/静态评估问题，本阶段不掩盖。
- `four-three-truncation` 深度 1 仍不选目标（静态一步评估不足以看到后续强制收益）；本阶段验收要求深度 ≥ 2 已满足。
- 与所有优化一样，真实预算下的 A/B 受共享机器负载影响；`meta.overloaded` 的读数在 [RESULTS.md](RESULTS.md) 中如实标注，不作为干净性能结论。
