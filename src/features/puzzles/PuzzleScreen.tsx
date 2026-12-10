import { useEffect, useState } from 'react'
import { MiniBoard } from '../../components/board/MiniBoard'
import { PageHeader } from '../../components/ui/PageHeader'
import { createBoard } from '../../core/board'
import { parseBoardLines } from '../../lib/board-lines'
import { cx } from '../../lib/cx'
import { CATEGORY_LABELS, CATEGORY_ORDER, PUZZLES } from '../../learn/puzzles'
import type { PuzzleCategory } from '../../learn/types'
import { useLearnStore } from '../../store/learnStore'
import { useNavigationStore } from '../../store/navigationStore'
import { ProgressBlock } from '../learn/ProgressBlock'
import { PageShell } from '../shell/PageShell'
import { PuzzleView } from './PuzzleView'
import {
  allDoneText,
  categoryProgress,
  nextPuzzleAfter,
  resolveNextPuzzle,
} from './puzzleOutline'

/**
 * 进度块的文案。模块级常量，理由同 `LearnScreen` 的同名常量。
 *
 * **`doneLabel` 与 `unit` 拼出来的那句必须原样是 `已通过 X / 15 题`**：
 * 探针三个残局状态的 boot 绑着这条逐字文案（`bench/ui.probe.mjs` 里等 `puzzle-progress` 的那几处），
 * 改了它 boot 会超时——而超时比报错更难查。
 */
const PROGRESS_TEXTS = {
  loading: '正在读取挑战进度…',
  doneLabel: '已通过',
  unit: '题',
  action: '继续挑战',
  allDone: allDoneText(PUZZLES.length),
} as const

/** 每道题的题面盘。题库是写死的内容，模块载入时解析一次，列表重渲染不再碰字符画。 */
const PUZZLE_BOARDS = new Map(PUZZLES.map((entry) => [entry.id, parseBoardLines(entry.board.lines)]))
const EMPTY_BOARD = createBoard()

/** 残局挑战：按战术分类列题，进去之后用与课程同一套练习交互。 */
export function PuzzleScreen() {
  const loaded = useLearnStore((state) => state.loaded)
  const progress = useLearnStore((state) => state.progress)
  const isPuzzleDone = useLearnStore((state) => state.isPuzzleDone)
  const visit = useLearnStore((state) => state.visit)
  // 打开哪一道由地址决定（`/puzzles/<题目 id>`）；点顶栏进来时展开上次那道由导航 store 负责。
  const openId = useNavigationStore(({ route }) => (route.page === 'puzzles' ? route.puzzle : null))
  const { navigate, enterPage } = useNavigationStore.getState()
  /*
    「本次会话里打开过哪一类」。

    **只能记在这里，不能读 `lastVisited`**：点「← 残局列表」会把它清成 null，
    而列表页能显示的前提正是它不是一道有效的题——那条路到不了。
    代价是刷新之后偏好丢失，回退成「第一道没做的」。
  */
  const [lastCategory, setLastCategory] = useState<PuzzleCategory | null>(null)

  const puzzle = PUZZLES.find((entry) => entry.id === openId) ?? null
  // 打开的是哪一类就记哪一类——不管是点进来的，还是直达 / 后退 / 前进进来的。
  // 渲染期调整自己的 state（不放 effect，免得多一轮渲染）。
  if (puzzle !== null && puzzle.category !== lastCategory) setLastCategory(puzzle.category)

  // 地址里的题目不存在：回到列表，把地址也换掉，不报错页。
  useEffect(() => {
    if (openId !== null && puzzle === null) navigate({ page: 'puzzles', puzzle: null }, { replace: true })
  }, [openId, puzzle, navigate])

  const open = (id: string): void => {
    navigate({ page: 'puzzles', puzzle: id })
  }

  const backToList = (): void => {
    navigate({ page: 'puzzles', puzzle: null })
  }

  /**
   * 已通过的题数。
   *
   * **只数一次**，`allSolved` 也由它推（`done === PUZZLES.length`）——
   * 此前详情页用 `every(isPuzzleDone)`、列表页用 `filter(...).length`，
   * 同一个谓词两种数法。它必须定义在两个分支**之前**：详情页那一支要用它。
   */
  const done = PUZZLES.filter((entry) => isPuzzleDone(entry.id)).length

  if (puzzle !== null) {
    const next = nextPuzzleAfter(PUZZLES, puzzle.id)
    const mine = categoryProgress(PUZZLES, progress.solvedPuzzles).find(
      (entry) => entry.category === puzzle.category,
    )
    // 题库**不锁顺序**：做到最后一道 ≠ 前面的都做过了。这两个状态得分开，
    // 否则文案会说一句「十五道题都通过了」的假话（Phase 04 的同形缺陷）。
    const allSolved = done === PUZZLES.length

    /*
      刷新直达 `/puzzles/<id>` 时进度还没读回：那一刻挂上去，`alreadySolvedOnEntry`
      的快照恒为 false，做对之后会说「第一次做对」。所以等载入完成再挂（通常几毫秒）。
      不用「key 里带 loaded、载入后重建」：那样棋盘会先挂一份再整个换掉，
      期间的落子被清掉，量棋盘的人（以及 e2e）会撞上被卸载的那一份。
    */
    if (!loaded) return null

    return (
      <PuzzleView
        // 换题必须重建：`alreadySolvedOnEntry` 是挂载时取的快照，复用实例会串题。
        key={puzzle.id}
        puzzle={puzzle}
        onExit={backToList}
        exit={
          next === null
            ? {
                kind: 'allDone',
                allSolved,
                categoryDone: mine !== undefined && mine.done === mine.puzzles.length,
                total: PUZZLES.length,
                // 真的全做完了，这条链就到头了：教学 → 残局 → 实战。
                // 只是走到最后一道的话，出口是**回列表**接前面没做的题。
                run: () => {
                  if (!allSolved) {
                    backToList()
                    return
                  }
                  // 跨模块离开，手动清（理由同课程页的「去残局」）。
                  visit(null)
                  enterPage('battle')
                },
              }
            : {
                kind: 'next',
                // 「这一类做完了」要在**做过之后**判：`solvePuzzle` 是同步写 store 的，
                // 所以这次渲染读到的已完成列表里已经含当前这道题，
                // 不需要手工把它加进去（手工加就是第二份真相）。
                // `mine` 为 undefined 只在题库里没有这一分类时出现，那时不该说「全通过」。
                categoryDone: mine !== undefined && mine.done === mine.puzzles.length,
                run: () => {
                  open(next.id)
                },
              }
        }
      />
    )
  }

  // 按题库里分类出现的顺序列，一处都不重排——分类表本身已经在 `puzzles.ts` 里
  // 定过顺序了，这里再造一条就是第二个真相。
  const groups = categoryProgress(PUZZLES, progress.solvedPuzzles)
  const nextUp = resolveNextPuzzle(PUZZLES, progress.solvedPuzzles, lastCategory)

  return (
    <PageShell>
      <PageHeader
        title="残局挑战"
        description={`${PUZZLES.length} 道题按战术分成 ${CATEGORY_ORDER.length} 类。分类的先后是教学上的由浅入深，不是难度评级——每题只给局面和目标，解法由引擎现场算出来，所以走出别的取胜着法一样算对。`}
      />

      <div className="space-y-6">
        <ProgressBlock
          loaded={loaded}
          done={done}
          total={PUZZLES.length}
          testId="puzzle-progress"
          texts={PROGRESS_TEXTS}
          next={
            nextUp === null
              ? null
              : {
                  title: nextUp.title,
                  run: () => {
                    open(nextUp.id)
                  },
                }
          }
        />

        {groups.map((group) => (
          <section key={group.category} aria-labelledby={`category-${group.category}`}>
            <div className="flex items-baseline justify-between gap-3 px-1">
              {/*
                分类标题是 h2：不分组时读屏用户听到的是「十五个并列按钮」。
                层级也要对——h1 是「残局挑战」。
              */}
              <h2 id={`category-${group.category}`} className="text-sm font-semibold text-muted">
                {CATEGORY_LABELS[group.category]}
              </h2>
              {/*
                `X / Y` 必须在 h2 的**外面**：塞进标题文字里，覆盖率基线里
                `h2:一步获胜` 这些键就会变成 `h2:一步获胜 3 / 3`，旧键消失、
                棘轮按「丢了标题」报红（`quality/coverage.baseline.json` 里
                这一组实测有 6 条这样的键）。
              */}
              <span
                data-testid={`category-${group.category}-progress`}
                className="text-xs tabular-nums text-faint"
              >
                {group.done} / {group.puzzles.length}
              </span>
            </div>

            <ul className="mt-2 divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface shadow-panel">
              {group.puzzles.map((entry, index) => {
                const solved = isPuzzleDone(entry.id)
                const recommended = nextUp?.id === entry.id

                return (
                  <li key={entry.id}>
                    {/*
                      完成状态对读屏也得可读，而且要走**描述**、不走名称——
                      理由与课程卡片逐字相同（`LearnScreen.tsx` 的同一处注释：
                      名称答「这是什么」、描述答「它现在什么样」，
                      而名字随状态漂移会让语音控制点不中）。
                    */}
                    {solved && (
                      <span id={`puzzle-done-${entry.id}`} className="sr-only">
                        已完成
                      </span>
                    )}
                    <button
                      type="button"
                      aria-describedby={solved ? `puzzle-done-${entry.id}` : undefined}
                      onClick={() => open(entry.id)}
                      data-testid={`puzzle-${entry.id}`}
                      data-done={solved}
                      data-recommended={recommended}
                      className={cx(
                        // 一类题是一张卡、每道题是卡里的一行；焦点环往里收——理由同 `LearnScreen` 的同一处
                        'group flex w-full items-center gap-3 px-3 py-3 text-left transition active:brightness-95 focus-visible:-outline-offset-2',
                        // 推荐那一行只用**底色上一档**加权重，不铺 accent：
                        // 顶部那颗「继续挑战」才是本页唯一的主操作（§6.1）
                        // 悬停各往下走一档：推荐行已经是 `surface-2`，悬停也用它的话就没有反馈了
                        recommended ? 'bg-surface-2 hover:bg-border' : 'bg-surface hover:bg-surface-2',
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className={cx(
                          'grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-bold tabular-nums',
                          solved ? 'bg-good text-accent-fg' : 'border border-border-strong text-muted',
                        )}
                      >
                        {solved ? '✓' : index + 1}
                      </span>
                      {/* 题面。题名说的是战术，这张图说的是「长什么样」——回头找一道做过的题靠它 */}
                      <MiniBoard board={PUZZLE_BOARDS.get(entry.id) ?? EMPTY_BOARD} className="h-12 w-12" />
                      <span className="min-w-0">
                        <span className="block text-sm font-medium text-fg">{entry.title}</span>
                        {/*
                          类别。分组标题上已经有了，这里再来一遍不是冗余：
                          列表滚起来之后分组标题会滚出视野，卡片自己答得了
                          「这题是哪一类」——任务书 §三 也是这么要求的。
                          做成 12px 的次要文字，不加徽标、不加图标。
                        */}
                        <span className="block text-xs text-muted">
                          {CATEGORY_LABELS[entry.category]}
                        </span>
                      </span>
                      <span
                        aria-hidden="true"
                        // 悬停时往前探 2px：这一行是能点进去的。触屏没有悬停；减少动态下不动
                        // （Tailwind 4 的位移走 `translate` 属性，`transform-none` 关不掉它，得把位移本身归零）
                        className="ml-auto text-xs text-muted transition-transform group-hover:translate-x-0.5 motion-reduce:group-hover:translate-x-0"
                      >
                        ›
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
      </div>
    </PageShell>
  )
}
