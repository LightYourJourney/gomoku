# Phase 13C 原始结果

`2026-12-17_*` 由合并 0.14.1 之前的分支产生，那时引擎自称 `search-6`（`search-5` + H-1），不是随 0.14.1 发布的 `search-6`；`2026-12-29_*` 由合并后的 `search-7`（提交 `e423c80`）产生，只有 `2026-12-29_08-59-10-137` 是用合并前的提交 `bbf9c8e` 跑的对照。

`2026-12-17_*` 各文件由 `EVAL_OUT_DIR=docs/ai-research/phase13c/runs yarn eval`（提交 `28ad1dd`/`b70ffef`，引擎 `search-6`）产生；`meta.dirty=false`、`meta.overloaded=false`（固定深度配对赛对负载不敏感，H-1 为真实时钟 `overloaded=false`）。

| 文件 | 命令 | 样本 | 负载（开始 → 结束） | 备注 |
| --- | --- | --- | --- | --- |
| `2026-12-17_10-40-17-637-phase13c-hard-tactics.{json,md}` | `EVAL_MODE=phase13chard yarn eval` | 20（4 题 ×5 档） | 2.63/2.51/6.47 → 2.63/2.51/6.47 | 真实预算默认 VCF；五档通过 0/0/1/3/4 |
| `2026-12-17_10-55-01-394-phase13c-h1.{json,md}` | `EVAL_MODE=phase13ch1 EVAL_PHASE13C_DIFFICULTIES=hard,expert EVAL_PHASE13C_REPEATS=3 yarn eval` | 96（8 局面 ×2 档 ×3 重复 ×关/开） | 2.57/3.23/4.67 → 2.82/3.24/4.54 | 专家 12/24 超时；H-1 开时 3/24 着法变化（`opening-adjacent`: (6,8)→(6,7)） |
| `2026-12-17_10-52-23-454-phase13b2-match.{json,md}` | `EVAL_MODE=phase13b2matches EVAL_PHASE13B2_CLOCK=fixed EVAL_PHASE13B2_DEPTH=2 EVAL_PHASE13B2_DIFFICULTY=easy EVAL_PHASE13B2_REPEATS=2 EVAL_PHASE13B2_RANDOM_COUNT=28 EVAL_PHASE13B2_RANDOM_SEED=1374504715 EVAL_PHASE13B2_RANDOM_PLIES=4 EVAL_PHASE13B2_SEED=2654435769 yarn eval` | 480（160 局/对 ×3 对） | 3.94/3.66/5.41 → 3.50/3.43/4.87 | 40 开局（12 固定 + 28 随机）×2 重复×换色；B 对 Control 63.0% |
| `2026-12-17_10-52-50-307-phase13b2-match.{json,md}` | 同上，`EVAL_PHASE13B2_DEPTH=1 EVAL_PHASE13B2_DIFFICULTY=beginner` | 480 | 3.50/3.43/4.87 → 3.52/3.45/4.82 | 40 开局×2 重复×换色；B 对 Control 70.0% |
| `2026-12-29_06-59-14-814-phase13b2-match.{json,md}` | 与 `2026-12-17_10-52-23-454` 相同 | 480（每对 160，独立 80） | 13.38/20.19/30.15 → 36.25/66.14/48.70 | `search-7`，d2/初级；三组都有对局撞手数上限，不可比较 |
| `2026-12-29_06-48-48-707-phase13b2-match.{json,md}` | 与 `2026-12-17_10-52-50-307` 相同 | 480（每对 160，独立 80） | 13.38/20.19/30.15 → 13.50/19.00/28.92 | `search-7`，d1/入门；B 对 Control 70.0%，A2、C2 不可比较 |
| `2026-12-29_08-57-15-194-phase13c-h1.{json,md}` | 与 `2026-12-17_10-55-01-394` 相同 | 96 | 2.35/4.22/7.79 → 3.70/4.06/7.38 | `search-7` 第 1 次；专家 12/24 超时，H-1 开时 3/24 着法变化 |
| `2026-12-29_08-59-10-137-phase13c-h1.{json,md}` | 同上 | 96 | 4.33/4.16/7.30 → 3.18/3.83/6.87 | 合并前提交 `bbf9c8e` 的对照；专家 12/24 超时，3/24 着法变化 |
| `2026-12-29_09-00-34-978-phase13c-h1.{json,md}` | 同上 | 96 | 3.18/3.83/6.87 → 4.48/4.10/6.68 | `search-7` 第 2 次；专家 12/24 超时，0/24 着法变化 |
| `2026-12-29_08-57-17-716-phase13c-hard-tactics.{json,md}` | `EVAL_MODE=phase13chard yarn eval` | 20 | 3.70/4.06/7.38 → 3.70/4.06/7.38 | `search-7`；五档 0/0/1/3/4，除耗时外与 `2026-12-17_10-40-17-637` 逐项相同 |

- 配对赛是固定深度、固定时钟，第 2 次重复与第 1 次完全相同；`2026-12-17_*` 的 d2 得分率（含 B 63.0%）按 0.14.1 起的规则不成立，更正见 [RESULTS §4](../RESULTS.md)。
- `2026-12-29_*` 的配对赛文件标了 `overloaded=true`：当时机器上还有别的任务。固定时钟不看墙钟，胜负不受影响，耗时不能引用。
- 配对赛文件和 `2026-12-29_*` 各文件的 `meta.outputFile`/Markdown「原始结果」路径为归档位置（原运行写在仓库外临时目录以保证 `meta.dirty=false`，仅改输出路径字符串，未改任何测量、对局或统计字段）。
- 早期运行（未采用/高负载/错误 dirty）保留在 `~/.gomoku-phase13c-scratch/`，未删除；`2026-12-17_*` 的结论只引用本目录中的 `overloaded=false` 文件。
