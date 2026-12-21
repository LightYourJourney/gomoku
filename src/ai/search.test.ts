import { describe, expect, it } from 'vitest'
import { createBoard, idx, pointFromIdx } from '../core/board'
import { applyMove, replay } from '../core/game'
import { BLACK, WHITE, type Board, type Player } from '../core/types'
import { boardFromLines, nearlyFullBoard } from '../test/board-fixtures'
import { startAiCounters, stopAiCounters } from './metrics'
import { isWinningPoint } from './patterns'
import { DIFFICULTY_PARAMS } from './difficulty'
import {
  chooseMove,
  fromTableScore,
  prescreenCandidates,
  searchBoard,
  searchOptionsFor,
  settleLeaf,
  toTableScore,
} from './search'
import { createIncrementalEvaluator } from './incrementalEvaluate'
import { WIN_SCORE, type Difficulty, type SearchRequest, type SearchResponse } from './types'

/** `purpose` 不在可覆盖之列：会被展开成 `RequestPurpose | undefined`，破坏必填性。 */
function ask(
  board: Board,
  player: Player,
  difficulty: Difficulty = 'easy',
  extra: Partial<Omit<SearchRequest, 'board' | 'player' | 'difficulty'>> = {},
): SearchResponse {
  return chooseMove({
    requestId: 1,
    gameVersion: 0,
    board,
    player,
    difficulty,
    purpose: 'play',
    ...extra,
  })
}

describe('双四不能被宽度截掉', () => {
  // F4 D13 G4 E13 J4 F13 H2 D12 H3 E12 H6 D11。白有六个能做活四的点；
  // 黑 H4 却能同时威胁 I4 和 H5。原来的排序把它当一个冲四，排到第 14。
  const game = replay([
    { x: 5, y: 11 }, { x: 3, y: 2 }, { x: 6, y: 11 }, { x: 4, y: 2 },
    { x: 9, y: 11 }, { x: 5, y: 2 }, { x: 7, y: 13 }, { x: 3, y: 3 },
    { x: 7, y: 12 }, { x: 4, y: 3 }, { x: 7, y: 9 }, { x: 3, y: 4 },
  ])
  const fork = { x: 7, y: 11 }

  it.each(['beginner', 'easy'] as const)('%s 不开算杀也看得到 H4', (difficulty) => {
    expect(game.version).toBe(12)
    const result = searchBoard(game.board, game.current, searchOptionsFor(DIFFICULTY_PARAMS[difficulty]), () => 0)
    expect(result.move).toEqual(fork)
    expect(result.depth).toBe(DIFFICULTY_PARAMS[difficulty].depth)
  })

  it('逐个试过白棋全部合法应手，黑都能在 I4 或 H5 成五', () => {
    const attack = applyMove(game, fork)
    if (!attack.ok) throw new Error(attack.error)
    let replies = 0
    for (let i = 0; i < game.board.length; i++) {
      const reply = applyMove(attack.state, pointFromIdx(i))
      if (!reply.ok) continue
      replies++
      const wins = [{ x: 8, y: 11 }, { x: 7, y: 10 }].some((point) => {
        const end = applyMove(reply.state, point)
        return end.ok && end.state.winner === BLACK
      })
      expect(wins).toBe(true)
    }
    expect(replies).toBe(212)
  })

  it('初级不开算杀，选到双四也能直接证明下一手必胜', () => {
    const result = ask(game.board, BLACK, 'easy', { purpose: 'hint' })
    expect(result.urgency).toBe('win')
    expect(result.candidates.map((c) => c.move)).toEqual([fork])
  })

  it('预算耗尽时也不放弃双四，仍然如实标为兜底', () => {
    const result = ask(game.board, BLACK, 'easy', { budgetMs: 0 })
    expect(result.move).toEqual(fork)
    expect(result.confidence).toBe('fallback')
  })
})

describe('chooseMove —— 必胜与必防', () => {
  it('己方有四连时立即补成五', () => {
    const board = boardFromLines([
      '...............',
      '...............',
      '...BBBB........',
    ])

    const result = ask(board, BLACK)

    expect(result.reason).toBe('win')
    expect(result.confidence).toBe('shortcut')
    expect([{ x: 2, y: 2 }, { x: 7, y: 2 }]).toContainEqual(result.move)
  })

  it('对手有四连时立即堵住', () => {
    const board = boardFromLines([
      '...............',
      '...............',
      '..BWWWW........',
    ])

    const result = ask(board, BLACK)

    expect(result.reason).toBe('block')
    // 捷径不冒充搜索：没有展开常规搜索的结论不说成「搜满」
    expect(result.confidence).toBe('shortcut')
    expect(result.move).toEqual({ x: 7, y: 2 })
  })

  it('能赢的时候不会去防守', () => {
    // 黑棋自己有四连，白棋也有四连；黑棋应当直接取胜。
    const board = boardFromLines([
      '...............',
      '...BBBB........',
      '...............',
      '..W.WWWW.......',
    ])

    const result = ask(board, BLACK)

    expect(result.reason).toBe('win')
    expect([{ x: 2, y: 1 }, { x: 7, y: 1 }]).toContainEqual(result.move)
  })

  it('白棋同样会补成五', () => {
    const board = boardFromLines([
      '...............',
      '...............',
      '...WWWW........',
    ])

    const result = ask(board, WHITE)

    expect(result.reason).toBe('win')
    expect([{ x: 2, y: 2 }, { x: 7, y: 2 }]).toContainEqual(result.move)
  })
})

describe('chooseMove —— 战术判断', () => {
  it('对手活三时必须应对', () => {
    const board = boardFromLines([
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '.....WWW.......',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      'B..............',
    ])

    const result = ask(board, BLACK)

    expect([{ x: 4, y: 7 }, { x: 8, y: 7 }]).toContainEqual(result.move)
  })

  it('不会放过自己成四的机会', () => {
    const board = boardFromLines([
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '.....BBB.......',
      '.....WW........',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
    ])

    const result = ask(board, BLACK)

    expect([{ x: 4, y: 7 }, { x: 8, y: 7 }]).toContainEqual(result.move)
  })
})

describe('chooseMove —— 开局与边界', () => {
  it('空盘时下天元', () => {
    const result = ask(createBoard(), BLACK)

    expect(result.move).toEqual({ x: 7, y: 7 })
    expect(result.reason).toBe('opening')
    expect(result.confidence).toBe('shortcut')
  })

  it('满盘时没有可走的着法', () => {
    const board = createBoard()
    board.fill(1)

    const result = ask(board, BLACK)

    expect(result.move).toBeNull()
    expect(result.reason).toBe('no_move')
  })

  it('返回的着法一定落在空位上', () => {
    const board = boardFromLines([
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '.....BWB.......',
    ])

    const result = ask(board, WHITE)

    expect(result.move).not.toBeNull()
    expect(board[result.move!.y * 15 + result.move!.x]).toBe(0)
  })
})

describe('chooseMove —— 时间预算', () => {
  it('预算极小时仍然返回一个合法着法，并标记为超时回退', () => {
    const board = boardFromLines([
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '.....BWB.......',
    ])

    const result = ask(board, WHITE, 'expert', { budgetMs: 0 })

    expect(result.move).not.toBeNull()
    expect(result.reason).toBe('timeout')
    // 一层都没搜完才是兜底；搜完了若干层再超时是另一回事
    expect(result.confidence).toBe(result.depth === 0 ? 'fallback' : 'partial')
    expect(board[result.move!.y * 15 + result.move!.x]).toBe(0)
  })

  it('预算充足时搜满这一档的深度', () => {
    const board = boardFromLines([
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '.....BWB.......',
    ])

    const result = ask(board, WHITE, 'easy', { budgetMs: 5000 })

    expect(result.reason).toBe('search')
    expect(result.confidence).toBe('complete')
    expect(result.depth).toBe(DIFFICULTY_PARAMS.easy.depth)
  })

  it('记录搜索耗时与节点数', () => {
    const board = boardFromLines([
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '.....BWB.......',
    ])

    const result = ask(board, WHITE)

    expect(result.elapsedMs).toBeGreaterThanOrEqual(0)
    expect(result.nodes).toBeGreaterThan(0)
  })
})

describe('searchBoard —— 置换表与注入时钟', () => {
  // 中盘局面：多个方向都有应手，不同着法次序容易走到同一局面（换位）
  const MIDGAME = boardFromLines([
    '...............',
    '...............',
    '...............',
    '...............',
    '......WB.......',
    '.....BWB.......',
    '......BW.......',
    '.......B.......',
  ])

  const options = {
    width: 10,
    maxDepth: 4,
    budgetMs: 60_000,
    transposition: true,
    threatPlies: 0,
    threatThrees: false,
    attack: 1,
    defense: 1,
  }
  const clock = (): number => 0

  it('开启置换表后节点数少于关闭时', () => {
    const withTable = searchBoard(MIDGAME, WHITE, options, clock)
    const withoutTable = searchBoard(MIDGAME, WHITE, { ...options, transposition: false }, clock)

    expect(withTable.nodes).toBeLessThan(withoutTable.nodes)
  })

  it('置换表确实产生过命中', () => {
    // 没有这一条，上面的节点数对比可能只是两个相等的数在互相比较
    const result = searchBoard(MIDGAME, WHITE, options, clock)

    expect(result.ttHits).toBeGreaterThan(0)
  })

  it('开启置换表不改变必胜局面的结论', () => {
    // 用有唯一正确着法的局面：黑棋四连，两端都能成五，随便选一端都是胜
    const mustWin = boardFromLines(['...............', '...............', '...BBBB........'])
    const winOptions = {
      width: 10,
      maxDepth: 4,
      budgetMs: 60_000,
      transposition: true,
      threatPlies: 0,
      threatThrees: false,
      attack: 1,
      defense: 1,
    }

    const withTable = searchBoard(mustWin, BLACK, winOptions, clock)
    const withoutTable = searchBoard(mustWin, BLACK, { ...winOptions, transposition: false }, clock)

    expect(withTable.score).toBe(withoutTable.score)
    expect([{ x: 2, y: 2 }, { x: 7, y: 2 }]).toContainEqual(withTable.move)
  })

  it('必胜分值不随搜索深度漂移（走的是 negamax，不是「直接成五」捷径）', () => {
    // 原先用的是 `...BBBB` 黑先：根上一步成五，`searchRoot` 的捷径直接返回，
    // 根本没进 negamax 与置换表——这条用例什么都没钉住。现在是活三：
    // 黑做活四（ply 0）→ 白只能堵一头（ply 1）→ 黑成五（ply 2），必胜分来自内部节点。
    const mustWin = boardFromLines(['...............', '...............', '....BBB........'])
    const base = {
      width: 10,
      budgetMs: 60_000,
      transposition: true,
      threatPlies: 0,
      threatThrees: false,
      attack: 1,
      defense: 1,
    }

    // maxDepth 3 起 ply 2 是内部节点，5 层则多出两层余量——两边必须是同一个分
    const shallow = searchBoard(mustWin, BLACK, { ...base, maxDepth: 3 }, clock)
    const deep = searchBoard(mustWin, BLACK, { ...base, maxDepth: 5 }, clock)

    expect(shallow.reason).toBe('search')
    expect(shallow.score).toBeGreaterThan(WIN_SCORE - 1_000)
    expect(shallow.score).toBe(deep.score)
  })

  it('内部节点判出的必胜分带着距离：黑做活四、白堵一头、黑在 ply 2 成五，就是 WIN_SCORE - 2', () => {
    /*
     * 上一条只要求「深浅两次同分」，两边都返回不带距离的 `WIN_SCORE` 也照样相等——
     * 撤掉 `negamax` 里的 `- ply` 它是绿的。距离是「越早赢越好、越晚输越好」的全部依据：
     * 没有它，三手杀与七手杀同分，引擎会在能收的时候绕路。
     * 这里不开算杀、不开威胁叶子结算（`threatEval` 缺省），必胜分只能来自内部节点的成五判定。
     */
    const mustWin = boardFromLines(['...............', '...............', '....BBB........'])
    const base = {
      width: 10,
      budgetMs: 60_000,
      transposition: true,
      threatPlies: 0,
      threatThrees: false,
      attack: 1,
      defense: 1,
    }

    for (const maxDepth of [3, 4, 5]) {
      const result = searchBoard(mustWin, BLACK, { ...base, maxDepth }, clock)

      expect(result.reason, `maxDepth=${maxDepth}`).toBe('search')
      expect(result.score, `maxDepth=${maxDepth}`).toBe(WIN_SCORE - 2)
      // 根上那一手必须真的做出活四：(3,2) 或 (7,2)
      expect([{ x: 3, y: 2 }, { x: 7, y: 2 }], `maxDepth=${maxDepth}`).toContainEqual(result.move)
    }
  })

  it('必胜分存表/查表的换算：同一局面在不同 ply 命中时，距根步数按命中处重算', () => {
    // 归一化本身的单测。在当前引擎里它是**防御性**的：表只活在一次搜索内，
    // 而每一层恰好落一子，同一局面在一次搜索里只会出现在同一个 ply——上面那条
    // 行为测试因此分辨不出换算有没有做（撤掉换算它照样绿）。直接钉换算函数，
    // 将来表若跨搜索复用（根变了、ply 就变了），这里先红。
    const winAtNodePlusOne = WIN_SCORE - 5 // 在 ply 4 的节点上算出：下一手（ply 5）成五
    const stored = toTableScore(winAtNodePlusOne, 4)
    expect(fromTableScore(stored, 4)).toBe(winAtNodePlusOne)
    expect(fromTableScore(stored, 2)).toBe(WIN_SCORE - 3)
    // 负的必胜分（必败）对称
    expect(fromTableScore(toTableScore(-(WIN_SCORE - 5), 4), 2)).toBe(-(WIN_SCORE - 3))
    // 非必胜分原样
    expect(fromTableScore(toTableScore(12_345, 4), 2)).toBe(12_345)
  })

  it('注入的时钟走到预算耗尽时返回超时回退，并给出合法着法', () => {
    let ticks = 0
    // 第一次调用给起点，之后每次直接跳过预算
    const expiringClock = (): number => {
      ticks++
      return ticks === 1 ? 0 : 10_000
    }

    const result = searchBoard(MIDGAME, WHITE, { ...options, budgetMs: 100 }, expiringClock)

    expect(result.reason).toBe('timeout')
    expect(result.move).not.toBeNull()
    expect(MIDGAME[result.move!.y * 15 + result.move!.x]).toBe(0)
  })

  it('预算在子树中途耗尽时仍返回合法着法', () => {
    // 时钟在第 N 次读取后突然跳过预算：前面几次读取让搜索真正进入子树、落子若干层，
    // 再触发 hasExpired。这条覆盖的是**早退路径**——撤销栈若在这个出口上失衡，
    // 多出来的 undo 会直接抛错。它不单独证明分数等价（那由增量评估的差分测试负责）。
    for (const limit of [5, 15, 40]) {
      let ticks = 0
      const clock = (): number => {
        ticks++
        if (ticks === 1) return 0
        return ticks > limit ? 10_000 : 1
      }

      const result = searchBoard(MIDGAME, WHITE, { ...options, budgetMs: 100 }, clock)

      expect(result.reason).toBe('timeout')
      expect(result.move).not.toBeNull()
      expect(MIDGAME[result.move!.y * 15 + result.move!.x]).toBe(0)
    }
  })

  it('中途超时的那一层整层作废：交出的着法、分值与深度都来自上一层完整搜完的结果', () => {
    // AI_ENGINE.md：超时时返回**最后一次完整迭代**的结论，没搜完的那一层不算数。
    // 先量出「搜完第 1 层、刚进入第 2 层」要读几次时钟，再让时钟恰好在第 2 层里过期。
    const depthOne = { ...options, maxDepth: 1, budgetMs: 1_000_000 }
    let reads = 0
    const counting = (): number => {
      reads++
      return 0
    }
    const reference = searchBoard(MIDGAME, WHITE, depthOne, counting)
    const readsForDepthOne = reads
    expect(reference.depth).toBe(1)

    for (const extra of [1, 3, 10]) {
      let ticks = 0
      // 前 readsForDepthOne 次读数都在预算内（第 1 层完整搜完），之后多给 extra 次就过期——
      // 过期点因此落在第 2 层的子树里。
      const clock = (): number => {
        ticks++
        return ticks <= readsForDepthOne + extra ? 0 : 1_000_000
      }

      const result = searchBoard(MIDGAME, WHITE, { ...options, maxDepth: 4, budgetMs: 100 }, clock)

      expect(result.reason, `extra=${extra}`).toBe('timeout')
      expect(result.depth, `extra=${extra}`).toBe(1)
      expect(result.move, `extra=${extra}`).toEqual(reference.move)
      expect(result.score, `extra=${extra}`).toBe(reference.score)
    }
  })

  it('时钟在任何一次读数上过期，交出的都逐项等于「此前最后一层完整搜索」的结果', () => {
    /*
     * 上一条只让时钟在第 2 层**刚开始**时过期（多读 1 / 3 / 10 次）。那时接住它的是 `searchRoot`
     * 循环开头的检查；而过期点落在**最后一个根着法的子树里**时，循环已经没有下一轮了，
     * 只剩循环之后那一道检查——撤掉它，这一层会带着一个半截子树的垃圾分值被当成搜完的
     * （`reason: 'search'`），而上一条照样绿。每 `width` 次超时里就有一次落在这一段。
     *
     * 所以这里把过期点扫一遍：先量出搜完第 1、2、3 层各要读几次时钟，再让时钟在
     * 「第 c 次读数之后」过期，c 取遍第 2 层的全程与第 3 层的收尾段。
     */
    const complete = [1, 2, 3].map((maxDepth) => {
      let reads = 0
      const outcome = searchBoard(MIDGAME, WHITE, { ...options, maxDepth, budgetMs: 1_000_000 }, () => {
        reads++
        return 0
      })
      expect(outcome.reason).toBe('search')
      expect(outcome.depth).toBe(maxDepth)
      return { reads, outcome }
    })
    const [one, two, three] = complete as [(typeof complete)[0], (typeof complete)[0], (typeof complete)[0]]
    expect(one.reads).toBeLessThan(two.reads)
    expect(two.reads).toBeLessThan(three.reads)

    const cutoffs: number[] = []
    for (let c = one.reads; c <= two.reads; c++) cutoffs.push(c)
    for (let c = three.reads - 80; c <= three.reads; c++) cutoffs.push(c)

    let partial = 0
    for (const cutoff of cutoffs) {
      let ticks = 0
      const result = searchBoard(MIDGAME, WHITE, { ...options, maxDepth: 3, budgetMs: 100 }, () => {
        ticks++
        return ticks <= cutoff ? 0 : 1_000_000
      })

      // 第 d 层算搜完，当且仅当它用到的每一次读数都还在预算内。
      const done = [...complete].reverse().find((layer) => layer.reads <= cutoff)!
      const where = `第 ${cutoff} 次读数之后过期`
      expect(result.depth, where).toBe(done.outcome.depth)
      expect(result.move, where).toEqual(done.outcome.move)
      expect(result.score, where).toBe(done.outcome.score)
      expect(result.reason, where).toBe(done === three ? 'search' : 'timeout')
      if (result.reason === 'timeout') partial++
    }

    // 扫到的点里绝大多数都得是「半路过期」，否则上面的断言没有对着要守的那条路径。
    expect(partial).toBeGreaterThan(cutoffs.length - 5)
  })
})

describe('候选预筛开关', () => {
  /*
   * 这是**策略变更**的入口，所以两条契约必须钉住：
   * 关闭时必须与优化前逐位相同（等价测试另有四个固定深度快照兜底），
   * 打开时必须真的少打分，否则它就只是白花了一趟粗筛。
   */
  const MIDGAME = boardFromLines([
    '...............',
    '...............',
    '...............',
    '...............',
    '......WB.......',
    '.....BWB.......',
    '......BW.......',
    '.......B.......',
  ])
  const base = {
    width: 12,
    maxDepth: 3,
    budgetMs: 60_000,
    transposition: true,
    threatPlies: 0,
    threatThrees: false,
    attack: 1,
    defense: 1,
  }
  const clock = (): number => 0

  /** 跑一次并带回计数器，省得每条用例各写一遍 start/try/finally。 */
  function counters(options: typeof base & { prescreen?: { threshold: number; keepFactor: number } }) {
    startAiCounters()
    try {
      searchBoard(MIDGAME, WHITE, options, clock)
      return stopAiCounters()!
    } finally {
      stopAiCounters()
    }
  }

  it('默认关闭（不传 prescreen）时结果不受影响', () => {
    // 关掉预筛这件事本身不改变分数：开关缺省就是原路径
    const result = searchBoard(MIDGAME, WHITE, base, clock)
    expect(result.score).toBeGreaterThan(Number.NEGATIVE_INFINITY)
    expect(result.move).not.toBeNull()
  })

  it('打开后打分的候选数少于关闭时', () => {
    const plain = counters(base)
    const filtered = counters({ ...base, prescreen: { threshold: 1, keepFactor: 2 } })

    expect(filtered.orderCandidates).toBeLessThan(plain.orderCandidates * 0.85)
    // 保留数是**候选总数**，不是调用次数：启用了几十次，总数必然远大于调用次数
    expect(filtered.prescreenKept).toBeGreaterThan(1)
  })

  it('豁免着法（置换表/杀手）不会被保留数截掉', () => {
    /*
     * 规格 §3.2：这两类着法「永不参与预筛」。
     * 直接测函数：keepTarget 压到 0 时，普通候选全被筛掉，豁免着法必须一个不少。
     * 「打极大分再统一 slice」的写法会在这里留下 0 个——反向验证过的。
     */
    const exemptMove = { x: 3, y: 3 }
    const tableMove = { x: 5, y: 5 }
    const ctx = {
      killers: [[exemptMove, null, null]],
    } as unknown as Parameters<typeof prescreenCandidates>[4]
    const candidates = [
      exemptMove,
      tableMove,
      { x: 7, y: 7 },
      { x: 9, y: 9 },
      { x: 11, y: 11 },
    ]

    const kept = prescreenCandidates(MIDGAME, candidates, WHITE, 0, ctx, 0, tableMove)

    expect(kept).toHaveLength(2)
    expect(kept.some((p) => p.x === tableMove.x && p.y === tableMove.y)).toBe(true)
    expect(kept.some((p) => p.x === exemptMove.x && p.y === exemptMove.y)).toBe(true)
  })

  it('候选数不超过阈值时不启用预筛', () => {
    // 阈值高到不可能命中；「保留数」在未启用时必须严格为 0
    expect(counters({ ...base, prescreen: { threshold: 999, keepFactor: 2 } }).prescreenKept).toBe(0)
  })

  it('打开预筛也不会漏掉立即成五', () => {
    // 四连两端都能成五；keepFactor 极小也要能赢
    const mustWin = boardFromLines(['...............', '...............', '...BBBB........'])
    const result = searchBoard(
      mustWin,
      BLACK,
      { ...base, maxDepth: 2, prescreen: { threshold: 1, keepFactor: 0.1 } },
      clock,
    )
    expect(result.move).not.toBeNull()
    expect(isWinningPoint(mustWin, result.move!, BLACK)).toBe(true)
  })
})

describe('searchBoard —— 提示用的候选与紧急度', () => {
  const clock = (): number => 0
  const base = {
    width: 10,
    maxDepth: 2,
    budgetMs: 60_000,
    transposition: true,
    threatPlies: 0,
    threatThrees: false,
    attack: 1,
    defense: 1,
    diagnostics: true,
  }

  const MIDGAME = boardFromLines([
    '...............',
    '...............',
    '...............',
    '...............',
    '......WB.......',
    '.....BWB.......',
    '......BW.......',
    '.......B.......',
  ])

  it('给出候选：第一个是搜索选中的着法，其余按棋型分降序', () => {
    const result = searchBoard(MIDGAME, WHITE, base, clock)

    expect(result.candidates.length).toBeGreaterThan(0)
    expect(result.candidates[0]!.move).toEqual(result.move)
    for (let i = 2; i < result.candidates.length; i++) {
      expect(result.candidates[i - 1]!.score).toBeGreaterThanOrEqual(result.candidates[i]!.score)
    }
  })

  it('可靠度说的是第一个候选：它必须就是搜索给出的着法', () => {
    /*
     * `confidence` 说的是「这次搜索的结论是怎么来的」（AI_ENGINE.md）。
     * 候选曾经完全来自静态棋型排序、与搜索结果无关，界面却在
     * 它们旁边写着搜索结论的可靠度——第一个候选可能根本不是搜索选的那一手。
     * 这里扫一批随机中盘局面，逐个要求第一个候选 = 搜索着法，且候选不重复。
     */
    let state = 12345
    const random = (): number => {
      state = (state * 1103515245 + 12345) % 2147483648
      return state / 2147483648
    }
    let compared = 0

    for (let game = 0; game < 30; game++) {
      const board = createBoard()
      for (let move = 0; move < 12; move++) {
        const x = 4 + Math.floor(random() * 7)
        const y = 4 + Math.floor(random() * 7)
        if (board[idx(x, y)] === 0) board[idx(x, y)] = move % 2 === 0 ? BLACK : WHITE
      }
      const result = searchBoard(board, BLACK, { ...base, threatPlies: 5 }, clock)
      if (result.move === null) continue

      compared += 1
      expect(result.candidates[0]!.move, `第 ${game} 局`).toEqual(result.move)
      const keys = result.candidates.map((c) => idx(c.move.x, c.move.y))
      expect(new Set(keys).size, `第 ${game} 局`).toBe(keys.length)
    }

    expect(compared).toBeGreaterThan(20)
  })

  it('候选最多三个', () => {
    expect(searchBoard(MIDGAME, WHITE, base, clock).candidates.length).toBeLessThanOrEqual(3)
  })

  it('候选全部落在空位上，且带攻防棋型标注', () => {
    const result = searchBoard(MIDGAME, WHITE, base, clock)

    for (const candidate of result.candidates) {
      expect(MIDGAME[candidate.move.y * 15 + candidate.move.x]).toBe(0)
      expect(typeof candidate.attack).toBe('string')
      expect(typeof candidate.defense).toBe('string')
    }
  })

  it('能立刻成五时紧急度为 win', () => {
    const mustWin = boardFromLines(['...............', '...............', '...BBBB........'])

    expect(searchBoard(mustWin, BLACK, base, clock).urgency).toBe('win')
  })

  it('对手下一手能成五时紧急度为 mustBlock', () => {
    const mustBlock = boardFromLines(['...............', '...............', '..BWWWW........'])

    expect(searchBoard(mustBlock, BLACK, base, clock).urgency).toBe('mustBlock')
  })

  it('对手有两个成五点时，堵其中一个顺手做出活四也仍是必防，不标必胜', () => {
    /*
     * 白横向活四（成五点 D12、I12），黑竖向有活三。黑堵 I12（8,3）顺手把竖线接成活四——
     * 「一手做出两个成五点」平时足以证明胜势，但那是在**对手下一手不能成五**的前提下；
     * 这里白走 D12 就成五，黑的活四来不及兑现。提示若据此标成「必胜」就是把输棋说成赢棋。
     */
    const board = boardFromLines([
      '...............',
      '...............',
      '...............',
      '....WWWW.......',
      '........B......',
      '........B......',
      '........B......',
    ])

    const result = searchBoard(board, BLACK, base, clock)

    expect(result.reason).toBe('block')
    expect(result.move).toEqual({ x: 8, y: 3 })
    expect(result.urgency).toBe('mustBlock')
    // 候选只列堵点；另一个堵点 D12 也在，面板据此提示「无法全堵」
    expect(result.candidates.map(({ move }) => move)).toEqual([
      { x: 8, y: 3 },
      { x: 3, y: 3 },
    ])
  })

  it('双方都无立即威胁时紧急度为 normal', () => {
    const quiet = boardFromLines(['...............', '...............', '...............', '...B.W.........', '...............', '...............', '...............', '...............', '...............', '...............', '...............', '...............', '...............', '...............', '...............'])

    expect(searchBoard(quiet, BLACK, base, clock).urgency).toBe('normal')
  })

  it('purpose 为 play 时不付诊断的钱：候选为空、紧急度为 normal', () => {
    const result = ask(MIDGAME, WHITE)

    expect(result.candidates).toEqual([])
    expect(result.urgency).toBe('normal')
  })

  it('purpose 为 hint 时填上候选与紧急度', () => {
    // 用无立即威胁的安静局面，好让紧急度断言不依赖具体棋型的细节。
    const quiet = boardFromLines([
      '...............',
      '...............',
      '...............',
      '...B.W.........',
    ])

    const result = chooseMove({
      requestId: 1,
      gameVersion: 0,
      board: quiet,
      player: BLACK,
      difficulty: 'easy',
      purpose: 'hint',
    })

    expect(result.candidates.length).toBeGreaterThan(0)
    expect(result.urgency).toBe('normal')
  })

  it('H8 是唯一防点时不再把走了就输的两个活四补进推荐', () => {
    // C8 D8 D5 E8 E5 F8 F5 G8；C5、G5 虽能做活四，却都挡不住白 H8。
    const board = boardFromLines(['', '', '', '', '', '', '', '..BWWWW........', '', '', '...BBB.........'])
    const result = ask(board, BLACK, 'medium', { purpose: 'hint' })
    expect(result.urgency).toBe('mustBlock')
    expect(result.candidates.map((candidate) => candidate.move)).toEqual([{ x: 7, y: 7 }])
  })

  it('对手有两个成五点时只标堵点，不塞第三个无关点', () => {
    const result = searchBoard(boardFromLines(['....WWWW.......']), BLACK, base, clock)
    expect(result.candidates).toHaveLength(2)
    expect(result.candidates.every((c) => c.defense === 'five')).toBe(true)
  })

  it.each(['......WWW......', 'W....W.......W.'])('算杀已证胜，不能再写危险或无紧急威胁（白 %s）', (white) => {
    const board = boardFromLines(['', '', '', '', '', '', '', '......BBB......', '', '', white])
    const result = searchBoard(board, BLACK, { ...base, threatPlies: 5 }, clock)
    expect(result.reason).toBe('win')
    expect(result.candidates[0]?.attack).toBe('openFour')
    expect(result.urgency).toBe('win')
    expect(result.candidates.every((c) => c.attack === 'openFour')).toBe(true)
    expect(searchBoard(board, BLACK, { ...base, threatPlies: 5, diagnostics: false }, clock).urgency).toBe('normal')
  })

  it('双方同时能成五时只推荐己方能直接结束棋局的点', () => {
    const board = boardFromLines(['...WWWW........', '', '', '...BBBB........'])
    const result = searchBoard(board, BLACK, base, clock)
    expect(result.urgency).toBe('win')
    expect(result.candidates).toHaveLength(2)
    expect(result.candidates.every((c) => c.attack === 'five')).toBe(true)
  })

  it('必防时头号候选就是那个堵点', () => {
    // 候选只按**静态棋型**排序，不走搜索结果。这条用例守的就是这个排序够不够用：
    // 白棋四连时，堵点对白方来说是成五点，防守分吃满，必须排第一。
    const mustBlock = boardFromLines(['...............', '...............', '..BWWWW........'])

    const result = searchBoard(mustBlock, BLACK, base, clock)

    expect(result.urgency).toBe('mustBlock')
    expect(result.candidates[0]!.move).toEqual({ x: 7, y: 2 })
    expect(result.candidates[0]!.defense).toBe('five')
  })

  it('能立即取胜时头号候选就是制胜点', () => {
    const mustWin = boardFromLines(['...............', '...............', '...BBBB........'])

    const result = searchBoard(mustWin, BLACK, base, clock)

    expect(result.urgency).toBe('win')
    expect([{ x: 2, y: 2 }, { x: 7, y: 2 }]).toContainEqual(result.candidates[0]!.move)
    expect(result.candidates[0]!.attack).toBe('five')
  })

  it('对手有多个成五点时候选覆盖其中不止一个', () => {
    // 五个白子里有两个成五点（两端），只给一个的话玩家会以为只有一条路。
    const twoWays = boardFromLines(['...............', '...............', '..WWWWW........'])

    const result = searchBoard(twoWays, BLACK, base, clock)
    const moves = result.candidates.map((candidate) => `${candidate.move.x},${candidate.move.y}`)

    expect(result.urgency).toBe('mustBlock')
    expect(moves).toContain('1,2')
    expect(moves).toContain('7,2')
  })

  it('接近满盘时候选数量随空位减少，且不崩', () => {
    const almostFull = nearlyFullBoard()

    const result = searchBoard(almostFull, WHITE, base, clock)

    // 先钉住这个局面真的进了搜索。之前用的「相邻行黑白交替」填充里，主对角线
    // 全是一色、黑棋早已连成十四子，引擎走的是必防捷径——那条用例在捷径下
    // 同样通过，等于什么都没测。
    expect(result.reason).toBe('search')

    expect(result.candidates.length).toBeLessThanOrEqual(3)
    for (const candidate of result.candidates) {
      expect(almostFull[candidate.move.y * 15 + candidate.move.x]).toBe(0)
    }
  })
})

describe('searchBoard —— 贪心兜底按难度权重取舍', () => {
  // 预算为 0 且时钟不动，迭代加深一层都搜不完，着法必然来自贪心兜底。
  const clock = (): number => 0
  const base = {
    width: 10,
    maxDepth: 4,
    budgetMs: 0,
    transposition: false,
    threatPlies: 0,
    threatThrees: false,
    attack: 1,
    defense: 1,
  }

  // 黑棋一条活二（第 3 行），白棋一条活三（第 10 行），两组着法互不重叠。
  const ATTACK_POINTS = [{ x: 2, y: 3 }, { x: 5, y: 3 }]
  const DEFENSE_POINTS = [{ x: 4, y: 10 }, { x: 8, y: 10 }]
  const SPLIT = boardFromLines([
    '...............',
    '...............',
    '...............',
    '...BB..........',
    '...............',
    '...............',
    '...............',
    '...............',
    '...............',
    '...............',
    '.....WWW.......',
  ])

  it('进攻权重高时去扩自己的活二', () => {
    const result = searchBoard(SPLIT, BLACK, { ...base, attack: 1, defense: 0 }, clock)

    expect(ATTACK_POINTS).toContainEqual(result.move)
  })

  it('防守权重高时去堵白棋的活三', () => {
    const result = searchBoard(SPLIT, BLACK, { ...base, attack: 0, defense: 1 }, clock)

    expect(DEFENSE_POINTS).toContainEqual(result.move)
  })

  it('两档权重真的不同，而不是都走同一手', () => {
    // 上一版把权重写死成 easy（1 / 1），于是 beginner 的 defense = 0.6 成了死配置。
    // 这条钉住「权重确实传进来了」：两个极端必须给出不同的着法。
    const attacking = searchBoard(SPLIT, BLACK, { ...base, attack: 1, defense: 0 }, clock)
    const defending = searchBoard(SPLIT, BLACK, { ...base, attack: 0, defense: 1 }, clock)

    expect(attacking.move).not.toEqual(defending.move)
  })
})

describe('chooseMove —— 难度差异', () => {
  it('入门与初级都能应对对手的活三', () => {
    const board = boardFromLines([
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '.....WWW.......',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      'B..............',
    ])

    for (const difficulty of ['beginner', 'easy'] as const) {
      const result = ask(board, BLACK, difficulty)
      expect([{ x: 4, y: 7 }, { x: 8, y: 7 }]).toContainEqual(result.move)
    }
  })

  it('请求原样带回 requestId 与 gameVersion，供主线程作废过期结果', () => {
    const board = boardFromLines(['...............', '...............', '...............', '...............', '...............', '...............', '...............', '.....BWB.......'])

    const result = ask(board, WHITE, 'easy', { requestId: 42, gameVersion: 7 })

    expect(result.requestId).toBe(42)
    expect(result.gameVersion).toBe(7)
  })
})

describe('analyze 用途', () => {
  it("purpose: 'analyze' 的请求走完整搜索并原样回传 moveIndex", () => {
    const board = boardFromLines([
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '.....BWB.......',
    ])

    /*
      **`budgetMs` 必须显式放宽。** `easy` 档自带 **500 ms** 预算
      （`difficulty.ts` 的档位表；250 ms 是**入门**档，别看串了），
      而这条断言要的是「走的是真分析、搜满了档位深度」——机器一忙（比如并行跑着探针），
      500 ms 用完就翻成 `'partial'` 甚至 `'fallback'`，**断言的结果取决于机器负载** ✗。
      `budgetMs` 本来就是可覆盖的参数（见 `AGENTS.md` 的时钟约定），给它 5 秒，
      这一条就与负载无关了，而它验的东西一个字没少。

      **这条改动是推断，不是实跑红的**：它没有一次变红的记录
      （`e2e/tablet.spec.ts` 那条同类是实跑红过的，见 `PHASE_04.md` §19.4）。
      判据是配置上的——预算 500 ms、断言等的是 `confidence === 'complete'`，
      两者相遇在负载下就会翻。这里说清楚，免得后来人以为它有复现记录。
    */
    const result = ask(board, BLACK, 'easy', {
      purpose: 'analyze',
      moveIndex: 5,
      budgetMs: 5_000,
    })

    expect(result.moveIndex).toBe(5)
    expect(result.move).not.toBeNull()
    expect(result.confidence).toBe('complete')
  })
})

/**
 * `score` 的**视角**。
 *
 * 这条不变量此前没有任何地方写着：`AiInfo.score` 是 negamax 根节点的返回值，
 * 而 `src/ai/types.ts` 与 `docs/AI_ENGINE.md` 都没说它站在哪一方。
 * 界面要拿它说话（「占优 / 落后」）就必须先把这件事钉死——
 * 钉不死就不许说，猜错了会在界面上给出一个**错的**结论。
 *
 * 判据：同一个局面分别以黑、白去搜，符号必须相反。
 */
describe('局面评分的视角', () => {
  /**
   * 走真搜索的那几条路径（`win` / `search`），评分站在**搜索方自己**这一边。
   *
   * 实测（黑双活三这个局面）：黑搜 → `win` `+1000000`；白搜 → `search` `-999997`。
   * 换个颜色也一样。这条约定此前**没有任何地方写着**——
   * `src/ai/types.ts` 与 `docs/AI_ENGINE.md` 都没说 `score` 站在哪一方。
   *
   * 顺带说明 `win` 的判据比字面宽：黑只有**活三**，引擎也给 `win`——
   * 那是「活三 → 活四 → 成五」的必胜判断，不是「已有四」。
   */
  it('同一局面黑白分别搜，分数的符号相反', () => {
    const board = boardFromLines([
      '...............',
      '...BBB.........',
      '...............',
      '.....BBB.......',
    ])

    const asBlack = ask(board, BLACK, 'medium')
    const asWhite = ask(board, WHITE, 'medium')

    expect(asBlack.score).toBeGreaterThan(0)
    expect(asWhite.score).toBeLessThan(0)
  })

  /**
   * **`reason: 'win'` 不等于「棋盘上出现了五连」。**
   *
   * 它有两个来源（`search.ts` 的 `runSearch`）：候选里这一步直接成五；`findForcedWin`
   * （算杀）返回的**取胜链首手**——首手不必成五。
   *
   * 这条断言是给界面看的：对战页的 AI 面板把 `win` 写成一句人话，
   * 初稿写的是「AI 补成了五子，直接取胜」——对下面这个局面（黑活三、全场没有四）
   * 是**假话**。界面改文案前先看这里。
   *
   * 走的是哪条算杀路径、代价如何，权威表述在 `docs/AI_ENGINE.md` 的
   * 「算杀（VCF / VCT）」一节，这里不复述——本阶段初稿正是在五处复述它、
   * 五处一起写错，指向比复述便宜。
   */
  it('活三也返回 win——那时棋盘上一颗五连都没有', () => {
    const board = boardFromLines(['...............', '...............', '...BBB.........'])

    const result = ask(board, BLACK, 'medium')

    expect(result.reason).toBe('win')
    expect(result.move).not.toBeNull()

    /*
     * 界面文案依赖的事实：**成五点出现在落子之后，不在这一手上**。
     *
     * 所以量的是「0 → >0」这个增量：落子前一个成五点都没有，落子后有了——
     * 那就意味着这一手本身没成五，五连在下一手。
     *
     * 不能写成 `expect(isWinningPoint(board, result.move, BLACK)).toBe(false)`：
     * 这个盘面上黑棋本来就没有四，**任何**落点都不是成五点，那条断言恒真、
     * 一个 bug 也测不出来（它上一版正是这个写法）。两侧都断言，才是在测增量。
     */
    const winPoints = (candidate: Board) =>
      candidate.filter((cell, i) => cell === 0 && isWinningPoint(candidate, pointFromIdx(i), BLACK))

    // `board` 是 `Uint8Array`：`[...board]` 会摊成 `number[]`，得用 `slice()`
    const after = board.slice()
    after[idx(result.move!.x, result.move!.y)] = BLACK

    expect(winPoints(board)).toHaveLength(0)
    expect(winPoints(after).length).toBeGreaterThan(0)

    // 盘面上黑子最多连了 3 颗，一个五连都没有
    expect(board.filter((cell) => cell === BLACK)).toHaveLength(3)
  })

  /**
   * **但 `block` 那一档不是同一把尺子。**
   *
   * 它走捷径，`score` 来自 `bestGreedy` 的启发式量级——正负号表达的是
   * 「这个堵点多要紧」，**不是**「局面谁占优」。实测：黑四连、白去堵，
   * 白明明处于必败局面，拿到的却是 `+1000000`。
   *
   * 所以界面**不许**拿 `score` 说「AI 觉得自己占优 / 落后」：
   * 同一把尺子在六种 `reason` 上量的不是同一个东西。
   * 这正是玩家视图只用 `reason` + `confidence`、把 `score` 留在技术详情的原因
   * （见 `PHASE_03.md` §3.5.3）。
   */
  it('block 捷径给的是启发式量级，不是「谁占优」——所以它不能拿去说局面', () => {
    const board = boardFromLines(['...............', '...............', '...BBBB........'])

    const blocking = ask(board, WHITE, 'medium')

    expect(blocking.reason).toBe('block')
    expect(blocking.score).toBeGreaterThan(0)
  })
})

/*
 * 2026-12-08 第八次全量审查：叶子直接返回静态分，轮走方手里有冲四（下一手就成五）时照样可能
 * 被评成负分，搜索于是以为对方可以不理这个冲四、抢做自己的活四 / 活三。
 */
describe('searchBoard —— 叶子上轮走方能立刻成五', () => {
  const clock = (): number => 0
  const easy = searchOptionsFor(DIFFICULTY_PARAMS.easy)

  it('分值口径与内部节点一致：WIN_SCORE - ply', () => {
    // 黑做活四（ply 0）→ 白只堵得住一头（ply 1）→ ply 2 是叶子、轮到黑、黑能成五
    const board = boardFromLines(['...............', '...............', '....BBB........'])

    const result = searchBoard(board, BLACK, easy, clock)

    expect(result.reason).toBe('search')
    expect(result.score).toBe(WIN_SCORE - 2)
  })

  // 黑走 (7,3) 是四三（VCF 5 手必胜）；改前的初级走去堵白的三
  const FOUR_THREE = boardFromLines([
    '...............',
    '...............',
    '...............',
    '...WBBB........',
    '.......B.......',
    '.......B.......',
    '...............',
    '...............',
    '...............',
    '...............',
    '...............',
    '....WWW........',
    '...............',
    '...............',
    '..............W',
  ])

  const LAST = 14
  const TRANSFORMS: readonly (readonly [string, (x: number, y: number) => { x: number; y: number }])[] = [
    ['原样', (x, y) => ({ x, y })],
    ['左右镜像', (x, y) => ({ x: LAST - x, y })],
    ['上下镜像', (x, y) => ({ x, y: LAST - y })],
    ['沿主对角线翻转', (x, y) => ({ x: y, y: x })],
  ]

  it.each(
    TRANSFORMS.flatMap(([name, map]) => [
      [name, '黑', map, BLACK] as const,
      [name, '白', map, WHITE] as const,
    ]),
  )('出厂初级走出四三（%s，%s方走）', (_name, _side, map, player) => {
    const board = createBoard()
    FOUR_THREE.forEach((cell, index) => {
      if (cell === 0) return
      const { x, y } = pointFromIdx(index)
      const to = map(x, y)
      // 白方走时黑白互换：FOUR_THREE 里的黑子永远是轮走方
      board[idx(to.x, to.y)] = player === BLACK ? cell : 3 - cell
    })

    const result = searchBoard(board, player, easy, clock)

    expect(result.reason).toBe('search')
    expect(result.move).toEqual(map(7, 3))
  })
})

/*
 * 2026-12-08：只替轮走方算清四（有成五点 = 赢）会偏——根方自己在视界上做的四被算清，
 * 对手最后一手做的四却还按「没人管的冲四」计分。固定深度对弈实测，那样的版本在中级、高级
 * 对 `search-1` 只有 39% 的得分率；两边一样算之后是 59% / 57%（各 88 局）。
 */
describe('settleLeaf —— 叶子上两边的四一样算清', () => {
  const ctxOf = (board: Board) => ({ evaluator: createIncrementalEvaluator(board) })

  it('轮走方有成五点：下一手就赢', () => {
    const board = boardFromLines(['.BBBB.W........'])

    expect(settleLeaf(board, BLACK, 3, ctxOf(board))).toBe(WIN_SCORE - 3)
  })

  it('对方有两个成五点（活四）：堵不过来，判负', () => {
    const board = boardFromLines(['...............', '..WWWW.........'])

    // 轮走方在 ply 3 落子，对方在 ply 4 成五
    expect(settleLeaf(board, BLACK, 3, ctxOf(board))).toBe(-(WIN_SCORE - 4))
  })

  it('对方只有一个成五点（冲四）：堵上再取分，棋盘与评估器原样还回', () => {
    const board = boardFromLines(['...............', 'BWWWW..........', '...............', '....BB.........'])
    const ctx = ctxOf(board)
    const before = board.slice()
    const staticBefore = ctx.evaluator.score(BLACK)

    const blocked = board.slice()
    blocked[idx(5, 1)] = BLACK
    const expected = createIncrementalEvaluator(blocked).score(BLACK)

    // `+ 0`：取负得到的 -0 与 0 是同一个分
    expect(settleLeaf(board, BLACK, 2, ctx) + 0).toBe(expected + 0)
    // 冲四被堵掉之后不再值一个冲四的分——比不堵就取静态分要好
    expect(expected).toBeGreaterThan(staticBefore)
    expect(board).toEqual(before)
    expect(ctx.evaluator.score(BLACK)).toBe(staticBefore)
    expect(ctx.evaluator.depth).toBe(0)
  })

  it('堵的那一手自己成了冲四：对方接着必堵，顺着强制应手走下去', () => {
    // 白冲四的成五点 (5,1) 正好接上黑的 (5,2)(5,3)(5,4)：黑堵上即成冲四（另一头 (5,5) 是白子），白只能堵 (5,0)
    const board = boardFromLines([
      '...............',
      'BWWWW..........',
      '.....B.........',
      '.....B.........',
      '.....B.........',
      '.....W.........',
    ])
    const ctx = ctxOf(board)

    const settled = board.slice()
    settled[idx(5, 1)] = BLACK
    settled[idx(5, 0)] = WHITE
    const expected = createIncrementalEvaluator(settled).score(BLACK)

    expect(settleLeaf(board, BLACK, 2, ctx)).toBe(expected)
    expect(ctx.evaluator.depth).toBe(0)
  })

  it('强制应手的步数用完就取静态分', () => {
    const board = boardFromLines(['...............', 'BWWWW..........'])
    const ctx = ctxOf(board)

    expect(settleLeaf(board, BLACK, 2, ctx, 0)).toBe(ctx.evaluator.score(BLACK))
  })
})
