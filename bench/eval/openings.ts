import { replay } from '../../src/core/game'
import { idx, opponentOf } from '../../src/core/board'
import type { Player, Point } from '../../src/core/types'
import { proveForcingWin, proveWinWithin3, proveWinWithin5 } from './prover'

/**
 * Phase 13A 开局集（v3：合并同色同盘和旋转、反射等价类）。
 *
 * 与旧版 `bench/strength/openings.ts` 分开存放：旧版是 Phase 10 的冻结实验集，
 * 新集增加边路、四手分叉与六手复杂中盘样本；历史结果不会混在一起比较。
 */

export interface EvalOpening {
  readonly id: string
  readonly moves: readonly Point[]
  readonly source: string
  readonly note: string
}

function p(x: number, y: number): Point {
  return { x, y }
}

export const EVAL_OPENINGS: readonly EvalOpening[] = [
  {
    id: 'center-adjacent',
    moves: [p(7, 7), p(7, 8)],
    source: '旧版 standard 开局',
    note: '白贴身应一手。',
  },
  {
    id: 'center-diagonal',
    moves: [p(7, 7), p(8, 8)],
    source: '旧版 standard 开局',
    note: '白斜向应手。',
  },
  {
    id: 'center-knight',
    moves: [p(7, 7), p(8, 5)],
    source: 'v3 修正：原 (8,6) 与 center-diagonal 镜像重复',
    note: '白马步应手。',
  },
  {
    id: 'center-far',
    moves: [p(7, 7), p(5, 5)],
    source: '旧版 standard 开局',
    note: '白远角应手。',
  },
  {
    id: 'offset-first',
    moves: [p(6, 7), p(7, 7)],
    source: '旧版 standard 开局',
    note: '黑首手不在天元。',
  },
  {
    id: 'branch-a',
    moves: [p(7, 7), p(7, 8), p(8, 8), p(6, 6)],
    source: '旧版 extended 开局',
    note: '四手，斜向结构。',
  },
  {
    id: 'branch-b',
    moves: [p(7, 7), p(8, 8), p(8, 7), p(6, 6)],
    source: '旧版 extended 开局',
    note: '四手，白棋更贴中心。',
  },
  {
    id: 'three-each',
    moves: [p(7, 7), p(7, 8), p(6, 7), p(8, 8), p(8, 7), p(5, 7)],
    source: '旧版 extended 开局',
    note: '六手，双方各三子；白第 6 手堵住黑活三。',
  },
  {
    id: 'edge-side',
    moves: [p(3, 7), p(4, 7)],
    source: 'Phase 13A 新增',
    note: '边路开局：不经过天元，检验开局集不完全依赖中心区域。',
  },
  {
    id: 'four-ply-wide',
    moves: [p(7, 7), p(6, 8), p(8, 8), p(5, 7)],
    source: 'Phase 13A 新增',
    note: '四手，双方各两子横向展开。',
  },
  {
    id: 'four-ply-diagonal',
    moves: [p(7, 7), p(8, 7), p(7, 8), p(9, 9)],
    source: 'Phase 13A 新增',
    note: '四手，相邻斜向结构。',
  },
  {
    id: 'midgame-six',
    moves: [p(7, 4), p(7, 3), p(5, 5), p(11, 5), p(7, 6), p(6, 6)],
    source: 'Phase 13A 新增（取自安静中盘前六手，颜色一致）',
    note: '六手复杂中盘起点，双方均有多个发展方向。',
  },
]

export function openingStateOf(opening: EvalOpening) {
  const state = replay(opening.moves)
  if (state.moves.length !== opening.moves.length) {
    throw new Error(`开局 ${opening.id} 含非法手顺`)
  }
  if (state.status !== 'playing') {
    throw new Error(`开局 ${opening.id} 已经结束（${state.status}）`)
  }
  return state
}

/** 开局是否对任一方存在 3 手、连续冲四模型 5 手或精确 5 手强制胜。 */
export function openingHasEarlyForce(opening: EvalOpening): { readonly side: Player; readonly kind: string } | null {
  const state = openingStateOf(opening)
  for (const side of [state.current, opponentOf(state.current)] as const) {
    const w3 = proveWinWithin3(state.board, side)
    if (w3.limited) throw new Error(`开局 ${opening.id}：3 手证明触及节点上限`)
    if (w3.wins) return { side, kind: 'win-within-3' }
    const f5 = proveForcingWin(state.board, side, { maxPlies: 5 })
    if (f5.limited) throw new Error(`开局 ${opening.id}：连续冲四证明触及节点上限`)
    if (f5.wins) return { side, kind: 'forcing-win-5' }
    const w5 = proveWinWithin5(state.board, side)
    if (w5.limited) throw new Error(`开局 ${opening.id}：5 手证明触及节点上限`)
    if (w5.wins) return { side, kind: 'win-within-5' }
  }
  return null
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
  }
}

/** 八种旋转/反射中取字典序最小值。保留棋色，不把同色换序视为新的开局。 */
export function openingClass({ moves }: EvalOpening): string {
  const keys: string[] = []
  for (const swap of [false, true]) {
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        const cells = moves.map(({ x, y }, ply) => {
          const u = 7 + sx * ((swap ? y : x) - 7)
          const v = 7 + sy * ((swap ? x : y) - 7)
          return 2 * idx(u, v) + (ply % 2)
        })
        keys.push(cells.sort((a, b) => a - b).join(','))
      }
    }
  }
  return keys.sort()[0]!
}

/**
 * 可复现的随机开局：从空盘出发，按种子在已有棋子附近随机落子。
 * 拒绝已经分出胜负或存在早期强制胜的样本；同一个种子永远得到同一组手顺。
 */
export function randomOpenings(
  seed: number,
  count: number,
  plies = 4,
  excluded: readonly EvalOpening[] = [],
): EvalOpening[] {
  if (!Number.isInteger(plies) || plies < 2 || plies > 10 || plies % 2 !== 0) {
    throw new Error(`plies 必须是 2–10 的偶数，收到 ${plies}`)
  }
  if (!Number.isInteger(count) || count <= 0) {
    throw new Error(`count 必须是正整数，收到 ${count}`)
  }
  const seen = new Set(excluded.map(openingClass))
  // 黑固定天元时，半径 r 内白二手只有 r(r+3)/2 个对称类；半径 2 仅 5 类。
  // 只对两手样本按需扩大半径；不可能满足的请求应立即报错，不能填入重复盘面。
  let radius = 2
  if (plies === 2) {
    const reserved = new Set(excluded.filter(({ moves }) =>
      moves.length === 2 && moves[0]!.x === 7 && moves[0]!.y === 7,
    ).map(openingClass))
    const required = count + reserved.size
    if (required > 35) throw new Error('天元起手的两手开局至多有 35 个独立对称类（含已选样本）')
    while (radius * (radius + 3) / 2 < required) radius++
  }
  const random = mulberry32(seed)
  const openings: EvalOpening[] = []
  let attempts = 0
  while (openings.length < count) {
    attempts++
    if (attempts > count * 500) throw new Error('随机开局生成失败：连续找不到合法且无早期强制胜的局面')
    const state = { moves: [] as Point[] }
    let board = replay([]).board
    for (let ply = 0; ply < plies; ply++) {
      const candidates: Point[] = []
      if (ply === 0) {
        candidates.push(p(7, 7))
      } else {
        for (let y = 0; y < 15; y++) {
          for (let x = 0; x < 15; x++) {
            if (board[idx(x, y)] !== 0) continue
            let near = false
            for (let dy = -radius; dy <= radius && !near; dy++) {
              for (let dx = -radius; dx <= radius; dx++) {
                const nx = x + dx
                const ny = y + dy
                if (nx < 0 || nx >= 15 || ny < 0 || ny >= 15) continue
                if (board[idx(nx, ny)] !== 0) {
                  near = true
                  break
                }
              }
            }
            if (near) candidates.push({ x, y })
          }
        }
      }
      if (candidates.length === 0) break
      const move = candidates[Math.floor(random() * candidates.length)]!
      const nextState = replay([...state.moves, move])
      if (nextState.status !== 'playing' || nextState.moves.length !== state.moves.length + 1) break
      state.moves.push(move)
      board = nextState.board
    }
    if (state.moves.length !== plies) continue
    const opening: EvalOpening = {
      id: `random-${seed}-${plies}-${openings.length + 1}`,
      moves: state.moves,
      source: `随机开局（seed=${seed}, plies=${plies}）`,
      note: '固定种子随机生成；合法且无 3 手 / 连续冲四 5 手 / 精确 5 手强制胜，已按棋盘对称类去重。',
    }
    const key = openingClass(opening)
    if (seen.has(key)) continue
    try {
      if (openingHasEarlyForce(opening) !== null) continue
    } catch {
      continue
    }
    seen.add(key)
    openings.push(opening)
  }
  return openings
}
