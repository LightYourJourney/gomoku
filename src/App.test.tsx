import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import App from './App'

const NAV = { name: '主导航' } as const

/** 只换地址、不派发任何事件（`replaceState` 本来就不派发）；事件由用例自己决定来哪一个。 */
function setAddress(url: string): void {
  window.history.replaceState(null, '', url)
}

afterEach(() => setAddress('/'))

describe('App —— 分享 token 跟着地址走', () => {
  it('地址换成分享链接、只来了 popstate：照样进分享预览', async () => {
    /*
     * WebKit 的同文档跳转先定性、再异步过一次导航策略，回来才改地址。这中间「恢复上次那一页」
     * 若把路径换成了 `/review`，改地址时新旧地址就不只差 hash——它不派发 hashchange，只派发 popstate。
     * 只听 hashchange 的话，地址里明明是分享链接，页面却停在普通页上（`e2e/sharing.spec.ts` 偶发红的那一次）。
     */
    setAddress('/')
    render(<App />)
    expect(screen.getByRole('navigation', NAV)).toBeInTheDocument()

    setAddress('/#share=broken')
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate'))
    })

    // 预览里不给主导航；坏 token 也要落到预览的错误页，而不是留在对战页。
    expect(screen.queryByRole('navigation', NAV)).toBeNull()
    expect(await screen.findByTestId('share-error')).toBeInTheDocument()
  })

  it('从分享预览后退到普通地址、只来了 popstate：回到应用', async () => {
    setAddress('/#share=broken')
    render(<App />)
    expect(await screen.findByTestId('share-error')).toBeInTheDocument()

    setAddress('/')
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate'))
    })

    expect(screen.getByRole('navigation', NAV)).toBeInTheDocument()
    expect(screen.queryByTestId('share-error')).toBeNull()
  })

  it('hashchange 照旧生效；随后同一次跳转的 popstate 再来一遍也不出错', async () => {
    setAddress('/')
    render(<App />)

    setAddress('/#share=broken')
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate'))
      window.dispatchEvent(new HashChangeEvent('hashchange'))
    })
    expect(await screen.findByTestId('share-error')).toBeInTheDocument()

    setAddress('/')
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate'))
      window.dispatchEvent(new HashChangeEvent('hashchange'))
    })
    expect(screen.getByRole('navigation', NAV)).toBeInTheDocument()
  })
})
