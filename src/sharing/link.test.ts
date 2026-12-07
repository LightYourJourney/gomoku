import { describe, expect, it } from 'vitest'
import { BLACK, WHITE, type Point } from '../core/types'
import { applyEdit, createPosition } from '../core/position'
import type { GameRecord } from '../persist/gameRecords'
import {
  createGameShare,
  createPositionShare,
  createReplayPositionShare,
  createShareUrl,
  decodeShareToken,
  encodeSharePayload,
  type ShareKind,
  MAX_SHARE_TOKEN,
} from './link'
import { shareTokenFromHash } from './token'

const NINE_MOVES: readonly Point[] = [
  { x: 3, y: 7 }, { x: 3, y: 9 },
  { x: 4, y: 7 }, { x: 4, y: 9 },
  { x: 5, y: 7 }, { x: 5, y: 9 },
  { x: 6, y: 7 }, { x: 6, y: 9 },
  { x: 7, y: 7 },
]

function game(overrides: Partial<GameRecord> = {}): GameRecord {
  return {
    seq: 4,
    schemaVersion: 1,
    moves: NINE_MOVES,
    firstPlayer: BLACK,
    mode: 'pvp',
    humanColor: BLACK,
    difficulty: 'easy',
    resignedBy: null,
    winner: BLACK,
    createdAt: null,
    ...overrides,
  }
}

function fullBoardMoves(): Point[] {
  const blacks: Point[] = []
  const whites: Point[] = []
  for (let y = 0; y < 15; y++) {
    for (let x = 0; x < 15; x++) {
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

describe('分享链接 —— 编码与解码', () => {
  it('整盘棋谱往返', () => {
    const encoded = createGameShare(game())
    expect(encoded.ok).toBe(true)
    if (!encoded.ok) return
    const decoded = decodeShareToken(encoded.token)
    expect(decoded.ok && decoded.kind).toBe('game')
    // 提前 return 会把后面的断言整段跳过：类型不符时用例照样绿。先断言 kind、再抛错做类型收窄。
    if (!decoded.ok || decoded.kind !== 'game') throw new Error('unreachable')
    expect(decoded.game.moves).toEqual(NINE_MOVES)
    expect(decoded.game.ending).toEqual({ type: 'five', winner: BLACK })
  })

  it('认输记录往返', () => {
    const encoded = createGameShare(game({ moves: [], resignedBy: BLACK, winner: WHITE }))
    expect(encoded.ok).toBe(true)
    if (!encoded.ok) return
    const decoded = decodeShareToken(encoded.token)
    expect(decoded.ok && decoded.kind).toBe('game')
    if (!decoded.ok || decoded.kind !== 'game') throw new Error('unreachable')
    expect(decoded.game.ending).toEqual({ type: 'resign', winner: WHITE, resignedBy: BLACK })
  })

  it('中途回合分享为带 provenance 的局面', () => {
    const encoded = createReplayPositionShare(game(), 5)
    expect(encoded.ok).toBe(true)
    if (!encoded.ok) return
    const decoded = decodeShareToken(encoded.token)
    expect(decoded.ok && decoded.kind).toBe('position')
    if (!decoded.ok || decoded.kind !== 'position') throw new Error('unreachable')
    expect(decoded.position.board[7 * 15 + 3]).toBe(BLACK)
    expect(decoded.provenance?.ply).toBe(5)
    expect(decoded.title).toBe('棋谱第 5 手')
  })

  it('空盘自由局面往返', () => {
    const encoded = createPositionShare(createPosition(), '空盘', null)
    expect(encoded.ok).toBe(true)
    if (!encoded.ok) return
    const decoded = decodeShareToken(encoded.token)
    expect(decoded.ok && decoded.kind).toBe('position')
    if (!decoded.ok || decoded.kind !== 'position') throw new Error('unreachable')
    expect(decoded.position.board.every((cell) => cell === 0)).toBe(true)
    expect(decoded.provenance).toBeNull()
  })

  it('225 手棋谱与满盘局面都在长度上限内', () => {
    const moves = fullBoardMoves()
    const encodedGame = createGameShare(game({ moves }))
    expect(encodedGame.ok).toBe(true)
    if (encodedGame.ok) {
      expect(encodedGame.token.length).toBeLessThanOrEqual(MAX_SHARE_TOKEN)
      const decoded = decodeShareToken(encodedGame.token)
      expect(decoded.ok && decoded.kind).toBe('game')
      if (decoded.ok && decoded.kind === 'game') {
        expect(decoded.game.moves).toHaveLength(225)
      }
    }

    let board = createPosition()
    for (const move of moves) {
      board = applyEdit(board, move, board.board[0] === 0 ? 'black' : 'white')
    }
    const encodedPosition = createPositionShare(board, '满盘', null)
    expect(encodedPosition.ok).toBe(true)
    if (encodedPosition.ok) {
      expect(encodedPosition.token.length).toBeLessThanOrEqual(MAX_SHARE_TOKEN)
    }
  })
})

describe('分享链接 —— 错误与边界', () => {
  it('未知内容类型拒绝', () => {
    const encoded = encodeSharePayload('backup' as unknown as ShareKind, {})
    expect(encoded.ok).toBe(true)
    if (!encoded.ok) return
    const decoded = decodeShareToken(encoded.token)
    expect(decoded.ok).toBe(false)
    if (decoded.ok) return
    expect(decoded.code).toBe('unsupported_type')
  })

  it('重新计算校验码后，非法棋谱仍被严格校验拒绝', () => {
    const encoded = encodeSharePayload('game', {
      format: 'gomoku-lab.game',
      formatVersion: 1,
      board: { size: 15 },
      rules: 'freestyle',
      firstPlayer: BLACK,
      moves: [
        { x: 7, y: 7 },
        { x: 7, y: 7 },
      ],
      mode: 'pvp',
      humanColor: BLACK,
      difficulty: 'easy',
      ending: { type: 'five', winner: BLACK },
    })
    expect(encoded.ok).toBe(true)
    if (!encoded.ok) return

    const decoded = decodeShareToken(encoded.token)
    expect(decoded.ok).toBe(false)
    if (decoded.ok) return
    expect(decoded.code).toBe('invalid_data')
  })

  it('篡改坐标后校验码不匹配', () => {
    const encoded = createPositionShare(
      applyEdit(createPosition(), { x: 7, y: 7 }, 'black'),
      '坐标',
      null,
    )
    expect(encoded.ok).toBe(true)
    if (!encoded.ok) return
    const parts = encoded.token.split('.')
    const tampered = `${parts[0]}.${parts[1]}.${parts[2]!.slice(0, -2)}AA`
    const decoded = decodeShareToken(tampered)
    expect(decoded.ok).toBe(false)
    if (decoded.ok) return
    expect(decoded.code).toBe('checksum')
  })

  it('未知版本拒绝', () => {
    const result = decodeShareToken('2.00000000.abc')
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.code).toBe('unsupported_version')
  })

  it('非法字符拒绝', () => {
    const result = decodeShareToken('1.00000000.***')
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.code).toBe('malformed')
  })

  it('分享内容 JSON 嵌套过深时拒绝，不进入解析器', () => {
    let deep: Record<string, unknown> = { x: 1 }
    for (let i = 0; i < 30; i++) deep = { x: deep }
    const encoded = encodeSharePayload('position', deep)
    expect(encoded.ok).toBe(true)
    if (!encoded.ok) return
    const decoded = decodeShareToken(encoded.token)
    expect(decoded.ok).toBe(false)
    if (decoded.ok) return
    expect(decoded.code).toBe('invalid_data')
  })

  it('校验码不匹配拒绝', () => {
    const encoded = createGameShare(game())
    expect(encoded.ok).toBe(true)
    if (!encoded.ok) return
    const parts = encoded.token.split('.')
    const tampered = `${parts[0]}.00000000.${parts[2]}`
    const result = decodeShareToken(tampered)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.code).toBe('checksum')
  })

  it('超长链接拒绝', () => {
    const result = decodeShareToken('1.00000000.' + 'a'.repeat(MAX_SHARE_TOKEN))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.code).toBe('too_long')
  })

  it('随机 fuzz token 不抛出，全部返回结果', () => {
    let seed = 0x12345678
    for (let i = 0; i < 500; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      const token = Array.from({ length: seed % 64 }, () =>
        String.fromCharCode(32 + (seed % 95)),
      ).join('')
      expect(() => decodeShareToken(token)).not.toThrow()
    }
  })

  it('从 hash 读取 token，普通 hash 不误判', () => {
    expect(shareTokenFromHash('#share=abc')).toBe('abc')
    expect(shareTokenFromHash('#other')).toBeNull()
  })

  it('链接使用 origin + pathname + fragment', () => {
    const url = createShareUrl('abc', { origin: 'https://example.test', pathname: '/' })
    expect(url).toBe('https://example.test/#share=abc')
  })
})

describe('分享链接不带入库时间（SECURITY_MODEL：分享不带本机信息）', () => {
  it('棋谱带着时间，生成的分享里没有它', () => {
    const shared = createGameShare(game({ createdAt: Date.UTC(2026, 10, 18) }))
    expect(shared.ok).toBe(true)
    if (!shared.ok) return

    const decoded = decodeShareToken(shared.token)
    expect(decoded.ok).toBe(true)
    if (!decoded.ok) return
    expect(JSON.stringify(decoded)).not.toContain('createdAt')
  })

  it('createReplayPositionShare 游标越界返回失败结果而不抛异常；超长标题仍可自解码', () => {
    const outOfRange = createReplayPositionShare(game(), 999)
    expect(outOfRange.ok).toBe(false)

    const longPos = createPositionShare(createPosition(), '棋'.repeat(90), null)
    expect(longPos.ok).toBe(true)
    if (!longPos.ok) return
    const decoded = decodeShareToken(longPos.token)
    expect(decoded.ok).toBe(true)
  })

  it('拒绝格式松散的版本号（+1 / 01）与非 base64url 载荷（含 + / = 空白）', () => {
    const encoded = createGameShare(game())
    expect(encoded.ok).toBe(true)
    if (!encoded.ok) return
    const [, sum, payload] = encoded.token.split('.')
    expect(decodeShareToken(`+1.${sum}.${payload}`).ok).toBe(false)
    expect(decodeShareToken(`01.${sum}.${payload}`).ok).toBe(false)
    expect(decodeShareToken(`1.${sum}. ${payload}`).ok).toBe(false)

    // 把 base64url 的 - / _ 换回标准 base64 的 + / /：字节不变、校验和照样对得上，只有字符集检查能拦。
    // 挑一个编码后带 - 或 _ 的标题，好让换字符之前这条链接本身是有效的。
    const withSymbol = ['~', '~~', '~~~', '?>', '??>', '???>']
      .map((title) => createPositionShare(createPosition(), title, null))
      .find((share) => share.ok && /[-_]/.test(share.token.split('.')[2]!))
    expect(withSymbol?.ok).toBe(true)
    if (withSymbol === undefined || !withSymbol.ok) return
    expect(decodeShareToken(withSymbol.token).ok).toBe(true)
    const [, symbolSum, symbolPayload] = withSymbol.token.split('.') as [string, string, string]
    const swapped = symbolPayload.replace(/[-_]/, (c) => (c === '-' ? '+' : '/'))
    expect(decodeShareToken(`1.${symbolSum}.${swapped}`)).toMatchObject({ ok: false, code: 'malformed' })
  })

  it('拒绝校验和正确、但不是合法 UTF-8 的载荷', () => {
    // 把标题里的一个字节换成 0xff，再用测试里复刻的 FNV-1a 重算校验和：损坏只出在编码上。
    // 不按严格 UTF-8 解码，0xff 会变成 U+FFFD，JSON 照样合法，链接会被当成有效的收下。
    const share = createPositionShare(createPosition(), 'Q', null)
    expect(share.ok).toBe(true)
    if (!share.ok) return
    const raw = atob(share.token.split('.')[2]!.replaceAll('-', '+').replaceAll('_', '/'))
    const bytes = Uint8Array.from(raw.replace('"Q"', '"\xff"'), (c) => c.charCodeAt(0))
    expect(bytes).toContain(0xff)
    let hash = 0x811c9dc5
    for (const byte of bytes) hash = Math.imul(hash ^ byte, 0x01000193)
    const sum = (hash >>> 0).toString(16).padStart(8, '0')
    const payload = btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
    expect(decodeShareToken(`1.${sum}.${payload}`)).toMatchObject({ ok: false, code: 'malformed' })
  })
})

