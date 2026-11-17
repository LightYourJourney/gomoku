import { createAiEngine, type AiEngine } from './engine'
import type { SearchRequest, SearchResponse } from './types'

/**
 * 【选型实验原型 B：单 Worker + 引擎侧队列】不合入主干。
 *
 * 队列从 Worker 的消息队列挪到主线程：一次只发一个。
 * - 新的落子请求插到队首；若在飞的是落子或提示（两者此刻都已过期：落子被新的取代，
 *   提示是落子之前的局面），终止并重建 Worker，被取代的 Promise 不再结算；
 *   在飞的是复盘 / 编辑器分析则不打断，等它回来。
 * - 其余请求排在队尾。
 */
export function createBrowserAiEngine(): AiEngine {
  const spawn = (): Worker => {
    const created = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    created.addEventListener('message', (event: MessageEvent<SearchResponse>) => {
      if (inflight !== null && event.data.requestId === inflight.requestId) inflight = null
      engine.handleResponse(event.data)
      pump()
    })
    created.addEventListener('error', (event) => {
      inflight = null
      engine.handleError(event.message)
      pump()
    })
    return created
  }

  let worker: Worker | null = null
  let inflight: SearchRequest | null = null
  const queue: SearchRequest[] = []

  function pump(): void {
    if (inflight !== null) return
    const next = queue.shift()
    if (next === undefined) return
    worker ??= spawn()
    inflight = next
    worker.postMessage(next)
  }

  const engine = createAiEngine((request: SearchRequest) => {
    if (request.purpose === 'play') {
      for (let i = queue.length - 1; i >= 0; i--) if (queue[i]!.purpose === 'play') queue.splice(i, 1)
      if (inflight !== null && inflight.purpose !== 'analyze' && worker !== null) {
        worker.terminate()
        worker = null
        inflight = null
      }
      queue.unshift(request)
    } else {
      queue.push(request)
    }
    pump()
  })

  return engine
}
