import { describe, expect, it } from 'vitest'
import { BLACK, WHITE, type Point } from '../../core/types'
import type { GameRecordInput } from '../gameRecords'
import { recordContentKey } from '../recordIdentity'
import { toGameFile, toBackupFile } from './format'
import { jsonDepth, MAX_IMPORT_BYTES, MAX_JSON_DEPTH, MAX_WARNINGS, parseImportText } from './validate'

const NINE_MOVES: readonly Point[] = [
  { x: 3, y: 7 }, { x: 3, y: 9 },
  { x: 4, y: 7 }, { x: 4, y: 9 },
  { x: 5, y: 7 }, { x: 5, y: 9 },
  { x: 6, y: 7 }, { x: 6, y: 9 },
  { x: 7, y: 7 },
]

function fullDrawMoves(): Point[] {
  const blacks: Point[] = []
  const whites: Point[] = []
  for (let y = 0; y < 15; y++) {
    for (let x = 0; x < 15; x++) {
      // 周期染色：四个方向的最大同色连续段都 <= 2，满盘无五连。
      if ((x + 2 * y) % 4 < 2) blacks.push({ x, y })
      else whites.push({ x, y })
    }
  }
  const moves: Point[] = []
  for (let i = 0; i < blacks.length; i++) {
    moves.push(blacks[i]!)
    if (i < whites.length) moves.push(whites[i]!)
  }
  return moves
}

function winRecord(): GameRecordInput {
  return {
    moves: [...NINE_MOVES],
    firstPlayer: BLACK,
    mode: 'pvp',
    humanColor: BLACK,
    difficulty: 'easy',
    resignedBy: null,
  }
}

/** 一段合法的会话（九手、黑方已五连）。 */
function sessionOf(): Record<string, unknown> {
  return {
    moves: NINE_MOVES.map((point) => ({ x: point.x, y: point.y })),
    firstPlayer: BLACK,
    mode: 'pve',
    humanColor: BLACK,
    difficulty: 'easy',
    resignedBy: null,
  }
}

function validGame(): Record<string, unknown> {
  return JSON.parse(JSON.stringify(toGameFile(winRecord()))) as Record<string, unknown>
}

function parse(value: unknown) {
  return parseImportText(JSON.stringify(value))
}

describe('严格导入 · 文件级', () => {
  it('坏 JSON 被拒绝', () => {
    const result = parseImportText('{ not json')
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.errors[0]!.code).toBe('invalid_json')
  })

  it('嵌套过深在 JSON.parse 之前被拒绝', () => {
    let nested: unknown = 1
    for (let i = 0; i < MAX_JSON_DEPTH + 2; i++) nested = { nested }
    const text = JSON.stringify(nested)
    expect(jsonDepth(text)).toBeGreaterThan(MAX_JSON_DEPTH)

    const result = parseImportText(text)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.errors[0]!.code).toBe('too_deep')
  })

  it('未来格式版本被明确拒绝，不猜字段', () => {
    const result = parse({ ...validGame(), formatVersion: 2 })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.errors[0]!.code).toBe('unsupported_version')
  })

  it('未知格式被拒绝', () => {
    const result = parse({ format: 'something-else', formatVersion: 1 })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.errors[0]!.code).toBe('wrong_format')
  })

  it('合法单盘不会把 format/board/rules 误报成未知字段', () => {
    const result = parse(validGame())
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const paths = result.warnings.map((warning) => warning.path)
    expect(paths.some((path) => /\.(format|formatVersion|board|rules)$/.test(path))).toBe(false)
  })

  it('未知字段只警告，不参与解释', () => {
    const result = parse({ ...validGame(), futureField: 'ignored' })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(
      result.warnings.filter((warning) => warning.path.endsWith('futureField')),
    ).toHaveLength(1)
  })
})

describe('严格导入 · 棋谱内容', () => {
  it('合法棋谱通过', () => {
    const result = parse(validGame())
    expect(result.ok && result.kind).toBe('game')
    // 提前 return 会把后面的断言整段跳过：类型不符时用例照样绿。先断言 kind、再抛错做类型收窄。
    if (!result.ok || result.kind !== 'game') throw new Error('unreachable')
    expect(result.game.moves).toHaveLength(9)
  })

  it('非整数坐标被拒绝', () => {
    const game = validGame()
    game.moves = [{ x: 1.5, y: 2 }]
    const result = parse(game)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.errors[0]!.code).toBe('bad_coordinate')
  })

  it('越界坐标被拒绝', () => {
    const game = validGame()
    game.moves = [{ x: 15, y: 0 }]
    const result = parse(game)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.errors[0]!.code).toBe('bad_coordinate')
  })

  it('重复落子被拒绝——不是悄悄截断', () => {
    const game = validGame()
    // 前 3 手还没结束，第 4 手重复第 1 手；这样才会命中「重复」而不是「终局后落子」。
    game.moves = [NINE_MOVES[0]!, NINE_MOVES[1]!, NINE_MOVES[2]!, NINE_MOVES[0]!]
    const result = parse(game)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.errors[0]!.code).toBe('duplicate_move')
  })

  it('终局后继续落子被拒绝', () => {
    const game = validGame()
    game.moves = [...NINE_MOVES, { x: 0, y: 0 }]
    const result = parse(game)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.errors[0]!.code).toBe('move_after_end')
  })

  it('胜负声明与手顺不一致被拒绝', () => {
    const game = validGame()
    game.ending = { type: 'five', winner: WHITE }
    const result = parse(game)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.errors[0]!.code).toBe('ending_conflict')
  })

  it('和棋声明没有下满棋盘时被拒绝', () => {
    const game = validGame()
    game.ending = { type: 'draw', winner: null }
    const result = parse(game)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.errors[0]!.code).toBe('ending_conflict')
  })

  it('认输：赢家必须是认输方的对手', () => {
    const game = validGame()
    game.moves = [{ x: 7, y: 7 }]
    game.ending = { type: 'resign', winner: WHITE, resignedBy: WHITE }
    const result = parse(game)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.errors[0]!.code).toBe('ending_conflict')
  })

  it('零手认输是合法的', () => {
    const game = validGame()
    game.moves = []
    game.ending = { type: 'resign', winner: BLACK, resignedBy: WHITE }
    const result = parse(game)
    expect(result.ok && result.kind).toBe('game')
    if (!result.ok || result.kind !== 'game') throw new Error('unreachable')
    expect(result.game.ending).toEqual({ type: 'resign', winner: BLACK, resignedBy: WHITE })
  })

  it('手顺已经成五时不能再声明认输', () => {
    const game = validGame()
    game.ending = { type: 'resign', winner: WHITE, resignedBy: BLACK }
    const result = parse(game)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.errors[0]!.code).toBe('ending_conflict')
  })

  it('满盘 225 手的合法和棋可以通过（最大合法棋谱）', () => {
    const moves = fullDrawMoves()
    expect(moves).toHaveLength(225)

    const game = validGame()
    game.moves = moves
    game.ending = { type: 'draw', winner: null }
    const result = parse(game)
    expect(result.ok && result.kind).toBe('game')
    if (!result.ok || result.kind !== 'game') throw new Error('unreachable')
    expect(result.game.moves).toHaveLength(225)
    expect(result.game.ending).toEqual({ type: 'draw', winner: null })
  })

  it('超过 225 手被拒绝', () => {
    const game = validGame()
    game.moves = Array.from({ length: 226 }, (_, i) => ({ x: i % 15, y: Math.floor(i / 15) }))
    const result = parse(game)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.errors[0]!.code).toBe('too_many_moves')
  })
})

describe('严格导入 · 备份', () => {
  it('部分棋谱无效时保留有效棋谱并点名索引', () => {
    const good = JSON.parse(JSON.stringify(toGameFile(winRecord())))
    const bad = { ...good, moves: [...good.moves, good.moves[0]] }
    const backup = {
      ...JSON.parse(JSON.stringify(toBackupFile({ games: [] }))),
      games: [good, bad],
    }
    const result = parse(backup)
    expect(result.ok && result.kind).toBe('backup')
    if (!result.ok || result.kind !== 'backup') throw new Error('unreachable')
    expect(result.games).toHaveLength(1)
    expect(result.gameErrors).toEqual([{ index: 1, errors: expect.any(Array) }])
  })

  it('进度段损坏时只跳过该段，不影响棋谱', () => {
    const backup = JSON.parse(JSON.stringify(toBackupFile({ games: [winRecord()] })))
    backup.progress = { completedLessons: ['rules', 7], solvedPuzzles: [], lastView: 'learn' }
    const result = parse(backup)
    expect(result.ok && result.kind).toBe('backup')
    if (!result.ok || result.kind !== 'backup') throw new Error('unreachable')
    expect(result.games).toHaveLength(1)
    expect(result.progress).toBeNull()
    expect(result.warnings.some((warning) => warning.path.includes('progress'))).toBe(true)
  })

  it('会话段损坏时只跳过该段', () => {
    const backup = JSON.parse(JSON.stringify(toBackupFile({ games: [winRecord()] })))
    backup.session = { moves: [{ x: 99, y: 0 }], firstPlayer: 1, mode: 'pve', humanColor: 1, difficulty: 'easy', resignedBy: null }
    const result = parse(backup)
    expect(result.ok && result.kind).toBe('backup')
    if (!result.ok || result.kind !== 'backup') throw new Error('unreachable')
    expect(result.session).toBeNull()
    expect(result.warnings.some((warning) => warning.path.includes('session'))).toBe(true)
  })

  it('2000 局备份仍可解析，且 JSON 不超过导入上限', () => {
    const backup = toBackupFile({
      games: Array.from({ length: 2_000 }, () => winRecord()),
    })
    const text = JSON.stringify(backup)
    expect(new TextEncoder().encode(text).length).toBeLessThan(MAX_IMPORT_BYTES)

    const result = parseImportText(text)
    expect(result.ok && result.kind).toBe('backup')
    if (!result.ok || result.kind !== 'backup') throw new Error('unreachable')
    expect(result.games).toHaveLength(2_000)
  })

  it('接近 10 MiB 的备份按总手数上限拒绝，且不在校验阶段卡死', () => {
    const game = {
      firstPlayer: BLACK,
      moves: fullDrawMoves(),
      mode: 'pvp',
      humanColor: BLACK,
      difficulty: 'easy',
      ending: { type: 'draw', winner: null },
    }
    const backup = {
      ...JSON.parse(JSON.stringify(toBackupFile({ games: [] }))),
      games: Array.from({ length: 2_000 }, () => game),
    }
    const text = JSON.stringify(backup)
    expect(new TextEncoder().encode(text).length).toBeLessThan(MAX_IMPORT_BYTES)

    const result = parseImportText(text)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.errors[0]!.code).toBe('too_many_moves')
  })

  it('超过 2000 局被拒绝', () => {
    const good = JSON.parse(JSON.stringify(toGameFile(winRecord())))
    const backup = {
      ...JSON.parse(JSON.stringify(toBackupFile({ games: [] }))),
      games: Array.from({ length: 2_001 }, () => good),
    }
    const result = parse(backup)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.errors[0]!.code).toBe('too_many_games')
  })

  it('未来备份版本被拒绝', () => {
    const backup = { ...JSON.parse(JSON.stringify(toBackupFile({ games: [] }))), formatVersion: 9 }
    const result = parse(backup)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.errors[0]!.code).toBe('unsupported_version')
  })
})

describe('严格导入 · 告警规模', () => {
  it('未知字段再多也只产生上限条告警，并留下一条省略说明', () => {
    const game = JSON.parse(JSON.stringify(toGameFile(winRecord()))) as Record<string, unknown>
    for (let i = 0; i < 500; i++) game[`junk${i}`] = i

    const result = parse(game)
    expect(result.ok).toBe(true)
    expect(result.warnings).toHaveLength(MAX_WARNINGS + 1)
    expect(result.warnings[MAX_WARNINGS]!.message).toContain('其余已省略')
  })

  it('单局十万级未知键不会展开传参崩掉', () => {
    // `warnings.push(...arr)` 在 V8 上约 12.5 万元素即 RangeError。
    // 造 20 万个未知键，走的是「单局告警合并进总数组」那条路径。
    const game = JSON.parse(JSON.stringify(toGameFile(winRecord()))) as Record<string, unknown>
    for (let i = 0; i < 200_000; i++) game[`junk${i}`] = i
    const backup = {
      ...JSON.parse(JSON.stringify(toBackupFile({ games: [] }))),
      games: [game],
    }

    const result = parse(backup)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.warnings).toHaveLength(MAX_WARNINGS + 1)
  })

  it('分支来源游标越界时整段会话被拒绝', () => {
    const cases = [
      { sourceSeq: 1, cursor: -1, sourceMoves: 9 },
      { sourceSeq: 1, cursor: 10, sourceMoves: 9 },
      { sourceSeq: 0, cursor: 0, sourceMoves: 9 },
      { sourceSeq: 1, cursor: 0, sourceMoves: -1 },
      { sourceSeq: 1, cursor: 1, sourceMoves: 0 },
      { sourceSeq: 1, cursor: 0, sourceMoves: 226 },
    ]
    for (const branch of cases) {
      const backup = JSON.parse(JSON.stringify(toBackupFile({ games: [winRecord()] }))) as {
        session?: unknown
      }
      backup.session = {
        moves: NINE_MOVES.map((point) => ({ x: point.x, y: point.y })),
        firstPlayer: BLACK,
        mode: 'pve',
        humanColor: BLACK,
        difficulty: 'easy',
        resignedBy: null,
        branch: { ...branch, sourceContentKey: 'k' },
      }
      const result = parse(backup)
      expect(result.ok).toBe(true)
      if (!result.ok || result.kind !== 'backup') continue
      expect(result.session).toBeNull()
      expect(result.warnings.some((warning) => warning.path.includes('session'))).toBe(true)
    }
  })

  it('单个局面的未知键同样受告警上限约束（十万级也不放大）', () => {
    const position: Record<string, unknown> = {
      title: '带垃圾键的局面',
      cells: Array(225).fill(0),
      nextPlayer: BLACK,
      provenance: null,
    }
    for (let i = 0; i < 200_000; i++) position[`junk${i}`] = i
    const backup = {
      ...JSON.parse(JSON.stringify(toBackupFile({ games: [] }))),
      positions: [position],
    }

    const result = parse(backup)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    // 上限由 `warnUnknownFields` 统一执行；这里钉住它同样覆盖局面段。
    expect(result.warnings).toHaveLength(MAX_WARNINGS + 1)
  })

  it('局面来源的手顺含非法落子：这个局面被拒绝并点名，不按截断的手顺接受', () => {
    // 第 3 手落回 (7,7)：宽松重放会停在 2 手，盘面恰好也与 cells 一致——必须靠严格重放拒绝
    const cells = Array(225).fill(0)
    cells[7 * 15 + 7] = BLACK
    cells[8 * 15 + 8] = 2
    const position = {
      title: '来源手顺坏了的局面',
      cells,
      nextPlayer: BLACK,
      provenance: {
        kind: 'replay',
        firstPlayer: BLACK,
        ply: 3,
        moves: [
          { x: 7, y: 7 },
          { x: 8, y: 8 },
          { x: 7, y: 7 },
        ],
      },
    }
    const backup = {
      ...JSON.parse(JSON.stringify(toBackupFile({ games: [] }))),
      positions: [position],
    }

    const result = parse(backup)
    expect(result.ok && result.kind).toBe('backup')
    if (!result.ok || result.kind !== 'backup') throw new Error('unreachable')
    expect(result.positions).toHaveLength(0)
    expect(result.positionErrors).toHaveLength(1)
    expect(result.positionErrors[0]!.errors.map((error) => error.message)).toContain('手顺包含非法落子')
  })

  it('导入时认不出的 lastView 回落到对战页，不整段丢弃进度', () => {
    const backup = JSON.parse(JSON.stringify(toBackupFile({ games: [winRecord()] }))) as {
      progress?: Record<string, unknown>
    }
    backup.progress = {
      completedLessons: ['rules'],
      solvedPuzzles: ['win-h'],
      lastVisited: null,
      lastView: 'settings-not-yet-existing',
    }
    const result = parse(backup)
    expect(result.ok && result.kind).toBe('backup')
    if (!result.ok || result.kind !== 'backup') throw new Error('unreachable')
    expect(result.progress?.completedLessons).toEqual(['rules'])
    expect(result.progress?.lastView).toBe('battle')
    expect(result.warnings.some((warning) => warning.path.endsWith('.lastView'))).toBe(true)
  })

  it('分支来源在范围内时保留', () => {
    const backup = JSON.parse(JSON.stringify(toBackupFile({ games: [] }))) as { session?: unknown }
    backup.session = {
      moves: NINE_MOVES.map((point) => ({ x: point.x, y: point.y })),
      firstPlayer: BLACK,
      mode: 'pve',
      humanColor: BLACK,
      difficulty: 'easy',
      resignedBy: null,
      branch: { sourceSeq: 1, sourceContentKey: 'k', cursor: 4, sourceMoves: 9 },
    }
    const result = parse(backup)
    expect(result.ok && result.kind).toBe('backup')
    if (!result.ok || result.kind !== 'backup') throw new Error('unreachable')
    expect(result.session?.branch).toMatchObject({ cursor: 4, sourceMoves: 9 })
  })

  it('0 手棋谱开出的分支保留（空盘认输的棋谱合法且会入库）', () => {
    const backup = JSON.parse(JSON.stringify(toBackupFile({ games: [] }))) as { session?: unknown }
    const branch = { sourceSeq: 1, sourceContentKey: 'k', cursor: 0, sourceMoves: 0 }
    backup.session = { ...sessionOf(), branch }
    const result = parse(backup)
    expect(result.ok && result.kind).toBe('backup')
    if (!result.ok || result.kind !== 'backup') throw new Error('unreachable')
    expect(result.session?.branch).toEqual(branch)
  })

  it('分支来源内容键超过 2048 字符时整段会话被拒绝', () => {
    const sessionWithKey = (length: number) => {
      const backup = JSON.parse(JSON.stringify(toBackupFile({ games: [] }))) as { session?: unknown }
      backup.session = {
        ...sessionOf(),
        branch: { sourceSeq: 1, sourceContentKey: 'k'.repeat(length), cursor: 0, sourceMoves: 9 },
      }
      const result = parse(backup)
      if (!result.ok || result.kind !== 'backup') throw new Error('应解析为备份')
      return result.session
    }
    expect(sessionWithKey(2_048)).not.toBeNull()
    expect(sessionWithKey(2_049)).toBeNull()
  })

  it('手顺已经分出胜负、却还带认输方的会话被拒绝', () => {
    const backup = JSON.parse(JSON.stringify(toBackupFile({ games: [] }))) as { session?: unknown }
    backup.session = { ...sessionOf(), resignedBy: WHITE }
    const result = parse(backup)
    expect(result.ok && result.kind).toBe('backup')
    if (!result.ok || result.kind !== 'backup') throw new Error('unreachable')
    expect(result.session).toBeNull()
    expect(result.warnings.some((warning) => warning.code === 'bad_session')).toBe(true)
  })

  it('局面超过 1,000 个时整份备份被拒绝', () => {
    const withPositions = (length: number) =>
      parse({
        ...JSON.parse(JSON.stringify(toBackupFile({ games: [] }))),
        positions: Array.from({ length }, () => ({
          title: null,
          cells: Array(225).fill(0),
          nextPlayer: BLACK,
          provenance: null,
        })),
      })
    expect(withPositions(1_000).ok).toBe(true)
    const result = withPositions(1_001)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.errors.map((error) => error.message)).toContain('最多 1,000 个局面')
  })

  it('局面来源手顺的下一手与 nextPlayer 不一致：这个局面被拒绝', () => {
    const cells = Array(225).fill(0)
    cells[7 * 15 + 7] = BLACK
    const result = parse({
      ...JSON.parse(JSON.stringify(toBackupFile({ games: [] }))),
      positions: [
        {
          title: null,
          cells,
          // 黑棋走完一手该白棋
          nextPlayer: BLACK,
          provenance: { kind: 'replay', firstPlayer: BLACK, ply: 1, moves: [{ x: 7, y: 7 }] },
        },
      ],
    })
    expect(result.ok && result.kind).toBe('backup')
    if (!result.ok || result.kind !== 'backup') throw new Error('unreachable')
    expect(result.positions).toHaveLength(0)
    expect(result.positionErrors[0]!.errors.map((error) => error.message)).toContain(
      '手顺的下一手与 nextPlayer 不一致',
    )
  })

  it('满盘来源棋谱生成的 sourceContentKey 也能导回来（导出的就必须能导入）', () => {
    // 键由 `recordContentKey` 生成，长度随来源手数线性增长；原先限 800 字符，
    // 约 117 手以上的来源导出后再导入，整个会话段被静默丢弃。
    const fullBoard = Array.from({ length: 225 }, (_, i) => ({ x: i % 15, y: Math.floor(i / 15) }))
    const key = recordContentKey({
      firstPlayer: BLACK,
      moves: fullBoard,
      mode: 'pve',
      humanColor: BLACK,
      difficulty: 'expert',
      resignedBy: null,
    })
    const backup = JSON.parse(JSON.stringify(toBackupFile({ games: [] }))) as { session?: unknown }
    backup.session = {
      moves: NINE_MOVES.map((point) => ({ x: point.x, y: point.y })),
      firstPlayer: BLACK,
      mode: 'pve',
      humanColor: BLACK,
      difficulty: 'easy',
      resignedBy: null,
      branch: { sourceSeq: 1, sourceContentKey: key, cursor: 9, sourceMoves: 225 },
    }
    const result = parse(backup)
    expect(result.ok).toBe(true)
    if (!result.ok || result.kind !== 'backup') throw new Error('应解析为备份')
    expect(result.session?.branch?.sourceContentKey).toBe(key)
  })

  it('导入时认不出的 lastVisited 只告警并当 null，不丢弃整段进度', () => {
    const backup = JSON.parse(JSON.stringify(toBackupFile({ games: [] }))) as {
      progress?: Record<string, unknown>
    }
    backup.progress = {
      completedLessons: ['rules', 'two'],
      solvedPuzzles: ['win-h'],
      lastVisited: { kind: 'drill', id: 'future-1' },
      lastView: 'learn',
    }
    const result = parse(backup)
    expect(result.ok && result.kind).toBe('backup')
    if (!result.ok || result.kind !== 'backup') throw new Error('unreachable')
    expect(result.progress).toEqual({
      completedLessons: ['rules', 'two'],
      solvedPuzzles: ['win-h'],
      lastVisited: null,
      lastView: 'learn',
    })
    expect(result.warnings.some((warning) => warning.path.endsWith('.lastVisited'))).toBe(true)
  })

  it('未知字段已达告警上限时，坏掉的 createdAt 不会突破 MAX_WARNINGS', () => {
    const game = JSON.parse(JSON.stringify(toGameFile(winRecord()))) as Record<string, unknown>
    for (let i = 0; i < MAX_WARNINGS + 5; i++) game[`junk${i}`] = i
    game.createdAt = 'invalid-date'

    const result = parse(game)
    expect(result.ok).toBe(true)
    expect(result.warnings).toHaveLength(MAX_WARNINGS + 1)
  })
})
