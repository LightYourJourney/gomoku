import 'fake-indexeddb/auto'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import App from './App'
import { BLACK } from './core/types'
import { __setGameRecordsIndexedDbFactory, indexedDbGameRecords } from './persist/gameRecords'
import { STORAGE_KEY, encodeSession } from './persist/storage'
import { bootstrapStore, useGameStore } from './store/useGameStore'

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

describe('App —— 离开分享预览后把对局接回来', () => {
  /** 黑棋第 9 手横向成五的一局（本地双人，不依赖 Worker）。 */
  const FINISHED = {
    moves: [
      { x: 3, y: 7 }, { x: 3, y: 9 }, { x: 4, y: 7 }, { x: 4, y: 9 },
      { x: 5, y: 7 }, { x: 5, y: 9 }, { x: 6, y: 7 }, { x: 6, y: 9 },
      { x: 7, y: 7 },
    ],
    firstPlayer: BLACK,
    mode: 'pvp' as const,
    humanColor: BLACK,
    difficulty: 'easy' as const,
    resignedBy: null,
  }

  beforeEach(() => {
    // 每条用例一个空库、一份空存档；`useGameStore` 是模块级单例，自己复位。
    indexedDB = new IDBFactory()
    __setGameRecordsIndexedDbFactory(null)
    useGameStore.getState().newGame({ mode: 'pvp' })
    localStorage.clear()
  })

  it('冷启动打开分享链接再返回应用：恢复出的终局照样查一次「在不在棋谱库」', async () => {
    /*
     * 分享通道的恢复（`resumeAi: false`）为了不在预览里开库，跳过了这次查询；离开预览时只续走了 AI，
     * 没人补查——终局弹窗于是只有「共 N 手。」，既不说已存入、也不说不在库里，直到刷新。
     */
    await indexedDbGameRecords.put(FINISHED)
    localStorage.setItem(STORAGE_KEY, encodeSession(FINISHED))
    setAddress('/#share=broken')
    bootstrapStore({ resumeAi: false }) // `main.tsx` 在地址带分享 token 时走的就是这一支
    render(<App />)
    expect(useGameStore.getState().recordSaveState).toBe('idle')

    fireEvent.click(await screen.findByRole('button', { name: '← 返回应用' }))

    // 终局弹窗随对战页一起出来；库里有这一局，弹窗要说出来。
    expect(await screen.findByRole('dialog')).toHaveTextContent(/共 9 手/)
    expect(await screen.findByText(/这局已存入棋谱库/)).toBeInTheDocument()
  })
})
