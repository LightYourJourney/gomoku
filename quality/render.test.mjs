import { afterEach, expect, it } from 'vitest'
import { measureBoardEvent } from '../bench/render-event.mjs'

afterEach(() => document.body.replaceChildren())

it('派发结束、无关 DOM 变化都不能充作这手棋子的提交', async () => {
  document.body.innerHTML = '<button data-testid="intersection-7-7"></button>'
  const button = document.querySelector('button')
  button.onclick = () => {
    button.textContent = '无关变化'
    setTimeout(() => {
      button.innerHTML = '<span data-testid="stone-7-7"></span>'
    }, 0)
  }
  const result = await measureBoardEvent({ point: [7, 7] })
  expect(document.querySelector('[data-testid="stone-7-7"]')).not.toBeNull()
  expect(result.domMs).toBeGreaterThanOrEqual(result.dispatchMs)
  await expect(measureBoardEvent({ point: [7, 7] })).rejects.toThrow('派发前已经在目标状态')
})

it('回放必须到达指定手数，错误落点不能记成低耗时', async () => {
  document.body.innerHTML = '<input type="range" aria-label="回放手数"><span data-testid="move-counter">0 / 20</span>'
  const counter = document.querySelector('span')
  const slider = document.querySelector('input')
  slider.oninput = () => { counter.textContent = '1 / 20' }
  await expect(measureBoardEvent({ seek: 2, total: 20, timeout: 20 })).rejects.toThrow('没有观察到目标 DOM')
  slider.oninput = () => { counter.textContent = slider.value + ' / 20' }
  await measureBoardEvent({ seek: 3, total: 20 })
  expect(counter.textContent).toBe('3 / 20')
})
