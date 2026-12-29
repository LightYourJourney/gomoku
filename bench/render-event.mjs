/**
 * 整个函数交给 page.evaluate：计时和观察都在页面里，不含 Playwright 往返时间。
 * dispatchEvent 返回不代表 React 已提交；先挂观察器，再等这次操作对应的 DOM。
 * domMs 包括等待观察器回调和检查目标的开销，不是浏览器完成绘制的时间。
 */
export async function measureBoardEvent({ point, seek, total, timeout = 5000 }) {
  const move = point !== undefined
  const target = move ? `stone-${point[0]}-${point[1]}` : `${seek} / ${total}`
  const control = document.querySelector(
    move ? `[data-testid="intersection-${point[0]}-${point[1]}"]` : 'input[type="range"][aria-label="回放手数"]',
  )
  if (!control) throw new Error(`找不到操作控件：${target}`)
  const reached = () => move
    ? document.querySelector(`[data-testid="${target}"]`) !== null
    : document.querySelector('[data-testid="move-counter"]')?.textContent.trim() === target
  if (reached()) throw new Error(`派发前已经在目标状态：${target}`)

  const event = move ? new MouseEvent('click', { bubbles: true }) : new Event('input', { bubbles: true })
  // 受控 input 的实例 setter 会同步 React 的旧值，必须走原生 setter。
  const setter = move ? null : Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
  let observer
  let timer
  const committed = new Promise((resolve, reject) => {
    observer = new MutationObserver(() => {
      if (reached()) resolve(performance.now())
    })
    observer.observe(document.body, { childList: true, subtree: true, characterData: true })
    timer = setTimeout(() => reject(new Error(`没有观察到目标 DOM：${target}`)), timeout)
  })
  try {
    const start = performance.now()
    if (!move) setter.call(control, String(seek))
    control.dispatchEvent(event)
    const dispatchMs = performance.now() - start
    return { dispatchMs, domMs: (await committed) - start }
  } finally {
    observer.disconnect()
    clearTimeout(timer)
  }
}
