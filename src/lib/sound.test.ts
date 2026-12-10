import { describe, expect, it, vi } from 'vitest'
import { BLACK, WHITE } from '../core/types'
import { createStoneSound } from './sound'

interface FakeNodes {
  oscillator: { type: string; frequency: Record<string, ReturnType<typeof vi.fn>>; connect: ReturnType<typeof vi.fn>; start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> }
  gain: { gain: Record<string, ReturnType<typeof vi.fn>>; connect: ReturnType<typeof vi.fn> }
}

function createFakeContext(state: AudioContextState = 'running') {
  const oscillator = {
    type: 'sine',
    frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
    connect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
  }
  const gain = {
    gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
    connect: vi.fn(),
  }
  const resume = vi.fn(() => Promise.resolve())
  const close = vi.fn(() => Promise.resolve())

  const context = {
    state,
    currentTime: 1,
    destination: {},
    createOscillator: () => oscillator,
    createGain: () => gain,
    resume,
    close,
  }

  return { context: context as unknown as AudioContext, nodes: { oscillator, gain } as FakeNodes, resume, close }
}

/** 手动的「画完之后」：测试自己决定那一帧什么时候过去。 */
function manualTiming() {
  let pending: (() => void) | null = null
  let clock = 0
  const cancelled = vi.fn()
  return {
    timing: {
      afterPaint(run: () => void) {
        pending = run
        return () => {
          pending = null
          cancelled()
        }
      },
      now: () => clock,
    },
    /** 这一帧画完了 */
    paint() {
      const run = pending
      pending = null
      run?.()
    },
    advance(ms: number) {
      clock += ms
    },
    hasPending: () => pending !== null,
    cancelled,
  }
}

describe('createStoneSound', () => {
  it('环境不支持 WebAudio 时静默降级，不抛错', () => {
    const sound = createStoneSound(() => null)

    expect(() => sound.play(BLACK)).not.toThrow()
  })

  it('上下文在页面卸载时关闭，resume/close 的拒绝会被接管', async () => {
    const fake = createFakeContext('suspended')
    const resumeRejection = Promise.reject(new Error('closed'))
    const closeRejection = Promise.reject(new Error('closed'))
    const resumeCatch = vi.spyOn(resumeRejection, 'catch')
    const closeCatch = vi.spyOn(closeRejection, 'catch')
    fake.resume.mockReturnValue(resumeRejection)
    fake.close.mockReturnValue(closeRejection)
    const manual = manualTiming()
    const sound = createStoneSound(() => fake.context, manual.timing)
    const target = new EventTarget()

    sound.arm(target)
    target.dispatchEvent(new Event('pointerup'))
    manual.paint()
    sound.play(BLACK)
    sound.dispose()

    expect(resumeCatch).toHaveBeenCalled()
    expect(closeCatch).toHaveBeenCalled()
    await new Promise((resolve) => setTimeout(resolve, 0))
  })

  it('播放时创建一个振荡器并接到增益节点，最后送到输出', () => {
    const { context, nodes } = createFakeContext()
    const sound = createStoneSound(() => context)

    sound.play(BLACK)

    expect(nodes.oscillator.frequency.setValueAtTime).toHaveBeenCalled()
    expect(nodes.oscillator.connect).toHaveBeenCalledWith(nodes.gain)
    expect(nodes.gain.connect).toHaveBeenCalledWith(context.destination)
    expect(nodes.oscillator.start).toHaveBeenCalled()
    expect(nodes.oscillator.stop).toHaveBeenCalled()
  })

  it('黑白子的起始音高不同', () => {
    const black = createFakeContext()
    createStoneSound(() => black.context).play(BLACK)
    const blackFrequency = black.nodes.oscillator.frequency.setValueAtTime.mock.calls[0]?.[0]

    const white = createFakeContext()
    createStoneSound(() => white.context).play(WHITE)
    const whiteFrequency = white.nodes.oscillator.frequency.setValueAtTime.mock.calls[0]?.[0]

    expect(blackFrequency).not.toBe(whiteFrequency)
  })

  it('上下文被挂起时尝试恢复', () => {
    const { context, resume } = createFakeContext('suspended')
    const sound = createStoneSound(() => context)

    sound.play(BLACK)

    expect(resume).toHaveBeenCalled()
  })

  it('只创建一次音频上下文', () => {
    const factory = vi.fn(() => createFakeContext().context)
    const sound = createStoneSound(factory)

    sound.play(BLACK)
    sound.play(WHITE)
    sound.play(BLACK)

    expect(factory).toHaveBeenCalledTimes(1)
  })

  it('win 是上行音：终止频率高于起始频率', () => {
    const { context, nodes } = createFakeContext()
    createStoneSound(() => context).win()

    const from = nodes.oscillator.frequency.setValueAtTime.mock.calls[0]?.[0] as number
    const to = nodes.oscillator.frequency.exponentialRampToValueAtTime.mock.calls[0]?.[0] as number
    expect(to).toBeGreaterThan(from)
    expect(nodes.oscillator.start).toHaveBeenCalled()
  })

  it('lose 是下行音：终止频率低于起始频率', () => {
    const { context, nodes } = createFakeContext()
    createStoneSound(() => context).lose()

    const from = nodes.oscillator.frequency.setValueAtTime.mock.calls[0]?.[0] as number
    const to = nodes.oscillator.frequency.exponentialRampToValueAtTime.mock.calls[0]?.[0] as number
    expect(to).toBeLessThan(from)
  })

  it('胜负音走同一套合成路径：振荡器接增益、增益接输出', () => {
    const { context, nodes } = createFakeContext()
    const sound = createStoneSound(() => context)

    sound.win()
    expect(nodes.oscillator.connect).toHaveBeenCalledWith(nodes.gain)
    expect(nodes.gain.connect).toHaveBeenCalledWith(context.destination)
    expect(nodes.oscillator.stop).toHaveBeenCalled()

    sound.lose()
    expect(nodes.oscillator.connect).toHaveBeenCalledTimes(2)
  })

  it('环境不支持 WebAudio 时胜负音同样静默降级', () => {
    const sound = createStoneSound(() => null)

    expect(() => sound.win()).not.toThrow()
    expect(() => sound.lose()).not.toThrow()
  })

  it('dispose 会关闭上下文，之后再播放会重新创建', () => {
    const first = createFakeContext()
    const factory = vi.fn(() => first.context)
    const sound = createStoneSound(factory)

    sound.play(BLACK)
    sound.dispose()

    expect(first.close).toHaveBeenCalled()

    sound.play(BLACK)
    expect(factory).toHaveBeenCalledTimes(2)
  })
})

describe('arm —— 首次手势预热', () => {
  it('手抬起来之后不同步创建：等这一帧画完才创建并 resume', () => {
    // 浏览器进程里第一次创建音频上下文可能要几百毫秒，而且是同步的。
    // 放在手势回调里，第一颗子就得等它；所以挪到「这一帧画完之后」。
    // 只 create 不 resume 等于白造一个挂起的 AudioContext，两件事必须一起做。
    const fake = createFakeContext('suspended')
    const factory = vi.fn(() => fake.context)
    const manual = manualTiming()
    const sound = createStoneSound(factory, manual.timing)
    const target = new EventTarget()

    sound.arm(target)
    target.dispatchEvent(new Event('pointerup'))

    expect(factory).not.toHaveBeenCalled()

    manual.paint()

    expect(factory).toHaveBeenCalledTimes(1)
    expect(fake.resume).toHaveBeenCalledTimes(1)
  })

  it('按下去的那一刻什么都不做：click 还在后面，不能让它等', () => {
    const factory = vi.fn(() => createFakeContext().context)
    const manual = manualTiming()
    const sound = createStoneSound(factory, manual.timing)
    const target = new EventTarget()

    sound.arm(target)
    target.dispatchEvent(new Event('pointerdown'))

    expect(manual.hasPending()).toBe(false)
    expect(factory).not.toHaveBeenCalled()
  })

  it('键盘落子同样预热', () => {
    const factory = vi.fn(() => createFakeContext().context)
    const manual = manualTiming()
    const sound = createStoneSound(factory, manual.timing)
    const target = new EventTarget()

    sound.arm(target)
    target.dispatchEvent(new Event('keydown'))
    manual.paint()

    expect(factory).toHaveBeenCalledTimes(1)
  })

  it('重复手势只预热一次', () => {
    const fake = createFakeContext('suspended')
    const factory = vi.fn(() => fake.context)
    const manual = manualTiming()
    const sound = createStoneSound(factory, manual.timing)
    const target = new EventTarget()

    sound.arm(target)
    target.dispatchEvent(new Event('pointerup'))
    target.dispatchEvent(new Event('keydown'))
    manual.paint()
    target.dispatchEvent(new Event('pointerup'))
    manual.paint()

    expect(factory).toHaveBeenCalledTimes(1)
    expect(fake.resume).toHaveBeenCalledTimes(1)
  })

  it('预热排着的时候落子：不创建上下文，这一声记下来，画完之后补上', () => {
    const fake = createFakeContext()
    const factory = vi.fn(() => fake.context)
    const manual = manualTiming()
    const sound = createStoneSound(factory, manual.timing)
    const target = new EventTarget()

    sound.arm(target)
    target.dispatchEvent(new Event('pointerup'))
    sound.play(BLACK)

    expect(factory).not.toHaveBeenCalled()
    expect(fake.nodes.oscillator.start).not.toHaveBeenCalled()

    manual.advance(40)
    manual.paint()

    expect(fake.nodes.oscillator.start).toHaveBeenCalledTimes(1)
  })

  it('终局那一手有两声（落子与胜负），两声都补上', () => {
    const fake = createFakeContext()
    const manual = manualTiming()
    const sound = createStoneSound(() => fake.context, manual.timing)
    const target = new EventTarget()

    sound.arm(target)
    target.dispatchEvent(new Event('pointerup'))
    sound.play(BLACK)
    sound.win()
    manual.paint()

    expect(fake.nodes.oscillator.start).toHaveBeenCalledTimes(2)
  })

  it('等得太久的那一声不补：棋子早就落定了，迟到的「嗒」只会让人以为又落了一手', () => {
    const fake = createFakeContext()
    const manual = manualTiming()
    const sound = createStoneSound(() => fake.context, manual.timing)
    const target = new EventTarget()

    sound.arm(target)
    target.dispatchEvent(new Event('pointerup'))
    sound.play(BLACK)
    manual.advance(251)
    manual.paint()

    expect(fake.nodes.oscillator.start).not.toHaveBeenCalled()
  })

  it('清理函数解绑之后，手势不再预热；已经排上的也取消', () => {
    const factory = vi.fn(() => createFakeContext().context)
    const manual = manualTiming()
    const sound = createStoneSound(factory, manual.timing)
    const target = new EventTarget()

    const off = sound.arm(target)
    target.dispatchEvent(new Event('pointerup'))
    off()
    manual.paint()
    target.dispatchEvent(new Event('pointerup'))
    manual.paint()

    expect(manual.cancelled).toHaveBeenCalledTimes(1)
    expect(factory).not.toHaveBeenCalled()
  })

  it('dispose 取消排着的预热，也丢掉记下的那一声', () => {
    const fake = createFakeContext()
    const factory = vi.fn(() => fake.context)
    const manual = manualTiming()
    const sound = createStoneSound(factory, manual.timing)
    const target = new EventTarget()

    sound.arm(target)
    target.dispatchEvent(new Event('pointerup'))
    sound.play(BLACK)
    sound.dispose()
    manual.paint()

    expect(factory).not.toHaveBeenCalled()
    expect(fake.nodes.oscillator.start).not.toHaveBeenCalled()
  })

  it('环境不支持 WebAudio 时预热不抛错', () => {
    const manual = manualTiming()
    const sound = createStoneSound(() => null, manual.timing)
    const target = new EventTarget()

    sound.arm(target)
    target.dispatchEvent(new Event('pointerup'))
    sound.play(BLACK)
    expect(() => manual.paint()).not.toThrow()
  })

  it('创建上下文抛错或上下文状态变成 closed 时安全降级或重建，不拖垮主流程', () => {
    const broken = createStoneSound(() => {
      throw new Error('NotAllowed')
    })
    expect(() => broken.play(BLACK)).not.toThrow()

    let call = 0
    const first = createFakeContext('running')
    const second = createFakeContext('running')
    const factory = vi.fn(() => (++call === 1 ? first.context : second.context))
    const sound = createStoneSound(factory)

    sound.play(BLACK)
    ;(first.context as { state: AudioContextState }).state = 'closed'
    sound.play(WHITE)

    expect(factory).toHaveBeenCalledTimes(2)
  })
})
