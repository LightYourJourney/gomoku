import { describe, expect, it } from 'vitest'
import { createBoard, idx, opponentOf } from '../core/board'
import { findWinLine } from '../core/rules'
import { BLACK, BOARD_SIZE, CELL_COUNT, WHITE, type Board, type Player, type Point } from '../core/types'
import { boardFromLines, nearlyFullBoard } from '../test/board-fixtures'
import { findForcedWin, isForcedWinStart, type ThreatSearchOptions } from './threat'

const NEVER = Number.POSITIVE_INFINITY

function options(patch: Partial<ThreatSearchOptions> = {}): ThreatSearchOptions {
  return {
    maxPlies: 12,
    allowThrees: false,
    deadline: NEVER,
    now: () => 0,
    ...patch,
  }
}

/** 排布：x=3,4,5 三颗黑子，两端都空。 */
const OPEN_THREE = boardFromLines(['...............', '...............', '...............', '...BBB.........'])

/** 黑棋已四连，第 2 点与第 7 点都能成五。 */
const FOUR_IN_ROW = boardFromLines(['...............', '...............', '...............', '...BBBB........'])

describe('findForcedWin —— VCF', () => {
  it('一步成五时直接返回该点', () => {
    const result = findForcedWin(FOUR_IN_ROW, BLACK, options())

    expect(result.move).not.toBeNull()
    expect(result.plies).toBe(1)
    expect([{ x: 2, y: 3 }, { x: 7, y: 3 }]).toContainEqual(result.move)
  })

  it('活三能走成活四：三步取胜', () => {
    // 补上任何一端都成两端开口的四，对手只能堵一端，另一端成五。
    // 两端等价，不指定具体是哪一端。
    const result = findForcedWin(OPEN_THREE, BLACK, options())

    expect([{ x: 2, y: 3 }, { x: 6, y: 3 }]).toContainEqual(result.move)
    expect(result.plies).toBe(3)
  })

  it('没有杀时返回 null', () => {
    const quiet = boardFromLines(['...............', '...............', '...............', '...B.B.........'])

    expect(findForcedWin(quiet, BLACK, options()).move).toBeNull()
  })

  it('对手能反先成五时不算杀', () => {
    // 黑棋活三，但白棋已经有四连、下一手就能成五——黑棋来不及
    const board = boardFromLines([
      '...............',
      '...............',
      '...............',
      '...BBB.........',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...WWWW........',
    ])

    expect(findForcedWin(board, BLACK, options()).move).toBeNull()
  })

  it('maxPlies 用尽即收手，返回 null', () => {
    // 活三需要 3 手，只给 2 手就找不出来
    expect(findForcedWin(OPEN_THREE, BLACK, options({ maxPlies: 2 })).move).toBeNull()
    expect(findForcedWin(OPEN_THREE, BLACK, options({ maxPlies: 3 })).move).not.toBeNull()
  })

  it('超时返回 null，绝不返回未验证的着法', () => {
    const expired = options({ deadline: 0, now: () => 1_000 })

    const result = findForcedWin(OPEN_THREE, BLACK, expired)

    expect(result.move).toBeNull()
    expect(result.plies).toBe(0)
  })

  it('返回的杀着一定落在空位上', () => {
    for (const board of [FOUR_IN_ROW, OPEN_THREE]) {
      const move = findForcedWin(board, BLACK, options()).move
      expect(move).not.toBeNull()
      expect(board[idx(move!.x, move!.y)]).toBe(0)
    }
  })

  it('不修改传入的棋盘', () => {
    const before = Uint8Array.from(OPEN_THREE)

    findForcedWin(OPEN_THREE, BLACK, options())

    expect(OPEN_THREE).toEqual(before)
  })

  it('接近满盘时不越界、不死循环', () => {
    const almostFull = nearlyFullBoard()

    expect(() => findForcedWin(almostFull, WHITE, options())).not.toThrow()
  })

  it('空盘上没有杀', () => {
    expect(findForcedWin(boardFromLines([]), BLACK, options()).move).toBeNull()
  })
})

describe('findForcedWin —— VCT', () => {
  it('开启活三后搜索量显著上升，证明这个开关真的在起作用', () => {
    // 用严格大于而不是「不少于」：`allowThrees` 一旦彻底失效，两个数会相等，
    // `>=` 照样通过——那就成了一条永远绿的死断言。
    const board = boardFromLines([
      '...............',
      '...............',
      '...............',
      '...BBB.........',
      '...............',
      '...............',
      '......BBB......',
    ])

    const vcf = findForcedWin(board, BLACK, options({ allowThrees: false }))
    const vct = findForcedWin(board, BLACK, options({ allowThrees: true }))

    expect(vct.nodes).toBeGreaterThan(vcf.nodes)
  })

  it('白棋能反先成五时，开不开活三都一律不算杀', () => {
    // 黑棋活三看似能做杀，但白棋已经四连、下一手就成五，黑棋来不及。
    //
    // 这条用例原先用的是「黑活三 + 白活三」的局面，并配了一个
    // `if (move !== null)` 的守卫——结果引擎在那个局面**确实**找得到杀
    // （补一端成活四，白棋来不及反先），守卫把这件事整个盖住了：
    // 用例名说的是「有反先威胁」，局面演示的却是「没有反先威胁」。
    // 换成真正被反先的局面，并把 null 断言写死。
    const board = boardFromLines([
      '...............',
      '...............',
      '...............',
      '...BBB.........',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...WWWW........',
    ])

    for (const allowThrees of [false, true]) {
      const result = findForcedWin(board, BLACK, options({ allowThrees }))

      expect(result.move).toBeNull()
      expect(result.plies).toBe(0)
    }
  })

  it('同样不修改传入的棋盘', () => {
    const board = boardFromLines([
      '...............',
      '...............',
      '...............',
      '...BBB.........',
      '...............',
      '......BBB......',
    ])
    const before = Uint8Array.from(board)

    findForcedWin(board, BLACK, options({ allowThrees: true }))

    expect(board).toEqual(before)
  })

  it('空盘与满盘上都不崩', () => {
    for (const board of [boardFromLines([]), boardFromLines(['BWBWBWBWBWBWBWB'])]) {
      expect(() => findForcedWin(board, BLACK, options({ allowThrees: true }))).not.toThrow()
    }
  })
})

describe('isForcedWinStart —— 某一手是不是取胜链的第一步', () => {
  /**
   * 黑棋 (4,7)(5,7)(6,7)，白棋堵住右端。
   *
   * 补左端 (3,7) 做出**活四**（成五点 (2,7) 与 (7,7) 两端开口）→ 三步取胜；
   * 补右端 (7,7) 只是**冲四**（只剩 (3,7) 一个成五点）→ 白棋堵掉就没了。
   */
  const ONE_END_BLOCKED = boardFromLines([
    '...............',
    '...............',
    '...............',
    '...............',
    '...............',
    '...............',
    '...............',
    '....BBB.W......',
  ])

  it('给出真正做得出活四的那一手时为真', () => {
    expect(isForcedWinStart(ONE_END_BLOCKED, BLACK, { x: 3, y: 7 }, options({ maxPlies: 5 }))).toBe(true)
  })

  it('做出一个冲四、对手堵掉就没事了，为假', () => {
    // 这条是「走子后再调 findForcedWin」那个错法的照妖镜：那种写法把盘面交给
    // 一个「假定轮到攻方走」的函数，而玩家落子之后轮到的是对手，等于白送一手。
    // 实测白棋在 (3,7) 堵掉之后，黑棋 9 手内都没有杀。
    expect(isForcedWinStart(ONE_END_BLOCKED, BLACK, { x: 7, y: 7 }, options({ maxPlies: 9 }))).toBe(false)
  })

  it('已成四时两端都算取胜链的第一步', () => {
    const four = boardFromLines(['...............', '...............', '...............', '...BBBB........'])

    expect(isForcedWinStart(four, BLACK, { x: 2, y: 3 }, options())).toBe(true)
    expect(isForcedWinStart(four, BLACK, { x: 7, y: 3 }, options())).toBe(true)
  })

  it('和取胜无关的普通着法为假', () => {
    expect(isForcedWinStart(ONE_END_BLOCKED, BLACK, { x: 0, y: 0 }, options())).toBe(false)
  })

  it('盘上有现成的成五点时，只有走它才算；走别处不因为「反正能成五」就算数', () => {
    // 黑冲四，唯一的成五点是 H12（7,3）。问的是「玩家走的这一手」，不是「局面有没有杀」：
    // 走了别处，白堵上 H12 就没有了。判题与提示都靠这个区别——不然残局里随便落一子都判对。
    const rushFour = boardFromLines(['...............', '...............', '...............', '..WBBBB........'])

    expect(isForcedWinStart(rushFour, BLACK, { x: 7, y: 3 }, options())).toBe(true)
    // 紧挨着的一手与远处的一手，都不是
    expect(isForcedWinStart(rushFour, BLACK, { x: 8, y: 3 }, options())).toBe(false)
    expect(isForcedWinStart(rushFour, BLACK, { x: 7, y: 4 }, options())).toBe(false)
    expect(isForcedWinStart(rushFour, BLACK, { x: 12, y: 12 }, options())).toBe(false)
  })

  it('落在已占用的点上为假', () => {
    expect(isForcedWinStart(ONE_END_BLOCKED, BLACK, { x: 4, y: 7 }, options())).toBe(false)
  })

  it('maxPlies 不够时为假', () => {
    // 活三成活四要 3 手，只给 2 手就找不出来
    const three = boardFromLines(['...............', '...............', '...............', '...BBB.........'])

    expect(isForcedWinStart(three, BLACK, { x: 2, y: 3 }, options({ maxPlies: 2 }))).toBe(false)
    expect(isForcedWinStart(three, BLACK, { x: 2, y: 3 }, options({ maxPlies: 3 }))).toBe(true)
  })

  it('不改传入的棋盘', () => {
    const before = Uint8Array.from(ONE_END_BLOCKED)

    isForcedWinStart(ONE_END_BLOCKED, BLACK, { x: 3, y: 7 }, options())

    expect(ONE_END_BLOCKED).toEqual(before)
  })
})

describe('冲四逼出来的堵子顺手成四——下一手冲四不能无视它', () => {
  /*
   * 黑先。黑有两手冲四可选：
   *
   * - H8（7,7）：横向 E8–H8 成四，白只能堵 I8（8,7）。可这颗堵子把白的 I 列（I11–I9，上端被黑 I12 挡住）
   *   接成了四，白下一手 I7（8,8）就成五。黑此时手里唯一的冲四 J7（9,8）不堵 I7——走了就是白成五。
   *   所以 H8 **不是**杀棋的起点。
   * - J7（9,8）：斜向 J7–M10 成四，白只能堵 I6（8,9），这颗堵子什么也没做成。黑接着 I7（8,8）：
   *   G7–J7 两端都空，活四，五手胜。
   *
   * 也就是说：两手冲四谁先谁后，一个是杀、一个是送。算杀在冲四分支里若不查「守方此刻有没有成五点」，
   * 就会把 H8 → I8 → J7（无视白的成五点）→ I6 → I7 这条走不通的线当成七手杀报出来。
   * （2026-12-21 之前，撤掉那道检查没有任何一条用例会红——活四分支的同一道检查有用例，冲四分支没有。）
   */
  const board = boardFromLines([
    'W..............',
    '...............',
    '...............',
    '........B......',
    '........W....W.',
    '........W...B..',
    '........W..B...',
    '...WBBB...B....',
    '......BB.......',
    '...............',
    '..............W',
    '...............',
    '...............',
    '...............',
    'W.............W',
  ])
  const H8 = { x: 7, y: 7 }
  const J7 = { x: 9, y: 8 }

  it('先冲 H8 不是杀棋的起点；先冲 J7 才是', () => {
    expect(isForcedWinStart(board, BLACK, H8, options())).toBe(false)
    expect(isForcedWinStart(board, BLACK, J7, options())).toBe(true)
  })

  it('findForcedWin 报出的首手不是 H8，而且自己过得了 isForcedWinStart', () => {
    const result = findForcedWin(board, BLACK, options())

    // 能赢的起点不止 J7 一个（先冲 I8 逼白占 H8、再走 J7 也成立），所以不钉具体坐标与手数。
    expect(result.move).not.toBeNull()
    expect(result.move).not.toEqual(H8)
    expect(isForcedWinStart(board, BLACK, result.move!, options())).toBe(true)
  })

  it('局面如描述：H8、I8 之后，黑再走 J7 挡不住白 I7 成五', () => {
    const after = board.slice()
    after[idx(7, 7)] = BLACK
    after[idx(8, 7)] = WHITE
    after[idx(9, 8)] = BLACK
    after[idx(8, 8)] = WHITE

    expect(findWinLine(after, { x: 8, y: 8 })).toHaveLength(5)
  })
})

/**
 * 「宁可说没找到，也绝不给出没验证过的杀」——上面的手摆局面只钉住了几种已知形状。
 * 这里在随机局面上把 `findForcedWin` 报出的**每一条**杀从头走到成五，裁判只有规则层
 * （`findWinLine`），不看引擎的任何棋型判断：
 *
 * - 攻方每一手落下后，守方不能有现成的成五点（否则守方直接赢，这不是杀）；
 * - 攻方这一手必须真的做出成五点：两个以上即胜，恰好一个则守方只有堵它这一手；
 * - 走到最后攻方必须真的连成五子，而且用掉的手数不超过它自己报的 `plies`。
 *
 * 连续冲四的守方应手唯一，所以这样走一遍就是一份完整的证明，不需要第二个搜索引擎。
 */
describe('findForcedWin —— 随机局面上报出的杀逐手可核对', () => {
  /** 规则层的成五点：逐个空位试放，问 `findWinLine`。 */
  function fivePoints(board: Board, player: Player): Point[] {
    const points: Point[] = []
    for (let at = 0; at < CELL_COUNT; at++) {
      if (board[at] !== 0) continue
      const point = { x: at % BOARD_SIZE, y: Math.floor(at / BOARD_SIZE) }
      board[at] = player
      if (findWinLine(board, point) !== null) points.push(point)
      board[at] = 0
    }
    return points
  }

  /** 黑白交替落在一小块区域里的随机局面，盘上没有现成的五连。 */
  function randomPosition(random: () => number): { board: Board; player: Player } {
    const board = createBoard()
    const stones = 8 + Math.floor(random() * 36)
    const cx = 3 + Math.floor(random() * 9)
    const cy = 3 + Math.floor(random() * 9)
    const span = 2 + Math.floor(random() * 4)
    let player: Player = BLACK
    let placed = 0
    for (let tries = 0; tries < 4000 && placed < stones; tries++) {
      const x = cx + Math.floor(random() * (2 * span + 1)) - span
      const y = cy + Math.floor(random() * (2 * span + 1)) - span
      if (x < 0 || x >= BOARD_SIZE || y < 0 || y >= BOARD_SIZE || board[idx(x, y)] !== 0) continue
      board[idx(x, y)] = player
      if (findWinLine(board, { x, y }) !== null) {
        board[idx(x, y)] = 0
        continue
      }
      player = opponentOf(player)
      placed++
    }
    return { board, player }
  }

  /** 沿引擎报的杀走到底；走不通就返回原因。 */
  function walk(start: Board, player: Player, claimed: number): string | null {
    const board = start.slice()
    const opponent = opponentOf(player)
    let remaining = claimed

    while (remaining >= 1) {
      const step = findForcedWin(board, player, options({ maxPlies: remaining }))
      if (step.move === null) return `还剩 ${remaining} 手时这条杀断了`
      if (step.plies > remaining) return `报了 ${step.plies} 手，超过剩余的 ${remaining} 手`
      if (board[idx(step.move.x, step.move.y)] !== 0) return '杀着落在已有棋子上'

      board[idx(step.move.x, step.move.y)] = player
      if (findWinLine(board, step.move) !== null) return null
      if (fivePoints(board, opponent).length > 0) return '攻方落子后守方有现成的成五点'

      const mine = fivePoints(board, player)
      if (mine.length === 0) return '攻方这一手没有做出任何成五点'
      // 两个成五点：守方没有成五点可抢先，只堵得住一个。还得剩下「守方一手 + 我成五」两手。
      if (mine.length >= 2) return remaining >= 3 ? null : '活四需要三手，剩余手数不够'

      board[idx(mine[0]!.x, mine[0]!.y)] = opponent
      remaining -= 2
    }
    return '手数用完仍未成五'
  }

  it('400 个随机局面：每条杀都能走到成五，长度不超过它自己报的手数', { timeout: 60_000 }, () => {
    let state = 0x7e57c0de
    const random = () => {
      state = (state + 0x6d2b79f5) >>> 0
      let t = state
      t = Math.imul(t ^ (t >>> 15), t | 1)
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
    const failures: string[] = []
    let found = 0
    let long = 0

    for (let round = 0; round < 400; round++) {
      const { board, player } = randomPosition(random)
      // 双方都没有现成成五点的局面才交给算杀（`runSearch` 也是先过这两道捷径）。
      if (fivePoints(board, player).length > 0 || fivePoints(board, opponentOf(player)).length > 0) continue

      const before = board.slice()
      // 按「读了几次时钟」限时：个别局面的冲四分支极多，不设上限会把这条用例拖到数秒。
      // 超时只会让引擎说「没找到」，不影响这里要核对的东西——报出来的杀对不对。
      let ticks = 0
      const result = findForcedWin(
        board,
        player,
        options({ maxPlies: 13, deadline: 3_000, now: () => ticks++ }),
      )
      expect(board).toEqual(before)
      if (result.move === null) continue

      found++
      if (result.plies >= 7) long++
      // 首手同时必须被 `isForcedWinStart` 认可——判题与提示走的是那一个入口。
      if (!isForcedWinStart(board, player, result.move, options({ maxPlies: 13 }))) {
        failures.push(`第 ${round} 轮：findForcedWin 的首手不被 isForcedWinStart 认可`)
      }
      const why = walk(board, player, result.plies)
      if (why !== null) {
        failures.push(`第 ${round} 轮（${player === BLACK ? '黑' : '白'}，报 ${result.plies} 手）：${why}`)
      }
    }

    // 样本里得真有杀、也得有长链：全是「没找到」时上面的核对一次都不会跑。
    expect(found).toBeGreaterThan(60)
    expect(long).toBeGreaterThan(20)
    expect(failures).toEqual([])
  })
})
