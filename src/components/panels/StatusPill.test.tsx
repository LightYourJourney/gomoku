import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { StatusPill } from './StatusPill'

/** 转圈那个元素。`animate-spin` 是 Tailwind 的动画类，全站只有这一处用它。 */
function spinner(): HTMLElement | null {
  return document.querySelector('[data-testid="status-pill"] .animate-spin')
}

describe('StatusPill', () => {
  it('给出状态文案', () => {
    render(<StatusPill status={{ tone: 'playing', label: '轮到你落子', player: 1 }} />)

    expect(screen.getByTestId('status-pill')).toHaveTextContent('轮到你落子')
  })

  it('正在思考时转圈', () => {
    render(
      <StatusPill status={{ tone: 'thinking', label: 'AI 思考中…', player: 2 }} busy />,
    )

    expect(spinner()).not.toBeNull()
  })

  /**
   * **发现 F-UI-06。** `describeStatus` 在人机模式下**只要轮到 AI 就返回
   * `tone: 'thinking'`**——包括「轮到 AI」但根本没有请求在飞的时候
   * （引擎报错后卡住、点重试之前）。照着 `tone` 渲染转圈的话，转圈的语义
   * 「正在进行」就变成了假话：实测截图里药丸写着「轮到 AI」而圈照转，
   * 同一屏的引擎面板是红的。**反馈在撒谎，玩家会继续等，而不是去点「重试」。**
   *
   * 判据必须挂在 `aiThinking` 上，不是挂在 `tone` 上。
   */
  it('只是轮到 AI、并没有在思考时，不转圈', () => {
    render(<StatusPill status={{ tone: 'thinking', label: '轮到 AI', player: 2 }} busy={false} />)

    expect(spinner()).toBeNull()
  })

  it('不转圈时仍然说得出轮到谁——用棋子点补上', () => {
    render(<StatusPill status={{ tone: 'thinking', label: '轮到 AI', player: 2 }} busy={false} />)

    expect(screen.getByTestId('status-pill')).toHaveTextContent('轮到 AI')
    // 圆点是 aria-hidden 的装饰，这里只确认它渲染了（黑/白靠颜色区分）
    expect(document.querySelector('[data-testid="status-pill"] span[aria-hidden]')).not.toBeNull()
  })

  it('终局不转圈', () => {
    render(<StatusPill status={{ tone: 'result', label: '你赢了', player: 1 }} busy={false} />)

    expect(spinner()).toBeNull()
  })

  /*
   * 第七轮 F19：终局药丸原先是 `bg-fg text-bg` 的近黑实心，全页最重的一块；改成浅底（surface-2）加标题字体。
   * 标题字体子集覆盖全部终局措辞（`title-font.test.ts` 守）。这里断的是类名——jsdom 不解析样式表；
   * 算出来的颜色与字体由 `e2e/refresh7-visual.spec.ts` 在真浏览器里验。
   */
  it('终局是浅底加标题字体，不再是近黑实心', () => {
    render(<StatusPill status={{ tone: 'result', label: '你赢了', player: 1 }} />)

    const classes = screen.getByTestId('status-pill').className.split(/\s+/)
    expect(classes).toContain('bg-surface-2')
    expect(classes).toContain('text-fg')
    expect(classes).toContain('font-title')
    expect(classes).not.toContain('bg-fg')
    expect(classes).not.toContain('text-bg')
  })

  // 标题字体比无衬线宽：360 宽、双人认输（「黑方认输，白方获胜」）在 14px 下比对局中多约 11px，状态条折成两行（30 → 62px，压棋盘）。
  // 窄屏（< 640）收到 12px；真实几何由 `e2e/refresh7-layout.spec.ts`「终局状态条不折行」量。
  it('终局药丸在窄屏用 12px（max-sm:text-xs），免得 360 宽把状态条挤折行；对局中不动', () => {
    const { unmount } = render(<StatusPill status={{ tone: 'result', label: '黑方认输，白方获胜', player: 2 }} />)
    const classes = screen.getByTestId('status-pill').className.split(/\s+/)
    expect(classes).toContain('max-sm:text-xs')
    // 行高不跟着缩，药丸仍是 30px，状态条高度不变
    expect(classes).toContain('max-sm:leading-5')
    unmount()

    render(<StatusPill status={{ tone: 'playing', label: '轮到你落子', player: 1 }} />)
    expect(screen.getByTestId('status-pill').className).not.toContain('max-sm:text-xs')
  })

  it('只有终局用标题字体：对局中与思考中仍是无衬线', () => {
    render(<StatusPill status={{ tone: 'playing', label: '轮到你落子', player: 1 }} />)

    expect(screen.getByTestId('status-pill').className).not.toContain('font-title')
  })
})
