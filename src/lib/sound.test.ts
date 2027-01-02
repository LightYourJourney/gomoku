import { describe, expect, it, vi } from 'vitest'
import { BLACK, WHITE } from '../core/types'
import { WIN_RING_START_MS, WIN_RING_STEP_MS } from './motion'
import { createStoneSound } from './sound'

/** 放出去的一下敲击：多久之后响、快慢（音高）、轻重、用的是哪份波形。 */
interface Played {
  at: number
  rate: number
  gain: number
  buffer: unknown
}

const CONTEXT_TIME = 1

function createFakeContext(state: AudioContextState = 'running') {
  const played: Played[] = []
  // 与浏览器一样：resume() 之后要过一会儿才真的跑起来
  const resume = vi.fn(() =>
    Promise.resolve().then(() => {
      context.state = 'running'
    }),
  )
  const close = vi.fn(() => Promise.resolve())
  const destination = {}

  const context = {
    state,
    sampleRate: 8000,
    currentTime: CONTEXT_TIME,
    destination,
    createBuffer: (_channels: number, length: number) => ({ length, copyToChannel: vi.fn() }),
    createBufferSource: () => {
      const source = {
        buffer: null as unknown,
        playbackRate: { value: 1 },
        output: null as { gain: { value: number }; reachesOutput: boolean } | null,
        connect(node: { gain: { value: number }; reachesOutput: boolean }) {
          source.output = node
          return node
        },
        start(at: number) {
          // 没接到输出的敲击听不见，不算放出去
          if (source.output?.reachesOutput !== true) return
          played.push({
            at: at - CONTEXT_TIME,
            rate: source.playbackRate.value,
            gain: source.output.gain.value,
            buffer: source.buffer,
          })
        },
      }
      return source
    },
    createGain: () => {
      const node = {
        gain: { value: 1 },
        reachesOutput: false,
        connect(target: unknown) {
          node.reachesOutput = target === destination
          return target
        },
      }
      return node
    },
    resume,
    close,
  }

  return {
    context: context as unknown as AudioContext,
    played,
    resume,
    close,
    become: (next: AudioContextState) => void (context.state = next),
  }
}

/** 等 resume() 那串微任务跑完 */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

/** 手动的「画完之后」与「闲下来」：测试自己决定它们什么时候到。 */
function manualTiming() {
  const slots = { paint: null as (() => void) | null, idle: null as (() => void) | null }
  let clock = 0
  const cancelled = { paint: 0, idle: 0 }
  const schedule = (slot: 'paint' | 'idle') => (run: () => void) => {
    slots[slot] = run
    return () => {
      slots[slot] = null
      cancelled[slot] += 1
    }
  }
  const fire = (slot: 'paint' | 'idle') => () => {
    const run = slots[slot]
    slots[slot] = null
    run?.()
  }
  return {
    timing: { afterPaint: schedule('paint'), whenIdle: schedule('idle'), now: () => clock },
    /** 这一帧画完了 */
    paint: fire('paint'),
    /** 页面闲下来了 */
    idle: fire('idle'),
    advance(ms: number) {
      clock += ms
    },
    hasPending: (slot: 'paint' | 'idle') => slots[slot] !== null,
    cancelled,
  }
}

const gesture = (target: EventTarget, type = 'pointerup') => target.dispatchEvent(new Event(type))

describe('createStoneSound', () => {
  it('环境不支持 WebAudio 时静默降级，不抛错', () => {
    const sound = createStoneSound(() => null)

    expect(() => {
      sound.play(BLACK)
      sound.win()
      sound.lose()
    }).not.toThrow()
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
    gesture(target)
    manual.paint()
    sound.play(BLACK)
    sound.dispose()

    expect(resumeCatch).toHaveBeenCalled()
    expect(closeCatch).toHaveBeenCalled()
    await new Promise((resolve) => setTimeout(resolve, 0))
  })

  it('落一颗子敲一下：立刻响，接到输出', () => {
    const fake = createFakeContext()
    createStoneSound(() => fake.context).play(BLACK)

    expect(fake.played).toHaveLength(1)
    expect(fake.played[0]!.at).toBe(0)
  })

  it('黑子比白子低一点', () => {
    const fake = createFakeContext()
    const sound = createStoneSound(() => fake.context)

    sound.play(BLACK)
    sound.play(WHITE)

    expect(fake.played[0]!.rate).toBeLessThan(fake.played[1]!.rate)
  })

  it('连着落子轮着用几份波形，不会一模一样地重复', () => {
    const fake = createFakeContext()
    const sound = createStoneSound(() => fake.context)

    for (let i = 0; i < 4; i++) sound.play(BLACK)

    expect(new Set(fake.played.map((p) => p.buffer)).size).toBe(4)
  })

  it('上下文没在跑就先恢复它：挂起、以及 iOS 切到后台之后的「被打断」', () => {
    for (const state of ['suspended', 'interrupted'] as AudioContextState[]) {
      const fake = createFakeContext(state)
      createStoneSound(() => fake.context).play(BLACK)

      expect(fake.resume, state).toHaveBeenCalled()
    }
  })

  it('只创建一次音频上下文', () => {
    const factory = vi.fn(() => createFakeContext().context)
    const sound = createStoneSound(factory)

    sound.play(BLACK)
    sound.play(WHITE)
    sound.play(BLACK)

    expect(factory).toHaveBeenCalledTimes(1)
  })

  it.each(['win', 'lose'] as const)('%s：轻敲五下，和五个圈同一拍', (kind) => {
    const fake = createFakeContext()
    createStoneSound(() => fake.context)[kind]()

    expect(fake.played).toHaveLength(5)
    fake.played.forEach((p, i) => {
      // 圈从 WIN_RING_START_MS 起、每 WIN_RING_STEP_MS 一个；声音跟在它后面一点点，不许超前
      const ring = (WIN_RING_START_MS + i * WIN_RING_STEP_MS) / 1000
      expect(p.at).toBeGreaterThanOrEqual(ring)
      expect(p.at - ring).toBeLessThan(0.03)
    })
  })

  it('赢了一下比一下高，输了一下比一下低；都比落子轻', () => {
    const won = createFakeContext()
    createStoneSound(() => won.context).win()
    const lost = createFakeContext()
    createStoneSound(() => lost.context).lose()
    const stone = createFakeContext()
    createStoneSound(() => stone.context).play(BLACK)

    for (let i = 1; i < 5; i++) {
      expect(won.played[i]!.rate).toBeGreaterThan(won.played[i - 1]!.rate)
      expect(lost.played[i]!.rate).toBeLessThan(lost.played[i - 1]!.rate)
    }
    for (const p of [...won.played, ...lost.played]) expect(p.gain).toBeLessThan(stone.played[0]!.gain)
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
    expect(second.played).toHaveLength(1)
  })
})

/*
 * 浏览器第一次创建音频上下文是同步的，要上百毫秒。它落在第一颗子的落下动画里，画面就顿一下；
 * 所以趁页面闲着先建好（没有手势，处于挂起状态），第一次手势只需要 resume，那一下不到 1 毫秒。
 */
describe('arm —— 闲下来先建好，第一次手势只恢复', () => {
  it('页面闲下来就创建，这时还没有手势，不恢复', () => {
    const fake = createFakeContext('suspended')
    const factory = vi.fn(() => fake.context)
    const manual = manualTiming()
    const sound = createStoneSound(factory, manual.timing)

    sound.arm(new EventTarget())
    expect(factory).not.toHaveBeenCalled()
    manual.idle()

    expect(factory).toHaveBeenCalledTimes(1)
    expect(fake.resume).not.toHaveBeenCalled()
  })

  it('建好之后的第一次手势：当场恢复，不再创建，也不用等画完', async () => {
    const fake = createFakeContext('suspended')
    const factory = vi.fn(() => fake.context)
    const manual = manualTiming()
    const sound = createStoneSound(factory, manual.timing)
    const target = new EventTarget()

    sound.arm(target)
    manual.idle()
    gesture(target)

    expect(fake.resume).toHaveBeenCalledTimes(1)
    expect(manual.hasPending('paint')).toBe(false)

    sound.play(BLACK)
    await settle()
    expect(factory).toHaveBeenCalledTimes(1)
    expect(fake.played).toHaveLength(1)
  })

  /* iOS 切到后台再回来：AI 在后台落的那一声，不能攒到你下一手一起响 */
  it('中途被打断：恢复得太晚，那一声就不响；恢复得快，恢复了才响', async () => {
    const fake = createFakeContext('running')
    const manual = manualTiming()
    const sound = createStoneSound(() => fake.context, manual.timing)
    const target = new EventTarget()
    sound.arm(target)
    manual.idle()
    gesture(target)
    await settle()
    fake.become('interrupted' as AudioContextState)

    for (const [waited, heard] of [[251, 0], [250, 1]] as const) {
      let back = (): void => {}
      fake.resume.mockReturnValueOnce(new Promise((resolve) => (back = resolve)))
      sound.play(WHITE)
      await settle()
      expect(fake.played).toHaveLength(0)
      manual.advance(waited)
      back()
      await settle()
      expect(fake.played, `等了 ${waited}ms`).toHaveLength(heard)
    }
  })

  /* 刷新时正好轮到 AI：它那一手落下时页面上还没有手势，浏览器不让出声。 */
  it('还没有过手势就落的子不响，也不攒到第一次手势再响；也不为它同步创建上下文', async () => {
    const fake = createFakeContext('suspended')
    const factory = vi.fn(() => fake.context)
    const manual = manualTiming()
    const sound = createStoneSound(factory, manual.timing)
    const target = new EventTarget()

    sound.arm(target)
    sound.play(BLACK)
    expect(factory).not.toHaveBeenCalled()
    manual.idle()
    sound.play(BLACK)
    gesture(target)
    await settle()
    expect(fake.played).toHaveLength(0)

    sound.play(WHITE)
    await settle()
    expect(fake.played).toHaveLength(1)
  })

  it('页面上早有过手势、上下文一建好就在跑：不必再等一次手势', () => {
    const fake = createFakeContext('running')
    const manual = manualTiming()
    const sound = createStoneSound(() => fake.context, manual.timing)

    sound.arm(new EventTarget())
    manual.idle()
    sound.play(BLACK)

    expect(fake.played).toHaveLength(1)
  })

  it('手势之后页面才闲下来：不重复创建', () => {
    const factory = vi.fn(() => createFakeContext().context)
    const manual = manualTiming()
    const sound = createStoneSound(factory, manual.timing)
    const target = new EventTarget()

    sound.arm(target)
    gesture(target)
    manual.paint()
    manual.idle()

    expect(factory).toHaveBeenCalledTimes(1)
  })

  it('解绑之后闲下来也不创建', () => {
    const factory = vi.fn(() => createFakeContext().context)
    const manual = manualTiming()
    const off = createStoneSound(factory, manual.timing).arm(new EventTarget())

    off()
    manual.idle()

    expect(manual.cancelled.idle).toBe(1)
    expect(factory).not.toHaveBeenCalled()
  })

  it('环境不支持 WebAudio 时，闲下来与第一次手势都不抛错', () => {
    const manual = manualTiming()
    const sound = createStoneSound(() => null, manual.timing)
    const target = new EventTarget()

    sound.arm(target)
    expect(() => {
      manual.idle()
      gesture(target)
      manual.paint()
      sound.play(BLACK)
    }).not.toThrow()
  })
})

describe('arm —— 手势来得比空闲还早', () => {
  it('手抬起来之后不同步创建：等这一帧画完才创建并 resume', () => {
    // 放在手势回调里创建，第一颗子就得等它；所以挪到「这一帧画完之后」。
    // 只 create 不 resume 等于白造一个挂起的 AudioContext，两件事必须一起做。
    const fake = createFakeContext('suspended')
    const factory = vi.fn(() => fake.context)
    const manual = manualTiming()
    const sound = createStoneSound(factory, manual.timing)
    const target = new EventTarget()

    sound.arm(target)
    gesture(target)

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
    gesture(target, 'pointerdown')

    expect(manual.hasPending('paint')).toBe(false)
    expect(factory).not.toHaveBeenCalled()
  })

  it('键盘落子同样预热', () => {
    const factory = vi.fn(() => createFakeContext().context)
    const manual = manualTiming()
    const sound = createStoneSound(factory, manual.timing)
    const target = new EventTarget()

    sound.arm(target)
    gesture(target, 'keydown')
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
    gesture(target)
    gesture(target, 'keydown')
    manual.paint()
    gesture(target)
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
    gesture(target)
    sound.play(BLACK)

    expect(factory).not.toHaveBeenCalled()
    expect(fake.played).toHaveLength(0)

    manual.advance(40)
    manual.paint()

    expect(fake.played).toHaveLength(1)
  })

  it('终局那一手有两声（落子与五下），两声都补上', () => {
    const fake = createFakeContext()
    const manual = manualTiming()
    const sound = createStoneSound(() => fake.context, manual.timing)
    const target = new EventTarget()

    sound.arm(target)
    gesture(target)
    sound.play(BLACK)
    sound.win()
    manual.paint()

    expect(fake.played).toHaveLength(1 + 5)
  })

  it('等得太久的那一声不补：棋子早就落定了，迟到的「嗒」只会让人以为又落了一手', () => {
    const fake = createFakeContext()
    const manual = manualTiming()
    const sound = createStoneSound(() => fake.context, manual.timing)
    const target = new EventTarget()

    sound.arm(target)
    gesture(target)
    sound.play(BLACK)
    manual.advance(251)
    manual.paint()

    expect(fake.played).toHaveLength(0)
  })

  it('清理函数解绑之后，手势不再预热；已经排上的也取消', () => {
    const factory = vi.fn(() => createFakeContext().context)
    const manual = manualTiming()
    const sound = createStoneSound(factory, manual.timing)
    const target = new EventTarget()

    const off = sound.arm(target)
    gesture(target)
    off()
    manual.paint()
    gesture(target)
    manual.paint()

    expect(manual.cancelled.paint).toBe(1)
    expect(factory).not.toHaveBeenCalled()
  })

  it('dispose 取消排着的预热，也丢掉记下的那一声', () => {
    const fake = createFakeContext()
    const factory = vi.fn(() => fake.context)
    const manual = manualTiming()
    const sound = createStoneSound(factory, manual.timing)
    const target = new EventTarget()

    sound.arm(target)
    gesture(target)
    sound.play(BLACK)
    sound.dispose()
    manual.paint()
    manual.idle()

    expect(factory).not.toHaveBeenCalled()
    expect(fake.played).toHaveLength(0)
  })
})
