/**
 * 石子敲木盘的一声，现算波形，不用任何录音。
 *
 * 敲一下木头听到的是两样东西：极短的碰撞声，和木板自己的几个固有频率各自很快地衰减。
 * 紧跟着还有一次很轻的回弹。数值来自 2027-01-02 试听时所有者选定的「榧木厚盘」。
 */

/** 木板的固有频率：`[频率（Hz）, 响度, 衰减时间（秒）]`。越高的频率散得越快。 */
const MODES = [
  [212, 0.4, 0.055],
  [436, 0.44, 0.04],
  [772, 0.5, 0.03],
  [1255, 0.54, 0.021],
  [1990, 0.5, 0.0145],
  [3180, 0.4, 0.0092],
  [4760, 0.26, 0.0056],
] as const

/** 一共几份。每份的频率与轻重略有出入，轮着用，连着落子才不像同一段录音。 */
export const KNOCK_COUNT = 4

const SECONDS = 0.42
/** 碰到木头到全响：0.35 毫秒。从 0 直接跳到全响会多出一声「啪」 */
const ATTACK_SECONDS = 0.00035
const TAP_LOUDNESS = 0.88
const TAP_DECAY_SECONDS = 0.0013
const REBOUND_SECONDS = 0.01
const REBOUND_LOUDNESS = 0.34
/** 几份的峰值都落在 0.5–0.6 */
const LEVEL = 0.35

/** 固定种子的伪随机：同一份每次算出来都一样，截图、测试与试听才对得上。 */
function createRandom(seed: number): () => number {
  let state = seed * 9301 + 49297
  return () => (state = (state * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
}

/** 第 `index` 份（从 0 起）在这个采样率下的波形。 */
export function renderKnock(index: number, sampleRate: number): Float32Array<ArrayBuffer> {
  const wave = new Float32Array(Math.round(sampleRate * SECONDS))
  const random = createRandom(index + 1)
  strike(wave, sampleRate, 0, 1, random)
  strike(wave, sampleRate, REBOUND_SECONDS * (0.85 + random() * 0.3), REBOUND_LOUDNESS, random)
  return wave
}

function strike(wave: Float32Array, sampleRate: number, at: number, loudness: number, random: () => number): void {
  const start = Math.round(at * sampleRate)
  const level = loudness * LEVEL

  for (const [hz, loud, decay] of MODES) {
    const angle = (2 * Math.PI * hz * (1 + (random() - 0.5) * 0.035)) / sampleRate
    const amplitude = loud * (1 + (random() - 0.5) * 0.3) * level
    const phase = random() * 0.6
    /*
     * 衰减的正弦用「每步转一个角度、缩一点」来推，不逐点算 sin 与 exp：
     * 四份合计四十多万个点，逐点算在慢的手机上要占主线程近百毫秒。
     */
    const shrink = Math.exp(-1 / (decay * sampleRate))
    const cos = shrink * Math.cos(angle)
    const sin = shrink * Math.sin(angle)
    let re = amplitude * Math.cos(phase)
    let im = amplitude * Math.sin(phase)
    const end = Math.min(wave.length, start + Math.round(decay * 7 * sampleRate))
    for (let i = start; i < end; i++) {
      wave[i]! += im * Math.min(1, (i - start) / (ATTACK_SECONDS * sampleRate))
      const next = re * cos - im * sin
      im = re * sin + im * cos
      re = next
    }
  }

  // 碰撞：一小撮只留高频的噪声，一毫秒多一点就没了
  let low = 0
  const end = Math.min(wave.length, start + Math.round(0.02 * sampleRate))
  for (let i = start; i < end; i++) {
    const step = 0.55 * (random() * 2 - 1 - low)
    low += step
    wave[i]! += TAP_LOUDNESS * level * step * Math.exp(-(i - start) / (TAP_DECAY_SECONDS * sampleRate))
  }
}
