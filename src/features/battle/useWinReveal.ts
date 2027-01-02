import { useEffect, useState } from 'react'
import type { GameState } from '../../core/game'
import { RESULT_PAUSE_MS } from '../../lib/motion'

/**
 * 刚连成五子、正在一颗颗圈出来的那一小会儿为真，这时还不说谁赢了。
 *
 * 只认「进行中 → 连成五子」这条边：认输与和棋没有五子可看；刷新恢复、切页回来时结局早就定了，
 * 都不该再等一遍。等的时候悔棋或重开，`game` 换了，这一次就作废。
 *
 * 在渲染期间比对而不是放进 effect：放进 effect 的话，第一帧会先把结果露出来。
 */
export function useWinReveal(game: GameState): boolean {
  const [seen, setSeen] = useState(game)
  const [revealing, setRevealing] = useState(false)
  if (game !== seen) {
    setSeen(game)
    setRevealing(seen.status === 'playing' && game.status === 'won')
  }

  useEffect(() => {
    if (!revealing) return
    const timer = setTimeout(() => setRevealing(false), RESULT_PAUSE_MS)
    return () => clearTimeout(timer)
  }, [revealing, game])

  return revealing
}
