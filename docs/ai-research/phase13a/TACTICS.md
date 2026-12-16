# 标准战术题库 v2（Phase 13A）

代码：`bench/eval/tactics.ts`；目标推导与判定：`bench/eval/goals.ts`；
自测：`bench/eval/tactics.test.ts`。旧版 `bench/strength/positions.ts` 原样保留，不被覆盖。

## 1. 数据模型

每道题（`EvalPosition`）明确声明：

| 字段 | 含义 |
| --- | --- |
| `id` / `category` / `tags` | 唯一标识、类别、细分标签 |
| `player` | 当前行动方（黑 1 / 白 2） |
| `lines` | 15 行 × 15 列初始棋盘（`.` 空、`B` 黑、`W` 白） |
| `goal` | **目标谓词**，不是标准答案坐标 |
| `formal` | 是否正式计分题 |
| `proofDepth` | 声明的证明手数上界 |
| `level` | 题目复杂度 1–3 |
| `budgetMs` | 单题预算覆盖（缺省使用所在难度的正式预算） |
| `source` / `note` / `synthetic` | 来源、设计说明、是否为无法由合法对局到达的构造局面 |

**答案不写死在题库里**：开跑前由 `deriveGoal(position, board)` 调用独立证明器重新推导
可接受答案集合、证明依据与节点数；证明器触及节点上限或正式题答案集为空时，
评测入口直接失败，不会静默产出报告。

## 2. 题目清单（22 题：19 正式 + 3 诊断）

| 题目 | 类别 | 行动方 | 正式 | 目标 | 证明上界 | 可接受答案（推导结果） | 证明节点 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `win-open-four-horizontal` | open-four | 黑 | 是 | win-in-1 | 1 | (4,7), (9,7) | 0 |
| `win-rush-four-blocked` | rush-four | 黑 | 是 | win-in-1 | 1 | (10,7) | 0 |
| `win-broken-four` | rush-four | 黑 | 是 | win-in-1 | 1 | (7,7) | 0 |
| `win-edge-corner` | edge-corner | 黑 | 是 | win-in-1 | 1 | (0,4) | 0 |
| `win-double-line` | win-now | 黑 | 是 | win-in-1 | 1 | (9,7), (12,6) | 0 |
| `win-over-block` | win-now | 黑 | 是 | win-in-1 | 1 | (9,7) | 0 |
| `block-single-horizontal` | must-block | 黑 | 是 | must-block | 1 | (9,7) | 0 |
| `block-single-broken` | must-block | 黑 | 是 | must-block | 1 | (7,10) | 0 |
| `block-single-edge` | must-block | 黑 | 是 | must-block | 1 | (5,0) | 0 |
| `block-open-four-lost` | lost-diagnostic | 黑 | 否 | lost-diagnostic | 1 | — | 0 |
| `block-double-four-lost` | lost-diagnostic | 黑 | 否 | lost-diagnostic | 1 | — | 0 |
| `threat-not-win` | counter-initiative | 黑 | 是 | must-block | 1 | (9,5) | 0 |
| `open-three-to-open-four` | open-three | 黑 | 是 | win-within-3 | 3 | (5,7), (9,7) | 96 |
| `double-three-cross` | double-three | 黑 | 是 | win-within-5 | 5 | (7,7) | 83,578 |
| `four-three-basic` | four-three | 黑 | 是 | forcing-win | 5 | (5,7) | 341 |
| `four-three-edge` | edge-corner | 黑 | 是 | forcing-win | 5 | (1,1) | 177 |
| `four-three-truncation` | four-three | 黑 | 是 | forcing-win | 5 | (5,7) | 438 |
| `double-four-cross` | double-four | 黑 | 是 | win-within-3 | 3 | (7,7) | 145 |
| `vcf-two-step` | vcf | 黑 | 是 | forcing-win | 5 | (9,9) | 239 |
| `defend-open-three` | forced-defense | 黑 | 是 | defend-forcing-win | 5 | (5,7), (9,7) | 39,981 |
| `four-three-midgame` | complex-midgame | 黑 | 是 | forcing-win | 5 | (5,7) | 515 |
| `quiet-midgame` | quiet-diagnostic | 白 | 否 | quiet-diagnostic | 0 | — | 0 |

所有题目都带有明确的来源与说明；完整盘面见 `bench/eval/tactics.ts`，或运行结果 JSON 的
`suite[].lines`。这些是单点战术探针，全部标为构造/合成局面；**不得作为对局起点**。
对局起点使用单独验证过的 `bench/eval/openings.ts`。

## 3. 覆盖映射

| 任务要求 | 题目 |
| --- | --- |
| 一手成五 | `win-open-four-horizontal`、`win-rush-four-blocked`、`win-broken-four`、`win-edge-corner`、`win-double-line`、`win-over-block` |
| 必防与多点必防 | `block-single-horizontal`、`block-single-broken`、`block-single-edge`；多点必败 `block-open-four-lost`、`block-double-four-lost` |
| 活四 / 冲四 / 双四 | 上列成五题、`double-four-cross` |
| 四三组合 | `four-three-basic`、`four-three-edge`、`four-three-truncation`、`four-three-midgame` |
| 连续冲四（VCF） | `vcf-two-step`、`four-three-*`（连续冲四模型证明） |
| 活三与双活三 | `open-three-to-open-four`、`double-three-cross` |
| 强制胜与强制防守 | 所有 `win-within-*` / `forcing-win` 题；`defend-open-three` |
| 反先与攻防转换 | `threat-not-win`（自己的活三 vs 对手冲四）、`four-three-truncation`（对手多组双三威胁下仍强制胜）、`win-over-block` |
| 边角、边线与复杂中盘 | `win-edge-corner`、`block-single-edge`、`four-three-edge`、`four-three-midgame` |
| 多手战术组合 | 所有 5 手证明题（四三、双活三、VCF 链） |
| 诱着、反击与错误防守 | `threat-not-win`、`four-three-truncation`（白棋诱饵）、`defend-open-three`（错误防守会输）、`block-single-broken` |
| 必败局面 | `block-open-four-lost`、`block-double-four-lost`（只记录防守画像） |
| 无强制胜 / 不误报 | `quiet-midgame`（安静诊断） |

## 4. 判定规则

正式题：

- 只接受合法且落在**推导出的可接受答案集合**内的着法；多解题（如 `win-open-four-horizontal`、
  `open-three-to-open-four`、`defend-open-three`）的所有可接受点都算通过。
- 不允许用引擎 `score`、`reason` 或 `depth` 当正确答案。
- 结果同时记录 `verdict`、`correct`、`legalMove`、`proofBasis`、`proofDepth`、`proofLimited`、
  `acceptedMoves`、`reason`、`depth`、`nodes`、`ttHits`、`elapsedMs`、`budgetMs`、`clock` 与超时分类；
  证明器被节点上限截断时 `deriveGoal` / `judgeTacticCase` 直接报错，不会给出「精确」假结论。
- 档位汇总同时给出 `passed` 与 `strictPassed`（排除 `timeout-fallback-depth0` / `search-depth0` 的通过），
  避免把零层贪心兜底选中正确点算成搜索能力。

诊断题：

- **必败题**（`lost-diagnostic`）：不计通过率；记录实际着法、合法性与 `defenseProfile`
  （对手成五点数量、堵住几个、是否反做立即威胁、`blocks-threat` / `counter-threat` / `unrelated`）。
  必败局面不存在「正确着法」，不得把它压成 pass/fail。
- **安静题**（`quiet-diagnostic`）：不计通过率；若引擎返回 `reason: 'win'`，
  用独立证明器的连续冲四模型复核，未证实则标记 `unverifiedWinClaim=true`。
  当前五档在 `quiet-midgame` 上都没有宣称必胜。

超时语义单列，不揉进胜负：

| `timeoutClass` | 含义 |
| --- | --- |
| `none` | 非超时、非捷径 |
| `shortcut` | 开局/成五/必防/算杀捷径（不算超时） |
| `timeout-completed-depth` | 超时，但返回的是已完整搜完的 `depth ≥ 1` 层的结果 |
| `timeout-fallback-depth0` | 超时且一层都没搜完，只有一步贪心兜底 |
| `search-depth0` | 极少数 `reason=search` 且 `depth=0` 的兜底 |

`timedOut`、`fallback`、`depth`、`legalMove`、`verdict` 分别保存；即使超时，若着法恰好属于可接受集，
`verdict` 仍为通过，但报告会同时显示它是通过哪一类超时结果得到的，并在档位汇总单列
`strictPassed`（排除零层兜底）。最终一轮没有零层兜底通过样本；预备轮高负载下曾出现入门
`four-three-midgame` 在 250 ms 超时后由 depth 0 贪心兜底选中 (5,7)，单列字段正是为了防止把这种
兜底命中当成「搜对了」。

## 5. 四三截断专项题（`four-three-truncation`）

盘面：基础四三（黑 (5,7) 后横线成冲四、唯一成五点 (9,7)，竖线成活三），再放 9 组
白棋十字诱饵中心：`(4,3) (8,11) (11,11) (1,1) (11,4) (10,2) (3,9) (2,11) (6,2)`。
**实测威胁结构（不是「9 个双活三」）**：十字互相重叠，其中 8 个中心若白棋落子会形成活四/四三威胁，
引擎防守排序分为 120,000；角上的 `(1,1)` 只形成两端受边界限制的三，分数 1,400，不在高分榜内。
本题面经测试确认无既存五连、**双方均无既成五点**；目标 (5,7) 由连续冲四证明器与精确 5 手证明器
都证为唯一可接受首手（精确 5 手 `allWinWithin5Moves` 只返回 (5,7)）。

实测（`search-3`，当前源码）：

| 项 | 数值 |
| --- | --- |
| 目标 (5,7) 的排序分 `threatScoreWith` | **14,080**（单个冲四 14,000 + 其余项 80） |
| 候选总数 | 174 |
| 排在目标之前的候选 | **20 个**（最高 120,500；其中 12 个 120,000、1 个 120,500、6 个 110,000–110,500、1 个 20,000；多数是挡住白棋活四/四三强威胁的防守分） |
| 目标在排序中的名次 | **第 22** |
| 宽度 6 / 10 / 12 / 14（五档实际宽度），以及 20 | 目标全部被截掉，未进入搜索 |
| 宽度 30、确定性深度 2（关闭算杀） | 目标进入候选，`four-three-truncation` 在宽度扫描中变为通过 |
| 真实预算下入门 / 初级 | 宽度 6 / 10，选错；关闭算杀、固定深度 2、宽度 30 时目标进入候选并选对（加宽会显著增加实际耗时；真实预算下加宽可能先触发超时） |
| 真实预算下中级 / 高级 / 专家 | 均在主搜索之前由 **VCF 算杀**命中 (5,7)，`reason=win`、`depth=0`、节点 3–5，耗时远小于预算 |

解释：`threatScoreWith` 对成五、活四、冲四走精确口径，一旦命中四就返回 14,000，
不会继续累计同一点的活三加成；而对手的活四/四三/双三强威胁防守点可以拿到 110,000–120,500。
四三因此在候选排序中被低估；宽度截断把它丢掉后，主搜索永远看不到它。
`search-3` 只保护「对手下一手成五」的必防点和「己方至少两个成五点」的双四/活四，
没有保护四三（一个成五点）。中高档因为算杀先跑而绕过这个排序缺陷——
这不是排序正确，而是另一层搜索掩盖了它；关闭算杀（宽度扫描实验）时高档同样会错过该题。
注意：题面里只有角部中心 (1,1) 是不构成高威胁的十字，其余 8 个中心因重叠形成了更强的活四/四三防守分；
它仍然证明「对手强威胁的防守优先级压过四三进攻」这一机制，而不是「双活三防守分」。

另一道干净题 `four-three-basic` 说明**低档失败还有第二个原因**：
其 (5,7) 排序分同为 14,080，但 58 个候选中并列第 1（与 (9,7) 同分），宽度 6–40 都包含它；
入门（深度 1）和初级（深度 2）仍选 (6,8)，固定深度阶梯显示深度 3 才选对 (5,7)，宽度加到 40 也不改变错误。
因此低档四三失败要拆成「浅层评估/深度不足」与「宽度截断」两项分别度量，
不能把它们统称为同一个四三 bug。

## 6. 当前局限

- 一手术题不是对局；通过率不能推出整体棋力。
- 证明深度边界是题面的一部分；超过上界的真解会被记为失败，需要人工构造新题或改进证明器。
- 题库中 5 手以内的题占多数；一般 VCT、7 手以上非强制强制胜尚未覆盖。
- 四三截断题使用 9 组白棋诱饵，是刻意放大的合成局面；它证明机制存在，不估计真实对局中触发频率。
