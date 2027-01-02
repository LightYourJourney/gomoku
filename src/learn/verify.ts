import { candidateMoves } from '../ai/candidates'
import { analyzePoint, dominantThreat, hasDoubleThreat, isWinningPoint, type ShapeCount } from '../ai/patterns'
import { isForcedWinStart } from '../ai/threat'
import { idx, opponentOf, pointFromIdx } from '../core/board'
import { findWinLine, validateMove } from '../core/rules'
import type { Board, Player, Point } from '../core/types'
import { formatPoint } from '../lib/coords'
import { SHAPE_LABELS, threatLabel } from './shape-labels'
import type { PuzzleGoal } from './types'

/**
 * 判定结果。
 *
 * `inconclusive: true` 是「**未定**」：判题预算用光、没算完，既不能说对也不能说错。
 * 它仍挂在 `ok: false` 这一支上（没判对，出口不开），只是界面不许把它显示成「错」。
 * 普通判错不带这个字段，所以现有只看 `ok` / `reason` 的调用方不受影响。
 */
export type Verdict =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: string; readonly inconclusive?: true }

const OK: Verdict = { ok: true }

function fail(reason: string): Verdict {
  return { ok: false, reason }
}

/** 判题里给算杀留的预算。这是判题不是对局，不能让玩家等算杀跑满。 */
const JUDGE_THREAT_BUDGET_MS = 2000

/**
 * 落一手，返回**新的**棋盘。
 *
 * 与 `searchBoard` / `findForcedWin` 同一条硬约定：不改传入的棋盘。
 */
export function applyToBoard(board: Board, move: Point, player: Player): Board {
  const next = board.slice()
  next[idx(move.x, move.y)] = player
  return next
}

/** 全盘扫描有没有人已经连成五子。`findWinLine` 是围绕某一个点查的，所以逐子查一遍。 */
export function boardHasFive(board: Board): boolean {
  for (let i = 0; i < board.length; i++) {
    if (board[i] === 0) continue

    const point = pointFromIdx(i)
    if (findWinLine(board, point) !== null) return true
  }
  return false
}

/** 此刻 `player` 落子就能成五的全部空点。 */
export function winningPoints(board: Board, player: Player): Point[] {
  return candidateMoves(board, 1).filter((point) => isWinningPoint(board, point, player))
}

function pointList(points: readonly Point[]): string {
  return points.map(formatPoint).join('、')
}

/**
 * 「这一手做出的是 X」里的 X。
 *
 * `dominantThreat` 是给引擎的威胁判断用的，它不认二（二不构成威胁）；可教学要教二——
 * 直接拿它的 `'none'` 去说话，学习者会读到「这一手做出的是无」。所以威胁档之下再看二，
 * 真什么都没做出时直说「没有做出成形的棋型」。
 */
function madeShape(counts: ShapeCount): string {
  const threat = dominantThreat(counts)
  if (threat !== 'none') return `做出的是${threatLabel(threat)}`
  if (counts.openTwo > 0) return `做出的是${SHAPE_LABELS.openTwo}`
  if (counts.two > 0) return `做出的是${SHAPE_LABELS.two}`
  return '没有做出成形的棋型'
}

/**
 * 判一手棋有没有达成目标，并且**在没达成时说清为什么**。
 *
 * 只说「不对」等于没教。每种目标都有一条专门的解释，而且是算出来的
 * （对手的成五点在哪、这一手实际做出了什么棋型），不是写死的文案。
 */
export function judgeMove(
  board: Board,
  player: Player,
  move: Point,
  goal: PuzzleGoal,
  now: () => number,
): Verdict {
  const illegal = validateMove(board, move)
  if (illegal !== null) return fail('这里不能落子，换一个空的交叉点试试。')

  const after = applyToBoard(board, move, player)

  // 不论目标是什么，成五了就是做对了——为胜势判错只会让学习者困惑。
  if (findWinLine(after, move) !== null) return OK

  switch (goal.kind) {
    case 'win':
      return fail('这一手没有连成五子。找一找，哪个点补上去能凑满五个？')

    case 'blockFive': {
      const threats = winningPoints(after, opponentOf(player))
      if (threats.length === 0) return OK

      return fail(
        `你下了 ${formatPoint(move)}，但对手下一手还能在 ${pointList(threats)} 连成五子，没堵住。`,
      )
    }

    case 'makeShape': {
      const counts = analyzePoint(after, move, player)
      // 活四是任何目标下的胜势，一律判对；其余按**精确匹配**，不做档位比较。
      // 引擎的 SHAPE_VALUE 把冲四排在活三之上，但那是给搜索排序用的权重，
      // 不是教学上的包含关系——冲四与活三是两种互不包含的棋型。
      if (counts.openFour > 0) return OK
      if (counts[goal.shape] > 0) return OK

      return fail(
        `这一手${madeShape(counts)}，题目要求${SHAPE_LABELS[goal.shape]}。`,
      )
    }

    case 'doubleThreat': {
      const counts = analyzePoint(after, move, player)
      if (counts.openFour > 0) return OK
      if (hasDoubleThreat(counts)) return OK

      return fail(`这一手${madeShape(counts)}，还没有形成双重威胁。`)
    }

    case 'forcedWin': {
      // **必须在落子前的盘面上判**，并要求玩家这一手就是取胜链的第一步。
      // 拿落子后的盘面去调 findForcedWin 是错的：那个函数假定「传进来的盘面
      // 轮到攻方走」，而玩家落子之后轮到的是对手——等于白送一手，把输棋判成赢棋。
      const deadline = now() + JUDGE_THREAT_BUDGET_MS
      const starts = isForcedWinStart(board, player, move, {
        maxPlies: goal.maxPlies,
        allowThrees: false,
        deadline,
        now,
      })
      if (starts) return OK

      // 没找到有两种完全不同的原因：算完了确实没有，或者预算用光、根本没算完。
      // 后者什么结论都没有，不能说成「对手能防住」——那是在编造结论。
      if (now() >= deadline) {
        return {
          ok: false,
          reason: '这一手的取胜路线没算完（判题超时），没法确认对错。再点一次试试。',
          inconclusive: true,
        }
      }
      // 判题只认「以冲四开路」的取胜链（allowThrees: false，与 `solveMove` 同一口径）。
      // 话要说到这个范围为止：以活三开路的杀，判题器本来就不找。
      return fail('这一手之后，引擎没找到一条靠连续冲四强制取胜的路线。')
    }
  }
}

/**
 * 这道题在这个局面上成不成立。
 *
 * 判的是**题目**，不是玩家的着法——与「目标是否已经达成」是两件事：题目
 * 可解的定义就是「存在一手能达成目标」，用它当「已达成」的判据会自相矛盾。
 */
export function checkPrecondition(board: Board, player: Player, goal: PuzzleGoal): Verdict {
  switch (goal.kind) {
    case 'blockFive': {
      const threats = winningPoints(board, opponentOf(player))
      return threats.length > 0
        ? OK
        : fail('这个局面里对手没有成五点，没有可挡的东西，题目不成立。')
    }

    case 'forcedWin':
      // 一手取胜请用 win 表达；硬凑成 forcedWin 会让判定走空（maxPlies 1 时
      // attack 一进来就因 remaining < 1 收手）。
      return goal.maxPlies >= 3
        ? OK
        : fail('forcedWin 的 maxPlies 至少要 3——一手取胜请用 win 表达。')

    case 'win':
    case 'makeShape':
    case 'doubleThreat':
      return OK
  }
}
