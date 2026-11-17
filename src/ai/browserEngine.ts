import { createAiEngine, type AiEngine } from './engine'
import type { SearchRequest, SearchResponse } from './types'

/**
 * 【选型实验原型 A：双 Worker】不合入主干。
 *
 * - 落子 Worker：同一时刻至多一个请求。新的落子请求到来时若上一个还在飞，
 *   上一个必然已被作废（store 每次只认最新的 requestId）——终止并重建 Worker，
 *   被取代的那个 Promise 不再结算（store 的闸门本来就会丢弃它）。
 * - 只读 Worker：提示 / 复盘分析 / 编辑器分析，串行，永不挡住落子。
 */
export function createBrowserAiEngine(): AiEngine {
  const spawn = (): Worker => {
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    worker.addEventListener('message', (event: MessageEvent<SearchResponse>) => {
      if (event.data.requestId === playInflight) playInflight = null
      engine.handleResponse(event.data)
    })
    worker.addEventListener('error', (event) => {
      engine.handleError(event.message)
    })
    return worker
  }

  let playInflight: number | null = null
  let play: Worker | null = null
  let read: Worker | null = null

  const engine = createAiEngine((request: SearchRequest) => {
    if (request.purpose === 'play') {
      if (playInflight !== null && play !== null) {
        play.terminate()
        play = null
      }
      play ??= spawn()
      playInflight = request.requestId
      play.postMessage(request)
    } else {
      read ??= spawn()
      read.postMessage(request)
    }
  })

  return engine
}
