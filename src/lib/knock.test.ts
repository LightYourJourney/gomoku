import { describe, expect, it } from 'vitest'
import { KNOCK_COUNT, renderKnock } from './knock'

const RATE = 48_000
const all = (rate = RATE) => Array.from({ length: KNOCK_COUNT }, (_, i) => renderKnock(i, rate))
const peak = (wave: Float32Array, from = 0) => wave.subarray(from).reduce((max, v) => Math.max(max, Math.abs(v)), 0)

/** 这段声音里某个频率有多强（单频的离散傅里叶）。 */
function strengthAt(wave: Float32Array, hz: number): number {
  let re = 0
  let im = 0
  for (let i = 0; i < wave.length; i++) {
    const angle = (2 * Math.PI * hz * i) / RATE
    re += wave[i]! * Math.cos(angle)
    im += wave[i]! * Math.sin(angle)
  }
  return Math.hypot(re, im)
}

describe('石子敲木盘的波形', () => {
  it('四份各不相同：连着落子不会一模一样地「嗒嗒嗒」', () => {
    const waves = all()
    expect(waves).toHaveLength(4)
    for (let i = 1; i < waves.length; i++) expect(waves[i]).not.toEqual(waves[0])
  })

  it('同一份每次算出来都一样', () => {
    expect(renderKnock(2, RATE)).toEqual(renderKnock(2, RATE))
  })

  it.each([48_000, 44_100])('%i Hz 下不削顶，也不会轻得听不见；四份响度相近', (rate) => {
    for (const wave of all(rate)) {
      expect(peak(wave)).toBeGreaterThan(0.4)
      expect(peak(wave)).toBeLessThan(0.7)
    }
  })

  it('一碰就响、很快就静：峰值在头 8 毫秒里，四分之一秒之后不到峰值的百分之一', () => {
    for (const wave of all()) {
      const top = peak(wave)
      expect(peak(wave, RATE * 0.008)).toBeLessThan(top)
      expect(peak(wave, RATE * 0.25)).toBeLessThan(top * 0.01)
    }
  })

  it('听得出木头：板子的固有频率明显强过它们中间的频率', () => {
    // 212、436、772、1255 Hz 是选定的那块厚盘的前四个固有频率；换成一段扫频或白噪声，这里就分不出来
    for (const wave of all()) {
      for (const [mode, between] of [[212, 320], [436, 600], [772, 1000], [1255, 1600]] as const) {
        expect(strengthAt(wave, mode), `${mode} Hz`).toBeGreaterThan(strengthAt(wave, between) * 1.8)
      }
    }
  })
})
