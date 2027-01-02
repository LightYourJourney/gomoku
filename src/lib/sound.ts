import type { Player } from '../core/types'
import { KNOCK_COUNT, renderKnock } from './knock'
import { WIN_RING_START_MS, WIN_RING_STEP_MS } from './motion'

export interface StoneSound {
  play(player: Player): void
  /** 连成五子、你赢了：跟着五个圈轻敲五下，一下比一下高。 */
  win(): void
  /** 连成五子、你输了：同样五下，一下比一下低。 */
  lose(): void
  /**
   * 预热音频上下文，返回解绑函数。
   *
   * 浏览器进程里第一次 `new AudioContext()` 是**同步的**，冷的时候要一两百毫秒到一秒。
   * 放在第一次手势里，第一颗子得等它；放在第一颗子画完之后，它正好卡住那颗子的落下动画。
   * 所以页面一闲下来就先建好（这时没有手势，上下文是挂起的），波形也在这时算好；
   * 第一次手势只 `resume()`，那一下不到 1 毫秒，还留在手势的调用栈里（Safari 要求这样）。
   *
   * 手势来得比空闲还早时：等手抬起来（`pointerup`，`click` 紧跟其后）、这一帧画完，再创建并 resume；
   * 这中间要响的声音先记下，就绪后补上。
   */
  arm(target: EventTarget): () => void
  dispose(): void
}

/** 可注入的时序：测试自己决定「这一帧什么时候画完」与「现在几点」。 */
export interface SoundTiming {
  /** 这一帧画完之后执行，返回取消函数 */
  afterPaint(run: () => void): () => void
  /** 页面闲下来时执行，返回取消函数 */
  whenIdle(run: () => void): () => void
  now(): number
}

/** rAF 的回调跑在绘制之前；从里面再排一个宏任务，才是真的「画完之后」 */
function afterPaint(run: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  const frame = requestAnimationFrame(() => {
    timer = setTimeout(run, 0)
  })
  return () => {
    cancelAnimationFrame(frame)
    clearTimeout(timer)
  }
}

/** Safari 没有 `requestIdleCallback`：退回一个够晚的定时器，那时首屏早画完了 */
function whenIdle(run: () => void): () => void {
  if (typeof requestIdleCallback !== 'function') {
    const timer = setTimeout(run, 1000)
    return () => clearTimeout(timer)
  }
  const handle = requestIdleCallback(run)
  return () => cancelIdleCallback(handle)
}

const DEFAULT_TIMING: SoundTiming = { afterPaint, whenIdle, now: () => performance.now() }

/** 一声最多等这么久（等画完、等上下文恢复）。再晚，棋子早已落定，迟到的一声只会像又落了一手 */
const LATE_SOUND_MS = 250
/** 一手最多两声：落子，加上连成五子的那五下 */
const QUEUE_SIZE = 2

/** 敲一下：多久之后（秒）、快慢（也就是音高）、轻重、用第几份波形。 */
interface Knock {
  readonly delay: number
  readonly rate: number
  readonly gain: number
  readonly wave: number
}

/** 一次要响的声音，以及它本该响的时刻。 */
interface Waiting {
  readonly knocks: readonly Knock[]
  readonly at: number
}

/** 五下的音高与轻重。轻的起头、重的收尾；都比落子轻，是陪着圈走的，不是又落了五颗子 */
const FIVE_RISING = [1, 1.06, 1.125, 1.19, 1.335]
const FIVE_FALLING = [1, 0.944, 0.89, 0.84, 0.75]
const FIVE_GAINS = [0.3, 0.34, 0.38, 0.44, 0.56]
/** 声音跟在圈后面一点点：先看见、再听见才像是它发出来的 */
const FIVE_LAG_MS = 20

function five(rates: readonly number[]): readonly Knock[] {
  return rates.map((rate, i) => ({
    delay: (WIN_RING_START_MS + i * WIN_RING_STEP_MS + FIVE_LAG_MS) / 1000,
    rate,
    gain: FIVE_GAINS[i]!,
    wave: i % KNOCK_COUNT,
  }))
}

function defaultAudioContext(): AudioContext | null {
  const Ctor = (globalThis as { AudioContext?: new () => AudioContext }).AudioContext
  return Ctor === undefined ? null : new Ctor()
}

/**
 * 落子声：石子敲木盘的一声，波形现算（`knock.ts`），不引入任何音频文件。
 * 黑子略低沉、白子略清脆，闭着眼也能听出是谁落的。
 */
export function createStoneSound(
  createContext: () => AudioContext | null = defaultAudioContext,
  timing: SoundTiming = DEFAULT_TIMING,
): StoneSound {
  let context: AudioContext | null | undefined
  /** 挂上了监听、还没等到第一次手势 */
  let silent = false
  /** 等页面闲下来的取消函数 */
  let cancelIdle: (() => void) | null = null
  /** 预热已经排上、还没执行时的取消函数 */
  let cancelWarm: (() => void) | null = null
  let waves: AudioBuffer[] | null = null
  let nextWave = 0
  let queue: Waiting[] = []

  function ensureContext(): AudioContext | null {
    if (context !== undefined && context !== null && context.state === 'closed') {
      context = undefined
      waves = null
    }
    if (context === undefined) {
      try {
        context = createContext()
      } catch {
        context = null
      }
    }
    return context
  }

  /** 浏览器可能在页面卸载时关掉上下文；resume/close 的拒绝只意味着静默降级。 */
  function resumeSafely(ctx: AudioContext): void {
    void ctx.resume().catch(() => {})
  }

  function wavesFor(ctx: AudioContext): readonly AudioBuffer[] {
    waves ??= Array.from({ length: KNOCK_COUNT }, (_, i) => {
      const wave = renderKnock(i, ctx.sampleRate)
      const buffer = ctx.createBuffer(1, wave.length, ctx.sampleRate)
      buffer.copyToChannel(wave, 0)
      return buffer
    })
    return waves
  }

  function strike(ctx: AudioContext, knocks: readonly Knock[]): void {
    try {
      const buffers = wavesFor(ctx)
      for (const knock of knocks) {
        const source = ctx.createBufferSource()
        source.buffer = buffers[knock.wave]!
        source.playbackRate.value = knock.rate
        const gain = ctx.createGain()
        gain.gain.value = knock.gain
        source.connect(gain)
        gain.connect(ctx.destination)
        source.start(ctx.currentTime + knock.delay)
      }
    } catch {
      // WebAudio 状态切换或参数被平台限制时静默降级，不影响落子交互。
    }
  }

  /**
   * 上下文在跑就立刻敲；没在跑（挂起，或 iOS 切到后台之后的 `interrupted`）就先恢复，太晚就不敲了。
   * 不能直接敲在没跑起来的上下文上：那一声会一直攒着，攒到它恢复才响，听着像又落了一手。
   */
  function strikeSoon(ctx: AudioContext, { knocks, at }: Waiting): void {
    const inTime = (): void => {
      if (timing.now() - at <= LATE_SOUND_MS) strike(ctx, knocks)
    }
    if (ctx.state === 'running') inTime()
    else void ctx.resume().then(inTime, () => {})
  }

  function emit(knocks: readonly Knock[]): void {
    // 还没有过手势，浏览器不让出声（刷新时正好轮到 AI 走）：连恢复也别试，Chrome 会在控制台警告
    if (silent && context?.state !== 'running') return
    const waiting = { knocks, at: timing.now() }

    // 预热排着：上下文马上就有，别在这一下同步去造（那正是要躲开的卡顿）
    if (cancelWarm !== null) {
      if (queue.length < QUEUE_SIZE) queue.push(waiting)
      return
    }

    const ctx = ensureContext()
    if (ctx !== null) strikeSoon(ctx, waiting)
  }

  function warm(): void {
    cancelWarm = null
    const waiting = queue
    queue = []

    // 对已经在跑的上下文 resume() 是空操作，所以这里不判 state
    const ctx = ensureContext()
    if (ctx === null) return
    resumeSafely(ctx)
    for (const item of waiting) strikeSoon(ctx, item)
  }

  function cancelPending(): void {
    cancelIdle?.()
    cancelIdle = null
    cancelWarm?.()
    cancelWarm = null
    queue = []
  }

  return {
    play(player) {
      emit([{ delay: 0, rate: player === 1 ? 0.98 : 1.02, gain: 0.92, wave: nextWave }])
      nextWave = (nextWave + 1) % KNOCK_COUNT
    },

    win() {
      emit(five(FIVE_RISING))
    },

    lose() {
      emit(five(FIVE_FALLING))
    },

    arm(target) {
      silent = true
      cancelIdle = timing.whenIdle(() => {
        cancelIdle = null
        const ctx = ensureContext()
        if (ctx !== null) wavesFor(ctx)
      })
      /*
       * `pointerup` 而不是 `pointerdown`：按下与抬起之间隔着人手的 80–120ms，
       * 从按下那一刻排「下一帧」，创建正好撞在 click 前面。
       * 捕获阶段：这一下落的子会在 React 的回调里同步发声，得先于它知道「预热已经排上了」。
       */
      const listening = { capture: true }
      const off = (): void => {
        target.removeEventListener('pointerup', onGesture, listening)
        target.removeEventListener('keydown', onGesture, listening)
      }
      const onGesture = (): void => {
        off()
        silent = false
        if (context === undefined) cancelWarm ??= timing.afterPaint(warm)
        else if (context !== null) resumeSafely(context)
      }

      target.addEventListener('pointerup', onGesture, listening)
      target.addEventListener('keydown', onGesture, listening)
      return () => {
        off()
        cancelPending()
      }
    },

    dispose() {
      cancelPending()
      if (context !== undefined && context !== null) {
        void context.close().catch(() => {})
      }
      context = undefined
    },
  }
}
