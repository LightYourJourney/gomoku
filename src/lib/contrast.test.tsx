import { render, screen as rtl } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Board } from '../components/board/Board'
import { createBoard } from '../core/board'
import { BLACK } from '../core/types'
import { EMPTY_PROGRESS } from '../persist/progress'
import { useLearnStore } from '../store/learnStore'
// ?raw 由 Vite 提供：src 的 tsconfig 只带 vite/client 类型，读文件用不了 node:fs。
import cssSource from '../index.css?raw'
import { LearnScreen } from '../features/learn/LearnScreen'
import { PuzzleScreen } from '../features/puzzles/PuzzleScreen'
import type { Page } from './routes'
import { useNavigationStore } from '../store/navigationStore'
/**
 * 「从顶栏进入这一页」（原来这里写的是 `view: '…'`）：先回到对战页再进，
 * 展开上次那节的规则（裁定 17）与真实点击走同一条路。
 */
function enter(page: Page): void {
  useNavigationStore.getState().navigate({ page: 'battle' }, { replace: true })
  useNavigationStore.getState().enterPage(page)
}


/**
 * 主题配色的对比度守卫。
 *
 * 两层：
 * 1. **令牌层**（本文件上半）：一组已知会相遇的令牌配对必须过 AA。
 * 2. **用法层**（下半）：把真实页面渲染出来，逐元素沿着 DOM 往上找它实际压在哪个
 *    底色上，再算对比度。
 *
 * 第二层是补上来的：第一层是白名单，**看不见「界面上真实出现了什么组合」**——
 * 「已完成课程卡」的摘要曾经是 `text-faint` 压在 `bg-good-soft` 上（暗色 4.10，
 * 不过 AA），白名单里没有这一对，两套主题又都跑过 Lighthouse 也没抓到
 * （它只审当前系统主题那一套）。用法层直接读页面，这类漏网就无处可藏。
 *
 * 阈值取 WCAG AA 对正文的要求：4.5:1。
 */
const MIN_RATIO = 4.5

const TOKENS = {
  light: ':root',
  dark: '.dark',
} as const

/** 界面上真实出现的「文字色 / 背景色」组合。 */
const PAIRS: ReadonlyArray<readonly [string, string]> = [
  ['--c-fg', '--c-surface'],
  ['--c-fg', '--c-surface-2'],
  ['--c-fg', '--c-bg'],
  // 浮起的键与滑块（次级按钮、分段控件的选中项、状态药丸）
  ['--c-fg', '--c-raised'],
  ['--c-muted', '--c-raised'],
  ['--c-accent', '--c-raised'],
  ['--c-muted', '--c-surface'],
  ['--c-muted', '--c-surface-2'],
  ['--c-muted', '--c-bg'],
  ['--c-faint', '--c-surface'],
  ['--c-faint', '--c-surface-2'],
  ['--c-faint', '--c-bg'],
  ['--c-accent', '--c-surface'],
  ['--c-accent', '--c-accent-soft'],
  ['--c-accent', '--c-bg'],
  ['--c-accent-fg', '--c-accent'],
  ['--c-accent-fg', '--c-good'],
  ['--c-bg', '--c-fg'],
  ['--c-danger', '--c-danger-soft'],
  ['--c-danger', '--c-surface'],
  ['--c-good', '--c-good-soft'],
  ['--c-good', '--c-surface'],
  ['--c-warn', '--c-warn-soft'],
  ['--c-warn', '--c-surface'],
]

/**
 * 某个选择器名下的全部变量声明（值原样，不挑写法）。
 *
 * 一个选择器的变量可以分在几条规则里，规则也可以是选择器列表——棋盘那一组颜色就写在
 * `:root, :root[data-board='kaya'] { … }` 里（主题与同名材质共用一份值），不在 `:root { … }` 那一大块里。
 * 所以按规则扫：凡是选择器列表里**逐字包含**这个选择器的规则，声明都算它的；后写的盖先写的。
 * 一条都没找到就抛错——守卫不能在选择器写错时空转。
 */
function declarations(selector: string): Map<string, string> {
  const found = new Map<string, string>()
  let matched = false
  // 去掉注释再扫：注释里有花括号与分号。`[^{}]` 让它只认最内层的规则，at 规则的外壳自然被跳过
  for (const rule of cssSource.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    // 选择器前面可能还粘着一句不带花括号的 at 规则（`@custom-variant …;`），只取最后一个分号之后的部分
    const selectors = rule[1]!.split(';').pop()!.split(',').map((part) => part.trim())
    if (!selectors.includes(selector)) continue
    matched = true
    for (const declaration of rule[2]!.matchAll(/(--[\w-]+):\s*([^;]+);/g)) {
      found.set(declaration[1]!, declaration[2]!.trim().replace(/\s+/g, ' '))
    }
  }
  if (!matched) throw new Error(`index.css 里找不到 ${selector} 的规则`)
  return found
}

/** 某个选择器名下写成十六进制的颜色变量。 */
function readTokens(selector: string): Map<string, string> {
  const tokens = new Map<string, string>()
  for (const [name, value] of declarations(selector)) {
    if (/^#[0-9a-fA-F]{3,8}$/.test(value)) tokens.set(name, value)
  }
  return tokens
}

function channel(value: number): number {
  const c = value / 255
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

function luminance(hex: string): number {
  const h = hex.replace('#', '')
  const full = h.length === 3 ? [...h].map((c) => c + c).join('') : h
  const [r, g, b] = [0, 2, 4].map((i) => channel(Number.parseInt(full.slice(i, i + 2), 16)))
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi! + 0.05) / (lo! + 0.05)
}

/** sRGB → CIE Lab（D65）。 */
function lab(hex: string): [number, number, number] {
  const h = hex.replace('#', '')
  const full = h.length === 3 ? [...h].map((c) => c + c).join('') : h
  const [r, g, b] = [0, 2, 4].map((i) => Number.parseInt(full.slice(i, i + 2), 16) / 255) as [
    number,
    number,
    number,
  ]
  const lin = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  const [R, G, B] = [lin(r), lin(g), lin(b)]
  const x = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047
  const y = R * 0.2126 + G * 0.7152 + B * 0.0722
  const z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883
  const f = (t: number): number => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)
  const [fx, fy, fz] = [f(x), f(y), f(z)]
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)]
}

describe.each(Object.entries(TOKENS))('%s 主题的对比度', (_name, selector) => {
  const tokens = readTokens(selector)

  it('变量齐全——少一个就说明这份守卫在自欺', () => {
    for (const [fg, bg] of PAIRS) {
      expect(tokens.has(fg), `${selector} 里没有 ${fg}`).toBe(true)
      expect(tokens.has(bg), `${selector} 里没有 ${bg}`).toBe(true)
    }
  })

  it.each(PAIRS)('%s 压在 %s 上不低于 4.5:1', (fg, bg) => {
    const ratio = contrast(tokens.get(fg)!, tokens.get(bg)!)
    // 不取整：WCAG 的 4.5:1 是硬阈值，4.495 先 toFixed(2) 会被抬成 4.50 放行。
    expect(ratio, `实测 ${ratio.toFixed(3)}:1`).toBeGreaterThanOrEqual(MIN_RATIO)
  })
})

/**
 * 非文字组件的对比度（WCAG 1.4.11，阈值 3:1）。
 *
 * 焦点环是**唯一的**焦点指示——同一个提交把 gridcell 的 `outline` 关掉了
 * （SVG 里 outline 按用户坐标算，会画出半个棋盘大的框），所以它必须自己达标。
 *
 * 它可能压在四种底色上：木纹的亮端与暗端、黑子、白子。单色环做不到通吃
 * （浅色主题的深色环压在黑子上只有 2.25，暗色主题的浅色环压在白子上只有 2.4），
 * 所以画成一圈主色 + 一圈反色晕；判据是**两者之中至少有一个** ≥3:1。
 */
const RING_BACKGROUNDS = [
  '--c-board-a',
  '--c-board-b',
  '--c-stone-black-b',
  '--c-stone-white-a',
] as const

const MIN_NON_TEXT_RATIO = 3

/** 类名 → CSS 令牌。用法层靠它把「元素上写了什么」翻译成「实际是什么颜色」。 */
const SURFACE_CLASSES: Readonly<Record<string, string>> = {
  'bg-bg': '--c-bg',
  'bg-surface': '--c-surface',
  'bg-surface-2': '--c-surface-2',
  'bg-raised': '--c-raised',
  'bg-good-soft': '--c-good-soft',
  'bg-danger-soft': '--c-danger-soft',
  'bg-accent-soft': '--c-accent-soft',
  'bg-warn-soft': '--c-warn-soft',
  // 实心底（主按钮、完成徽标、结果药丸）
  'bg-accent': '--c-accent',
  'bg-good': '--c-good',
  'bg-fg': '--c-fg',
}

const TEXT_CLASSES: Readonly<Record<string, string>> = {
  'text-accent-fg': '--c-accent-fg',
  'text-bg': '--c-bg',
  'text-fg': '--c-fg',
  'text-muted': '--c-muted',
  'text-faint': '--c-faint',
  'text-accent': '--c-accent',
  'text-danger': '--c-danger',
  'text-good': '--c-good',
  'text-warn': '--c-warn',
}

function classesOf(element: Element): string[] {
  return (element.getAttribute('class') ?? '').split(/\s+/)
}

/**
 * 这个元素压在哪块底色上：**先看自己**，再往上找最近的带背景类名的祖先，
 * 都没有就是页面底色。
 *
 * 「先看自己」不能省：`bg-good text-accent-fg` 这种自带底色的元素，
 * 只看祖先会把父卡的浅底算成它的底色，判出一个根本不存在的问题。
 */
function backgroundToken(element: Element): string {
  let node: Element | null = element
  while (node !== null) {
    const found = classesOf(node).find((name) => name in SURFACE_CLASSES)
    if (found !== undefined) return SURFACE_CLASSES[found]!
    node = node.parentElement
  }
  return '--c-bg'
}

/** 遍历页面里所有写了文字色的元素，逐个核对它和实际底色的对比度。 */
function contrastProblems(container: HTMLElement, theme: keyof typeof TOKENS): string[] {
  const tokens = readTokens(TOKENS[theme])
  const problems: string[] = []

  for (const element of container.querySelectorAll('*')) {
    const textClass = classesOf(element).find((name) => name in TEXT_CLASSES)
    // 只看真正有文字的叶子节点，容器不算
    if (textClass === undefined || element.children.length > 0) continue
    const text = element.textContent?.trim()
    if (text === undefined || text === '') continue

    const bgToken = backgroundToken(element)
    const ratio = contrast(tokens.get(TEXT_CLASSES[textClass]!)!, tokens.get(bgToken)!)
    if (ratio < MIN_RATIO) {
      problems.push(
        `${textClass} 压在 ${bgToken} 上只有 ${ratio.toFixed(2)}:1（「${text.slice(0, 12)}」）`,
      )
    }
  }
  return problems
}

describe.each(Object.entries(TOKENS))('非文字：%s 主题的焦点环', (_name, selector) => {
  const tokens = readTokens(selector)

  it.each(RING_BACKGROUNDS)('压在 %s 上时，环或它的晕至少有 3:1', (bg) => {
    const ring = tokens.get('--c-focus-ring')!
    const halo = tokens.get('--c-focus-halo')!
    const background = tokens.get(bg)!

    const best = Math.max(contrast(ring, background), contrast(halo, background))
    expect(best, `实测 ${best.toFixed(3)}:1`).toBeGreaterThanOrEqual(MIN_NON_TEXT_RATIO)
  })
})

describe('用法层：源码里的组合都要登记在案', () => {
  it('没有未登记的「文字令牌 + 背景令牌」组合', () => {
    // 用法层的 DOM 走查只覆盖它渲染到的那几页；这条扫全部 tsx 源码，
    // 保证**任何新加的组合**都必须先写进 PAIRS（写进去就得核算对比度），
    // 不会因为「那页没被渲染到」而漏过去。
    const sources = import.meta.glob('../**/*.tsx', {
      query: '?raw',
      import: 'default',
      eager: true,
    }) as Record<string, string>

    const registered = new Set(PAIRS.map(([fg, bg]) => `${fg}|${bg}`))
    const unregistered = new Set<string>()

    for (const [file, source] of Object.entries(sources)) {
      if (file.includes('.test.')) continue
      for (const match of source.matchAll(/'([^']*)'/g)) {
        const classes = match[1]!.split(/\s+/)
        const fg = classes.find((name) => name in TEXT_CLASSES)
        const bg = classes.find((name) => name in SURFACE_CLASSES)
        if (fg === undefined || bg === undefined) continue

        const key = `${TEXT_CLASSES[fg]!}|${SURFACE_CLASSES[bg]!}`
        if (!registered.has(key)) unregistered.add(`${key}（${file.split('/').pop()} 的 ${fg} + ${bg}）`)
      }
    }

    expect([...unregistered]).toEqual([])
  })
})

describe.each(['light', 'dark'] as const)('用法层：%s 主题下渲染出来的文字', (theme) => {
  // 组件读的是 CSS 变量在 <html> 上的类，这里对应地切换
  function withTheme(run: () => void): void {
    document.documentElement.className = theme === 'dark' ? 'dark' : ''
    try {
      run()
    } finally {
      document.documentElement.className = ''
    }
  }

  it('课程列表（含已完成的卡片）里没有读不清的文字', () => {
    useLearnStore.setState({
      progress: {
        ...EMPTY_PROGRESS,
        completedLessons: ['rules', 'open-two'],
        solvedPuzzles: ['win-h'],
      },
      loaded: true,
    })
    enter('learn')

    withTheme(() => {
      const { container } = render(<LearnScreen />)
      expect(contrastProblems(container, theme)).toEqual([])
    })
  })

  it('残局列表（含已通过的卡片）里没有读不清的文字', () => {
    useLearnStore.setState({
      progress: { ...EMPTY_PROGRESS, completedLessons: ['rules'], solvedPuzzles: ['win-h'] },
      loaded: true,
    })
    enter('puzzles')

    withTheme(() => {
      const { container } = render(<PuzzleScreen />)
      expect(contrastProblems(container, theme)).toEqual([])
    })
  })
})

/**
 * 棋盘坐标字（约 11px 的文字，阈值 4.5:1）。
 *
 * 它压在木纹渐变上，上面还叠着一层暗角，所以按**最不利处**算：渐变两端 ×
 * 无暗角 / 暗角最深。颜色、不透明度与暗角深度都从渲染出来的 `Board` 上读——
 * 只核对令牌的话，在组件上再压一层 `opacity` 守卫是看不见的。
 */
/**
 * 棋盘的颜色有五处来源：两套主题（「跟随主题」时用的就是它们），加上设置里能点选的三种材质
 *（`:root[data-board=…]`，见 `lib/board-material.ts`）。坐标字与网格线对每一处都要成立——
 * 材质块自己带齐这几项变量，所以下面的守卫对它们照跑不误。
 */
const BOARD_SOURCES: ReadonlyArray<readonly [string, string]> = [
  ...Object.entries(TOKENS).map(([name, selector]) => [`${name} 主题`, selector] as const),
  ['榧木', ":root[data-board='kaya']"],
  ['胡桃', ":root[data-board='walnut']"],
  ['青石', ":root[data-board='slate']"],
]

describe.each(BOARD_SOURCES)('棋盘上的坐标字与网格线：%s', (_name, selector) => {
  /** 认 `#rrggbb` 与 `rgb(r g b / a)` 两种写法。 */
  function readColor(name: string): { rgb: number[]; alpha: number } {
    const value = declarations(selector).get(name)
    if (value === undefined) throw new Error(`${selector} 里没有 ${name}`)
    if (value.startsWith('#')) {
      return { rgb: [1, 3, 5].map((i) => Number.parseInt(value.slice(i, i + 2), 16)), alpha: 1 }
    }
    const [r, g, b, alpha = 1] = value.match(/[\d.]+/g)!.map(Number)
    return { rgb: [r!, g!, b!], alpha }
  }

  /** 前景按 alpha 叠在底色上，得到屏幕上实际的颜色。 */
  function blend(fg: number[], alpha: number, bg: number[]): number[] {
    return fg.map((value, i) => Math.round(value * alpha + bg[i]! * (1 - alpha)))
  }

  const toHex = (rgb: number[]): string => `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`

  it('渐变两端、有无暗角四处都不低于 4.5:1', () => {
    const { container, getAllByTestId } = render(
      <Board
        board={createBoard()}
        lastMove={null}
        winLine={null}
        nextPlayer={BLACK}
        showCoords
        interactive={false}
        onPlay={() => {}}
      />,
    )
    const group = getAllByTestId('coord')[0]!.parentElement!
    const token = /^var\((--[\w-]+)\)$/.exec(group.getAttribute('fill') ?? '')![1]!
    const opacity = Number(group.getAttribute('opacity') ?? 1)
    const vignette = Math.max(
      ...[...container.querySelectorAll('radialGradient[id$="-vignette"] stop')].map((stop) =>
        Number(stop.getAttribute('stop-opacity')),
      ),
    )
    expect(vignette, '没读到暗角——守卫会按没有暗角算').toBeGreaterThan(0)

    const text = readColor(token)
    const ratios = ['--c-board-a', '--c-board-b'].flatMap((wood) =>
      [0, vignette].map((shade) => {
        const background = blend([0, 0, 0], shade, readColor(wood).rgb)
        const painted = blend(text.rgb, text.alpha * opacity, background)
        return { at: `${wood} 暗角 ${shade}`, ratio: contrast(toHex(painted), toHex(background)) }
      }),
    )

    expect(
      ratios.filter(({ ratio }) => ratio < MIN_RATIO).map(({ at, ratio }) => `${at}：${ratio.toFixed(3)}:1`),
    ).toEqual([])
  })

  /*
   * 网格线（非文字，阈值 3:1）。第二轮改版之前它没有守卫——`DESIGN.md` §2.3 写着
   * 「棋盘线条 ≥ 3:1」，实际浅色主题只有 2.9 上下、深色 2.3 上下，谁也没量过。
   * 换木色时独立终审算出深色线压在胡桃木暗端只剩约 1.7:1，才补上这一条。
   * 按木纹渐变两端算；暗角主要落在坐标那一圈，网格范围内很浅，不计。
   */
  it('网格线压在木纹两端都不低于 3:1', () => {
    const line = readColor('--c-grid')
    const ratios = ['--c-board-a', '--c-board-b'].map((wood) => {
      const background = readColor(wood).rgb
      const painted = blend(line.rgb, line.alpha, background)
      return { at: wood, ratio: contrast(toHex(painted), toHex(background)) }
    })

    expect(
      ratios
        .filter(({ ratio }) => ratio < MIN_NON_TEXT_RATIO)
        .map(({ at, ratio }) => `${at}：${ratio.toFixed(3)}:1`),
    ).toEqual([])
  })
})

/*
 * 深色下选中的导航项（第五轮补完第四轮的 D2）。底块（accent-soft）对顶栏（surface）只有 1.29:1，
 * 所以深色下给底块加一道 60% 强调色的内描边；描边按 0.6 混过底块之后，对顶栏要有 3:1。
 */
describe('深色下选中的导航项', () => {
  const dark = readTokens('.dark')
  const mix = (fg: string, alpha: number, bg: string): string => {
    const rgb = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16))
    const [f, b] = [rgb(fg), rgb(bg)]
    return `#${f.map((v, i) => Math.round(v * alpha + b[i]! * (1 - alpha)).toString(16).padStart(2, '0')).join('')}`
  }

  it('描边对顶栏 ≥ 3:1', () => {
    const edge = mix(dark.get('--c-accent')!, 0.6, dark.get('--c-accent-soft')!)
    expect(contrast(edge, dark.get('--c-surface')!)).toBeGreaterThanOrEqual(MIN_NON_TEXT_RATIO)
  })

  it('描边写在底块与选中的按钮上（停稳之后盖在最上面的是按钮）', async () => {
    const { AppHeader } = await import('../features/shell/AppHeader')
    render(<AppHeader />)
    const ring = ['dark:ring-1', 'dark:ring-accent/60', 'dark:ring-inset']
    expect(rtl.getByTestId('nav-thumb')).toHaveClass(...ring)
    const current = rtl.getAllByRole('button').find((button) => button.getAttribute('aria-current') === 'page')
    expect(current).toBeDefined()
    expect(current).toHaveClass(...ring)
  })
})

/*
 * 盘上标记的徽标（第五轮补）。第四轮只核了「换过去的色值等于另一套主题的值」，
 * 没有核徽标压在盘面上到底有多少对比度——补测时一量：浅色默认的榧木上对错两色 2.8–3.0:1，
 * 深色默认的灯下榧木上 1.7–2.3:1。现在每种盘面一套徽标色，这里按「页面主题 × 材质」逐个核：
 * 徽标（按 0.92 的不透明度混过木色）对木纹两端 ≥ 3:1，徽标里的字对混色后的徽标 ≥ 4.5:1。
 */
describe('盘上标记的徽标', () => {
  const blendHex = (fg: string, alpha: number, bg: string): string => {
    const rgb = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16))
    const [f, b] = [rgb(fg), rgb(bg)]
    return `#${f.map((v, i) => Math.round(v * alpha + b[i]! * (1 - alpha)).toString(16).padStart(2, '0')).join('')}`
  }
  /** 盘面从哪一块读木色、徽标从哪一块读 —— 与 index.css 里选择器的命中关系一一对应 */
  const CASES: ReadonlyArray<readonly [string, string, string]> = [
    ['浅色页面 · 跟随主题（榧木）', ':root', '.board-ink'],
    ['浅色或深色页面 · 点选榧木', ":root[data-board='kaya']", '.board-ink'],
    ['深色页面 · 跟随主题（灯下榧木）', '.dark', '.dark:not([data-board]) .board-ink'],
    ['任一页面 · 青石', ":root[data-board='slate']", ":root[data-board='slate'] .board-ink"],
    ['任一页面 · 胡桃', ":root[data-board='walnut']", ":root[data-board='walnut'] .board-ink"],
  ]

  it.each(CASES)('%s', (_name, boardSelector, markSelector) => {
    const board = declarations(boardSelector)
    const marks = declarations(markSelector)
    const text = marks.get('--c-mark-fg')!
    const failures: string[] = []
    for (const tone of ['--c-mark-accent', '--c-mark-good', '--c-mark-bad']) {
      const fill = marks.get(tone)
      expect(fill, `${markSelector} 里没有 ${tone}`).toMatch(/^#[0-9a-f]{6}$/i)
      for (const wood of ['--c-board-a', '--c-board-b']) {
        const ground = board.get(wood)!
        const painted = blendHex(fill!, 0.92, ground)
        const edge = contrast(painted, ground)
        const label = contrast(text, painted)
        if (edge < MIN_NON_TEXT_RATIO) failures.push(`${tone} 对 ${wood}：${edge.toFixed(2)}:1`)
        if (label < MIN_RATIO) failures.push(`字对 ${tone}（压在 ${wood} 上）：${label.toFixed(2)}:1`)
      }
    }
    expect(failures).toEqual([])
  })

  it('棋盘真的用了这一套：徽标的底与字都取 --c-mark-*', () => {
    const { container } = render(
      <Board
        board={createBoard()}
        lastMove={null}
        winLine={null}
        nextPlayer={BLACK}
        showCoords={false}
        interactive={false}
        marks={[
          { point: { x: 3, y: 3 }, label: '1' },
          { point: { x: 5, y: 5 }, label: '对', tone: 'good' },
          { point: { x: 7, y: 7 }, label: '错', tone: 'bad' },
        ]}
        onPlay={() => {}}
      />,
    )
    const fills = [...container.querySelectorAll('[data-testid^="board-mark"] circle, [data-testid^="board-mark"] rect')].map(
      (node) => node.getAttribute('fill'),
    )
    expect(fills.length).toBeGreaterThan(0)
    for (const fill of fills) expect(fill).toMatch(/^var\(--c-mark-(accent|good|bad)\)$/)
    expect(container.querySelector('svg')).toHaveClass('board-ink')
  })
})

describe('棋盘材质', () => {
  const BOARD_VARS = [
    '--c-board-a',
    '--c-board-b',
    '--c-board-edge',
    '--c-board-side',
    '--c-grid',
    '--c-star',
    '--c-grain',
    '--c-coord',
  ] as const

  const readBlock = declarations

  it('榧木点选出来的与浅色主题「跟随主题」的是同一组颜色', () => {
    const picked = readBlock(":root[data-board='kaya']")
    const followed = readBlock(':root')
    for (const name of BOARD_VARS) expect(picked.get(name), name).toBe(followed.get(name))
  })

  // 深色主题「跟随主题」用的是灯下榧木：它不是可点选的材质，自己成一块，也得带齐
  it('深色主题「跟随主题」的那一块带齐了棋盘用到的每一个变量', () => {
    const followed = readBlock('.dark')
    for (const name of BOARD_VARS) expect(followed.get(name), name).toBeDefined()
  })

  /*
   * 黑子对盘面（非文字，3:1）。取棋子渐变的暗端——棋子的大部分面积是它。
   * 胡桃木做不到（亮端 3.25、暗端 2.23），那是深色默认换成灯下榧木的原因；
   * 胡桃现在只在用户点选时出现，不进这条守卫。
   */
  it.each(Object.entries(TOKENS))('%s 主题「跟随主题」的盘面上，黑子对木纹两端都不低于 3:1', (_name, theme) => {
    const stone = readTokens(theme).get('--c-stone-black-b')!
    const board = readBlock(theme)
    for (const wood of ['--c-board-a', '--c-board-b']) {
      const ratio = contrast(stone, board.get(wood)!)
      expect(ratio, `${wood} 实测 ${ratio.toFixed(3)}:1`).toBeGreaterThanOrEqual(MIN_NON_TEXT_RATIO)
    }
  })

  it.each(['kaya', 'walnut', 'slate'])('%s 带齐了棋盘用到的每一个变量，也只有这些', (material) => {
    const block = readBlock(`:root[data-board='${material}']`)
    expect([...block.keys()].sort()).toEqual([...BOARD_VARS].sort())
  })

  /*
   * 盘上的标记跟盘面走：盘面与页面主题不同边时，`.board-ink` 把强调色与对错色换成另一边的那一套。
   * 换过去的必须正好是另一套主题的值——抄错一个色号，标记就成了第三种颜色。
   */
  it.each([
    ['亮盘面压在深色页面上', ".dark:not([data-board]) .board-ink, .dark[data-board='kaya'] .board-ink, .dark[data-board='slate'] .board-ink", ':root'],
    ['暗盘面压在浅色页面上', ":root:not(.dark)[data-board='walnut'] .board-ink", '.dark'],
  ])('%s：盘上标记用的是另一套主题的颜色', (_name, selector, theme) => {
    const source = cssSource.replace(/\s+/g, ' ')
    const start = source.indexOf(`${selector} {`)
    expect(start, `没找到规则：${selector}`).toBeGreaterThan(-1)
    const body = source.slice(start, source.indexOf('}', start))
    const tokens = readTokens(theme)
    for (const name of ['--c-accent', '--c-accent-fg', '--c-danger', '--c-good']) {
      expect(body, name).toContain(`${name}: ${tokens.get(name)};`)
    }
  })

  it('榧木与浅色主题写在同一条规则里：同一组值只有一份', () => {
    const source = cssSource.replace(/\s+/g, ' ')
    expect(source).toContain(":root, :root[data-board='kaya'] {")
  })

  it('深色主题那一块排在 :root 之后、不带 data-board：点选的材质才压得过它', () => {
    const source = cssSource.replace(/\s+/g, ' ')
    const kaya = source.indexOf(":root, :root[data-board='kaya'] {")
    // 两块 `.dark`：前一块是主题色，后一块是棋盘
    expect(source.lastIndexOf('.dark {')).toBeGreaterThan(kaya)
    expect(source).not.toContain('.dark, :root[data-board')
  })

  /*
   * 材质与页面主题是两回事，会交叉：浅色页面上的胡桃盘、深色页面上的榧木盘与青石盘。
   * 焦点环与它的晕是**主题**的颜色，棋盘是**材质**的颜色——每一种搭配都得有一个 ≥3:1。
   * 胜利环、当前手的环、待确认的环是同一套「反色晕 + 强调色」，压在棋子上，与材质无关。
   */
  describe.each(Object.entries(TOKENS))('%s 主题下的焦点环压在各材质的盘面上', (_name, theme) => {
    const tokens = readTokens(theme)
    it.each(['kaya', 'walnut', 'slate'])('%s：环或它的晕至少有 3:1', (material) => {
      const board = readBlock(`:root[data-board='${material}']`)
      for (const wood of ['--c-board-a', '--c-board-b']) {
        const background = board.get(wood)!
        const best = Math.max(
          contrast(tokens.get('--c-focus-ring')!, background),
          contrast(tokens.get('--c-focus-halo')!, background),
        )
        expect(best, `${wood} 实测 ${best.toFixed(3)}:1`).toBeGreaterThanOrEqual(MIN_NON_TEXT_RATIO)
      }
    })
  })
})

/**
 * 印在棋子上的数字（回放的手数，`Board` 的 `variant: 'ink'`）：黑子上用 `stone-white-a`，
 * 白子上用 `stone-black-b`。棋子是径向渐变，按两端里最不利的一端算。约 10px 的字，阈值 4.5:1。
 */
describe.each(Object.entries(TOKENS))('印在棋子上的数字：%s 主题', (_name, selector) => {
  const tokens = readTokens(selector)

  it.each([
    ['黑子上的白字', '--c-stone-white-a', ['--c-stone-black-a', '--c-stone-black-b']],
    ['白子上的黑字', '--c-stone-black-b', ['--c-stone-white-a', '--c-stone-white-b']],
  ] as const)('%s 对棋子最亮、最暗处都不低于 4.5:1', (_label, ink, stone) => {
    for (const end of stone) {
      const ratio = contrast(tokens.get(ink)!, tokens.get(end)!)
      expect(ratio, `${end} 实测 ${ratio.toFixed(3)}:1`).toBeGreaterThanOrEqual(MIN_RATIO)
    }
  })
})

/**
 * 面板里的黑子小圆点（`StoneDot`、棋谱列表的黑点）在深色下是一颗**实心的中灰盘**（第七轮 F5，WCAG 1.4.11，阈值 3:1）。
 *
 * 第六轮的做法是给黑点加一圈亮描边，结果深色下黑点读起来像「空心圈」、白点是实心——和浅色主题正好相反。
 * 现在深色下黑点自己够亮（`--c-stone-dot-black`），不再要描边：两种主题下都是「黑实、白亮」。
 * 盘面的颜色**从样式表里读**（不在这里写死令牌名）：有人把它换成别的变量，守卫跟着算新的那一个。
 * 它可能压在三种面板底、页面底、浮起的键与各色软底上（状态药丸、行动方高亮）。
 */
describe('面板里的黑子小圆点（深色实心盘）', () => {
  const tokens = readTokens(TOKENS.dark)
  const BACKGROUNDS = [
    '--c-bg',
    '--c-surface',
    '--c-surface-2',
    '--c-raised',
    '--c-accent-soft',
    '--c-good-soft',
    '--c-danger-soft',
    '--c-warn-soft',
  ] as const
  const css = cssSource.replace(/\/\*[\s\S]*?\*\//g, '')

  function ruleBody(selector: string): string {
    const rule = new RegExp(`(?:^|\\})\\s*${selector.replace(/\./g, '\\.')}\\s*\\{([^{}]*)\\}`).exec(css)
    if (rule === null) throw new Error(`index.css 里找不到 ${selector} 的规则`)
    return rule[1]!
  }

  function discToken(selector: string): string {
    const disc = /background:\s*var\((--[\w-]+)\)/.exec(ruleBody(selector))
    if (disc === null) throw new Error(`${selector} 里没有 background: var(…) 的实心底色`)
    return disc[1]!
  }

  it.each(['.dark .stone-dot-black', '.dark .stone-dot-black-flat'])('%s 的实心盘对各种深色底都 ≥ 3:1', (selector) => {
    const disc = tokens.get(discToken(selector))!
    for (const background of BACKGROUNDS) {
      const ratio = contrast(disc, tokens.get(background)!)
      expect(ratio, `${selector} 压在 ${background} 上实测 ${ratio.toFixed(3)}:1`).toBeGreaterThanOrEqual(
        MIN_NON_TEXT_RATIO,
      )
    }
  })

  it.each(['.dark .stone-dot-black', '.dark .stone-dot-black-flat'])('%s 没有描边：实心盘不再靠一圈亮线认形状', (selector) => {
    expect(ruleBody(selector)).not.toMatch(/inset/)
  })

  it('黑点的亮度低于白点（黑实、白亮的次序在深色里也成立）', () => {
    const disc = tokens.get(discToken('.dark .stone-dot-black'))!
    expect(luminance(disc)).toBeLessThan(luminance(tokens.get('--c-stone-white-b')!))
  })

  it('浅色主题没有这条描边规则：外观不变', () => {
    expect(css).not.toMatch(/(^|\})\s*\.stone-dot-black[^{]*\{[^}]*inset/)
  })
})

/**
 * 棋谱区的纸质底纹（第七轮 F16）。纸是 `--c-paper` 上叠两层极淡的纤维线（`--c-paper-fiber`，样式表 `.move-paper` 里的
 * `repeating-linear-gradient`）：棋谱里所有文字压在它上面，按**纤维线叠在一起的最不利处**算也要 ≥ 4.5:1。
 * 纤维线的颜色与不透明度从样式表里读，不在这里写死——有人把它调浓，守卫跟着算。
 * 另有一条守「木色仍是最显眼的暖色」：纸色的饱和度要远低于榧木，不能和棋盘抢。
 */
describe.each(Object.entries(TOKENS))('棋谱纸的对比度：%s 主题', (_name, selector) => {
  const tokens = readTokens(selector)
  const fiber = declarations(selector).get('--c-paper-fiber')

  function fiberOverPaper(): string {
    // 两层纤维线交叉处的合成不透明度：1 − (1 − a)²
    const [r, g, b, a = 1] = fiber!.match(/[\d.]+/g)!.map(Number)
    const alpha = 1 - (1 - a) ** 2
    const paper = tokens.get('--c-paper')!
    const base = [1, 3, 5].map((i) => Number.parseInt(paper.slice(i, i + 2), 16))
    const mixed = [r!, g!, b!].map((value, i) => Math.round(value * alpha + base[i]! * (1 - alpha)))
    return `#${mixed.map((v) => v.toString(16).padStart(2, '0')).join('')}`
  }

  it('令牌齐全', () => {
    expect(tokens.has('--c-paper'), `${selector} 里没有 --c-paper`).toBe(true)
    expect(tokens.has('--c-paper-rule'), `${selector} 里没有 --c-paper-rule`).toBe(true)
    expect(fiber, `${selector} 里没有 --c-paper-fiber`).toBeDefined()
  })

  it.each(['--c-fg', '--c-muted', '--c-faint'])('%s 压在纸上（含纤维线最浓处）不低于 4.5:1', (fg) => {
    for (const [what, paper] of [
      ['纸面', tokens.get('--c-paper')!],
      ['纤维线交叉处', fiberOverPaper()],
    ] as const) {
      const ratio = contrast(tokens.get(fg)!, paper)
      expect(ratio, `${fg} 压在${what}（${paper}）上实测 ${ratio.toFixed(3)}:1`).toBeGreaterThanOrEqual(MIN_RATIO)
    }
  })

  it('纸色克制：它的色度低于榧木盘面（木色仍是界面里最显眼的暖色）', () => {
    const chroma = (hex: string): number => {
      const [, a, b] = lab(hex)
      return Math.hypot(a, b)
    }
    const wood = readTokens(':root')
    expect(chroma(tokens.get('--c-paper')!)).toBeLessThan(chroma(wood.get('--c-board-a')!) / 3)
  })
})

/**
 * 棋盘标记的三档色调必须**互相分得开**（任务书 §六「不同标记类型的颜色差异」）。
 *
 * **判据是 CIE76 的 ΔE，不是色相距离。** 初稿用的是色相距离，于是得出
 * 「accent 与 good 只差 33.5°，是弱区分」——那个结论是**判据选错导致的**：
 * 色相只是颜色三轴里的一轴，把它单独拎出来会漏掉明度与饱和度。
 * 换成 ΔE 之后实测 accent↔good 是 **28.6（浅）/ 27.4（深）**，
 * 远在「明显可分」的线（ΔE > 10）之上。
 *
 * **不改令牌**也正因为如此：两个颜色本来就分得开，改的是尺子不是颜色。
 * （`DESIGN.md` §2.1 的「令牌一个都不改」在这里不必破例。）
 */
describe('棋盘标记的三档色调', () => {
  /** CIE76 色差。经验线：> 10 一眼可分，2.3–10 要并排才看得出。 */
  function deltaE(a: string, b: string): number {
    const [l1, a1, b1] = lab(a)
    const [l2, a2, b2] = lab(b)
    return Math.hypot(l1 - l2, a1 - a2, b1 - b2)
  }

  it.each(Object.entries(TOKENS))('%s 主题下，三档标记两两都分得开', (_n, selector) => {
    const tokens = readTokens(selector)
    const tones = {
      accent: tokens.get('--c-accent')!,
      good: tokens.get('--c-good')!,
      bad: tokens.get('--c-danger')!,
    }
    const names = Object.keys(tones) as Array<keyof typeof tones>

    for (let i = 0; i < names.length; i++) {
      for (let j = i + 1; j < names.length; j++) {
        const [x, y] = [names[i]!, names[j]!]
        expect(
          deltaE(tones[x], tones[y]),
          `${selector} 下 ${x} 与 ${y} 只差 ${deltaE(tones[x], tones[y]).toFixed(1)}（<10 需并排才看得出）`,
        ).toBeGreaterThanOrEqual(10)
      }
    }
  })
})
