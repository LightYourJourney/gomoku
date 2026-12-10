import type { Player } from '../core/types'

export interface StoneSound {
  play(player: Player): void
  /** 胜局音：短促的上行。 */
  win(): void
  /** 败局音：短促的下行。 */
  lose(): void
  /**
   * 首次手势之后预热音频上下文，返回解绑函数。
   *
   * 浏览器不允许在用户手势之前启动音频，所以上下文只能等第一次手势之后创建。
   * **必须连 `resume()` 一起做**：只 create 不 resume 等于白造一个挂起的上下文，
   * 往后每次发声都还得自己 resume，而那时手势已经过去了——预热就是无效的。
   *
   * **不在手势回调里同步创建**：浏览器进程里第一次 `new AudioContext()` 是同步的，
   * 冷的时候要几百毫秒（实测 200–1000ms），放在回调里第一颗子就得等它画出来。
   * 所以等手抬起来（`pointerup`，`click` 紧跟其后）、这一帧画完，再创建；
   * 这中间要响的声音先记下，就绪后补上。
   */
  arm(target: EventTarget): () => void
  dispose(): void
}

/** 可注入的时序：测试自己决定「这一帧什么时候画完」与「现在几点」。 */
export interface SoundTiming {
  /** 这一帧画完之后执行，返回取消函数 */
  afterPaint(run: () => void): () => void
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

const DEFAULT_TIMING: SoundTiming = { afterPaint, now: () => performance.now() }

/** 记下的声音最多等这么久。再晚，棋子早已落定，迟到的一声只会像又落了一手 */
const LATE_SOUND_MS = 250
/** 一手最多两声：落子，加上终局时的胜负音 */
const QUEUE_SIZE = 2

type Sweep = Parameters<typeof sweep>[1]

function defaultAudioContext(): AudioContext | null {
  const Ctor = (globalThis as { AudioContext?: new () => AudioContext }).AudioContext
  return Ctor === undefined ? null : new Ctor()
}

/** 一次短促的扫频：起始频率滑向终止频率，配一条极短的包络。 */
function sweep(
  ctx: AudioContext,
  options: { from: number; to: number; seconds: number; peak: number },
): void {
  try {
    const now = ctx.currentTime

    const oscillator = ctx.createOscillator()
    oscillator.type = 'sine'
    oscillator.frequency.setValueAtTime(options.from, now)
    oscillator.frequency.exponentialRampToValueAtTime(options.to, now + options.seconds)

    const gain = ctx.createGain()
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.exponentialRampToValueAtTime(options.peak, now + 0.004)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + options.seconds + 0.04)

    oscillator.connect(gain)
    gain.connect(ctx.destination)
    oscillator.start(now)
    oscillator.stop(now + options.seconds + 0.06)
  } catch {
    // WebAudio 状态切换或参数被平台限制时静默降级，不影响落子交互。
  }
}

/**
 * 音效用 WebAudio 实时合成，不引入任何音频文件：
 * 一段快速下滑的正弦加上极短的包络，听起来就是棋子磕在木盘上的「嗒」。
 * 黑子略低沉、白子略清脆，闭着眼也能听出是谁落的。
 */
export function createStoneSound(
  createContext: () => AudioContext | null = defaultAudioContext,
  timing: SoundTiming = DEFAULT_TIMING,
): StoneSound {
  let context: AudioContext | null | undefined
  /** 预热已经排上、还没执行时的取消函数 */
  let cancelWarm: (() => void) | null = null
  let queue: { options: Sweep; at: number }[] = []

  function ensureContext(): AudioContext | null {
    if (context !== undefined && context !== null && context.state === 'closed') {
      context = undefined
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

  /** 拿到一个能发声的上下文；拿不到就返回 null（静默降级）。 */
  function ready(): AudioContext | null {
    const ctx = ensureContext()
    if (ctx === null) return null

    if (ctx.state === 'suspended') {
      resumeSafely(ctx)
    }
    return ctx
  }

  function emit(options: Sweep): void {
    // 预热排着：上下文马上就有，别在这一下同步去造（那正是要躲开的卡顿）
    if (cancelWarm !== null) {
      if (queue.length < QUEUE_SIZE) queue.push({ options, at: timing.now() })
      return
    }

    const ctx = ready()
    if (ctx !== null) sweep(ctx, options)
  }

  function warm(): void {
    cancelWarm = null
    const waiting = queue
    queue = []

    // 对已经在跑的上下文 resume() 是空操作，所以这里不判 state
    const ctx = ensureContext()
    if (ctx === null) return
    resumeSafely(ctx)

    const deadline = timing.now() - LATE_SOUND_MS
    for (const item of waiting) {
      if (item.at >= deadline) sweep(ctx, item.options)
    }
  }

  function cancelPending(): void {
    cancelWarm?.()
    cancelWarm = null
    queue = []
  }

  return {
    play(player) {
      emit({ from: player === 1 ? 320 : 400, to: 90, seconds: 0.09, peak: 0.25 })
    },

    win() {
      // 上行五度，比落子音长一些，是句号不是标点
      emit({ from: 523, to: 784, seconds: 0.16, peak: 0.2 })
    },

    lose() {
      emit({ from: 392, to: 196, seconds: 0.22, peak: 0.18 })
    },

    arm(target) {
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
        if (context === undefined && cancelWarm === null) cancelWarm = timing.afterPaint(warm)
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
