import { expect, test, type Page } from '@playwright/test'

/**
 * UI/UX 第七轮「第一波 · 看得清与外壳」在真实浏览器里才验得了的部分：
 * F4（大棋盘行号）、F5（深色黑点）、F16（棋谱格 / 棋罐）、F19（终局药丸）、F24（终局弹窗不压棋谱）、
 * 以及 MatchBar 的 `trailing` 插槽。方案见 `docs/ui-redesign/V7_BATTLE_RECRITIQUE.md`。
 */

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (window.sessionStorage.getItem('e2e-fresh') === null) {
      window.localStorage.clear()
      window.sessionStorage.setItem('e2e-fresh', '1')
    }
  })
})

/** 本地双人：黑白交替把 A 列与 O 列的 15、14、13、11 行都落上子（行号都是两位数）。 */
async function fillEdgeColumns(page: Page): Promise<void> {
  await page.getByRole('radio', { name: '本地双人' }).click()
  for (const y of [0, 1, 2, 4]) {
    await page.getByTestId(`intersection-0-${y}`).click()
    await page.getByTestId(`intersection-14-${y}`).click()
  }
  await expect(page.getByTestId(/^stone-/)).toHaveCount(8)
}

test.describe('大棋盘的行号（F4）', () => {
  for (const [width, height] of [
    [1024, 768],
    [1440, 900],
    [1920, 1080],
  ] as const) {
    test(`${width}×${height}：A / O 列有子时两位数行号不被棋子盖住，也不出棋盘`, async ({ page, browserName }) => {
      await page.setViewportSize({ width, height })
      // 落子动效会把棋子从 1.14 倍缩回原大；量的时候它还没落定，框会偏大——关掉动效量静止的棋子
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.goto('/')
      await fillEdgeColumns(page)

      const measured = await page.locator('[data-testid="board"]').evaluate((svg) => {
        const rect = (el: Element) => el.getBoundingClientRect()
        const board = rect(svg)
        // 棋子的圆本体（半径 0.44 格），不含底下那圈柔和的投影
        const body = (x: number, y: number) => rect(svg.querySelector(`[data-testid="stone-${x}-${y}"] circle[r="0.44"]`)!)
        const rows = [0, 1, 2, 4].map((y) => {
          const text = String(15 - y)
          const label = (side: string) =>
            [...svg.querySelectorAll(`.board-coord-row-${side}`)].find((el) => el.textContent === text)!
          const left = rect(label('left'))
          const right = rect(label('right'))
          return {
            text,
            gapLeft: body(0, y).left - left.right,
            gapRight: right.left - body(14, y).right,
            outLeft: left.left - board.left,
            outRight: board.right - right.right,
          }
        })
        return { rows, board: { width: board.width, height: board.height } }
      })

      test.info().annotations.push({ type: 'readings', description: JSON.stringify(measured) })
      /*
       * Firefox 在这种小字号的 SVG 里排出来的数字比 Chrome / WebKit 宽 35–45%（KNOWN_ISSUES L-15），
       * 行号位置不判；上面的落子与量测照样跑完，元素缺失仍会红。
       */
      if (browserName === 'firefox') return
      for (const row of measured.rows) {
        expect(row.gapLeft, `${row.text} 左侧与 A 列棋子的间隙`).toBeGreaterThan(0)
        expect(row.gapRight, `${row.text} 右侧与 O 列棋子的间隙`).toBeGreaterThan(0)
        expect(row.outLeft, `${row.text} 左侧不出棋盘`).toBeGreaterThanOrEqual(0)
        expect(row.outRight, `${row.text} 右侧不出棋盘`).toBeGreaterThanOrEqual(0)
      }
    })
  }
})

/** 在页面里算对比度：沿祖先找到第一层不透明底色。 */
const CONTRAST_HELPERS = `
  const parse = (value) => value.match(/[\\d.]+/g).map(Number)
  const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }
  const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
  const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05) }
  const opaqueBackground = (el) => {
    for (let node = el; node !== null; node = node.parentElement) {
      const [r, g, b, a = 1] = parse(getComputedStyle(node).backgroundColor)
      if (a === 1) return [r, g, b]
    }
    return [255, 255, 255]
  }
`

/**
 * 等页面上的过渡与动画落定。主题是页面载入之后由脚本挂上去的，药丸等元素带 `transition-colors`——
 * 机器忙时在这一拍里取色，量到的是从浅色渐变到深色的中间值。
 */
async function settle(page: Page): Promise<void> {
  // 被取消的动画（元素卸载、换主题时重启）的 `finished` 会以 AbortError 拒绝——它也已经不动了，当作结束
  await page.evaluate(() =>
    Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => undefined))),
  )
}

async function playMoves(page: Page, count: number): Promise<void> {
  await page.getByRole('radio', { name: '本地双人' }).click()
  // 黑走第 7 行、白走第 8 行，隔一格落一子：谁也连不成五，12 手之内不会自己终局
  const points = [
    [7, 7], [7, 8], [9, 7], [9, 8], [5, 7], [5, 8], [11, 7], [11, 8], [3, 7], [3, 8], [13, 7], [13, 8],
  ] as const
  for (const [x, y] of points.slice(0, count)) await page.getByTestId(`intersection-${x}-${y}`).click()
  await expect(page.getByTestId(/^stone-/)).toHaveCount(count)
}

async function resignNow(page: Page): Promise<void> {
  await page.getByRole('button', { name: '认输' }).click()
  await page.getByRole('button', { name: '确认认输' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
}

test.describe('深色下的黑白小点（F5）', () => {
  test('深色：黑点是实心中灰盘，没有描边也没有渐变；对所在底色 ≥ 3:1；白点不变', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.goto('/')
    // 主题是界面挂载之后的 effect 才落到 <html> 上的（`useThemeEffect`），比小圆点出现晚一拍：
    // 不等这一步，下面可能读到浅色那一套（黑点是渐变、不是 rgb(131, 134, 133)）
    await expect(page.locator('html')).toHaveClass(/dark/)
    await expect(page.locator('.stone-dot-black').first()).toBeVisible()
    await settle(page)

    const dark = await page.evaluate(`(() => {
      ${CONTRAST_HELPERS}
      const readings = (selector) => [...document.querySelectorAll(selector)].map((el) => {
        const s = getComputedStyle(el)
        return { color: s.backgroundColor, image: s.backgroundImage, shadow: s.boxShadow,
                 ratio: ratio(parse(s.backgroundColor), opaqueBackground(el.parentElement)) }
      })
      return { black: readings('.stone-dot-black'), white: readings('[data-testid="match-jar-2"] span') }
    })()`) as {
      black: { color: string; image: string; shadow: string; ratio: number }[]
      white: { color: string; image: string; shadow: string; ratio: number }[]
    }

    expect(dark.black.length).toBeGreaterThan(0)
    for (const dot of dark.black) {
      expect(dot.color).toBe('rgb(131, 134, 133)')
      expect(dot.image).toBe('none')
      expect(dot.shadow).not.toContain('inset')
      expect(dot.ratio, '黑点对所在底色').toBeGreaterThanOrEqual(3)
    }
    // 白点仍是渐变，且比黑点亮
    expect(dark.white[0]!.image).toContain('radial-gradient')
  })

  test('浅色：黑点仍是棋子的渐变，没有内描边', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.emulateMedia({ colorScheme: 'light' })
    await page.goto('/')
    const dot = page.locator('.stone-dot-black').first()
    await expect(dot).toBeVisible()
    const style = await dot.evaluate((el) => {
      const s = getComputedStyle(el)
      return { image: s.backgroundImage, shadow: s.boxShadow }
    })
    expect(style.image).toContain('radial-gradient')
    expect(style.shadow).not.toContain('inset')
  })
})

test.describe('外壳器物化（F16、F19）', () => {
  test('棋谱：纸质底纹 + 格线，没有条纹行；文字对纸 ≥ 4.5:1（浅 / 深）', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme })
      await page.goto('/')
      if (scheme === 'light') await playMoves(page, 6)
      else {
        await page.getByRole('radio', { name: '本地双人' }).click()
        for (const [x, y] of [[7, 7], [8, 8], [6, 6], [9, 9]]) await page.getByTestId(`intersection-${x}-${y}`).click()
      }
      const paper = page.getByTestId('movelist-paper')
      await expect(paper).toBeVisible()

      const read = (await page.evaluate(`(() => {
        ${CONTRAST_HELPERS}
        const paper = document.querySelector('[data-testid="movelist-paper"]')
        const ps = getComputedStyle(paper)
        const rows = [...document.querySelectorAll('[data-testid="movelist-row"]')]
        const cell = document.querySelector('[data-testid^="move-"]')
        const turn = rows[0].children[0]
        return {
          bg: ps.backgroundColor, image: ps.backgroundImage,
          rowBackgrounds: rows.map((row) => getComputedStyle(row).backgroundColor),
          rowRule: getComputedStyle(rows[0]).borderBottomWidth,
          cellRule: getComputedStyle(cell).borderLeftWidth,
          columns: getComputedStyle(rows[0]).gridTemplateColumns.split(' ').length,
          cellRatio: ratio(parse(getComputedStyle(cell).color), parse(ps.backgroundColor)),
          turnRatio: ratio(parse(getComputedStyle(turn).color), parse(ps.backgroundColor)),
        }
      })()`)) as {
        bg: string; image: string; rowBackgrounds: string[]; rowRule: string; cellRule: string
        columns: number; cellRatio: number; turnRatio: number
      }

      expect(read.bg, `${scheme} 纸色`).toBe(scheme === 'light' ? 'rgb(244, 241, 230)' : 'rgb(26, 29, 25)')
      expect(read.image).toContain('repeating-linear-gradient')
      // 没有条纹：每一行都透明（纸色透出来），相邻两行没有深浅之分
      for (const color of read.rowBackgrounds) expect(color).toBe('rgba(0, 0, 0, 0)')
      expect(read.rowRule).toBe('1px')
      expect(read.cellRule).toBe('1px')
      expect(read.columns).toBe(3)
      expect(read.cellRatio, '手格文字对纸').toBeGreaterThanOrEqual(4.5)
      expect(read.turnRatio, '手数对纸').toBeGreaterThanOrEqual(4.5)
    }
  })

  test('棋罐：两侧各一只，没有胶囊底；行动方只有一道强调色细线；状态条不比药丸高', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    await expect(page.getByTestId('status-pill')).toHaveText('轮到你落子')

    const read = await page.evaluate(() => {
      const bar = document.querySelector('section[aria-label="对局状态"]')!
      const side = (n: number) => document.querySelector(`[data-testid="match-side-${n}"]`)!
      const info = (el: Element) => {
        const s = getComputedStyle(el)
        return { bg: s.backgroundColor, radius: s.borderTopLeftRadius, underline: s.borderBottomColor, underlineW: s.borderBottomWidth,
                 height: el.getBoundingClientRect().height }
      }
      const jar = (n: number) => {
        const r = document.querySelector(`[data-testid="match-jar-${n}"] svg`)!.getBoundingClientRect()
        return { w: r.width, h: r.height }
      }
      return {
        bar: bar.getBoundingClientRect().height,
        pill: document.querySelector('[data-testid="status-pill"]')!.getBoundingClientRect().height,
        black: info(side(1)), white: info(side(2)), jarBlack: jar(1), jarWhite: jar(2),
        accent: getComputedStyle(document.documentElement).getPropertyValue('--c-accent').trim(),
      }
    })

    for (const side of [read.black, read.white]) {
      expect(side.bg, '没有胶囊底').toBe('rgba(0, 0, 0, 0)')
      expect(side.radius).toBe('0px')
      expect(side.underlineW).toBe('2px')
      expect(side.height).toBeLessThanOrEqual(read.pill)
    }
    // 行动方（黑）的细线是强调色（#1f6a5b）；非行动方的是透明
    expect(read.black.underline).toBe('rgb(31, 106, 91)')
    expect(read.white.underline).toBe('rgba(0, 0, 0, 0)')
    expect(read.jarBlack.w).toBeGreaterThan(10)
    expect(read.jarWhite.h).toBeGreaterThan(8)
    // 状态条的高度就是药丸的高度（30）：棋罐没有把它撑高
    expect(read.pill).toBeCloseTo(30, 0)
    expect(read.bar).toBeCloseTo(read.pill, 0)
  })

  test('状态条高度在对局中与终局一致（药丸换了字体与底色也不抖）', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    await playMoves(page, 2)
    const bar = page.locator('section[aria-label="对局状态"]')
    const before = (await bar.boundingBox())!.height
    await resignNow(page)
    await expect(page.getByTestId('status-pill')).toHaveText('黑方认输，白方获胜')
    const after = (await bar.boundingBox())!.height
    expect(after).toBeCloseTo(before, 1)
  })

  test('终局药丸：浅底（surface-2）加标题字体，不再是近黑实心；字对底 ≥ 4.5:1', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme })
      await page.goto('/')
      await page.evaluate(() => window.localStorage.clear())
      await page.reload()
      await playMoves(page, 2)
      await resignNow(page)
      await expect(page.getByTestId('status-pill')).toHaveText('黑方认输，白方获胜')
      // 弹窗还开着：标题字体按需加载，等它到了再量
      await page.evaluate(() => document.fonts.ready)
      await settle(page)

      const read = (await page.evaluate(`(() => {
        ${CONTRAST_HELPERS}
        const pill = document.querySelector('[data-testid="status-pill"]')
        const s = getComputedStyle(pill)
        const root = getComputedStyle(document.documentElement)
        return {
          bg: s.backgroundColor, fg: s.color, font: s.fontFamily, weight: s.fontWeight,
          surface2: root.getPropertyValue('--c-surface-2').trim(), ink: root.getPropertyValue('--c-fg').trim(),
          ratio: ratio(parse(s.color), parse(s.backgroundColor)),
        }
      })()`)) as { bg: string; fg: string; font: string; weight: string; surface2: string; ink: string; ratio: number }

      const hex = (value: string): string => {
        const n = Number.parseInt(value.slice(1), 16)
        return `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`
      }
      expect(read.bg, `${scheme} 药丸底色是 surface-2`).toBe(hex(read.surface2))
      expect(read.bg).not.toBe(hex(read.ink))
      expect(read.font).toMatch(/^"?Gomoku Lab Title/)
      expect(read.ratio).toBeGreaterThanOrEqual(4.5)
    }
  })
})

test.describe('终局弹窗不压棋谱（F24）', () => {
  for (const [width, height] of [
    [1024, 768],
    [1280, 800],
    [1440, 900],
    [1920, 1080],
  ] as const) {
    test(`${width}×${height}：弹窗贴棋盘右侧、底边与棋盘底对齐，与棋谱（前几行与整块）不相交`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.goto('/')
      await playMoves(page, 12)
      await resignNow(page)
      // 弹窗里的存档结果是后来才出现的一行：等它出现，量最终的高度
      await expect(page.getByRole('dialog').getByText(/这局已存入棋谱库/)).toBeVisible()
      await page.waitForTimeout(300)

      const read = await page.evaluate(() => {
        const rect = (el: Element) => {
          const r = el.getBoundingClientRect()
          return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
        }
        const dialog = rect(document.querySelector('[role="dialog"]')!)
        const board = rect(document.querySelector('[data-testid="board"]')!)
        const paper = rect(document.querySelector('[data-testid="movelist-paper"]')!)
        const rows = [...document.querySelectorAll('[data-testid="movelist-row"]')].slice(0, 4).map(rect)
        return { dialog, board, paper, rows }
      })
      test.info().annotations.push({ type: 'readings', description: JSON.stringify(read) })

      const apart = (a: { left: number; top: number; right: number; bottom: number }, b: typeof a) =>
        a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top
      expect(read.rows.length, '至少 4 行棋谱').toBe(4)
      for (const [index, row] of read.rows.entries()) expect(apart(read.dialog, row), `第 ${index + 1} 行`).toBe(true)
      expect(apart(read.dialog, read.paper), '整块棋谱').toBe(true)
      // 贴在棋盘右侧，底边与棋盘底边对齐（量到的是小数像素，允许 2px）
      expect(read.dialog.left).toBeGreaterThanOrEqual(read.board.right)
      expect(Math.abs(read.dialog.bottom - read.board.bottom)).toBeLessThanOrEqual(2)
      expect(read.dialog.right).toBeLessThanOrEqual(width)
    })
  }

  test('单栏（390 宽）不变：弹窗仍贴视口下沿、水平居中', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    // 弹窗入场有 8px 的位移动效，量的时候要它已经落定
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/')
    await playMoves(page, 2)
    await resignNow(page)
    const read = await page.getByRole('dialog').evaluate((el) => {
      const r = el.getBoundingClientRect()
      return { bottom: r.bottom, center: (r.left + r.right) / 2, marginBottom: (el as HTMLElement).style.marginBottom }
    })
    expect(read.marginBottom).toBe('')
    expect(read.bottom).toBeCloseTo(844 - 16, 0)
    expect(read.center).toBeCloseTo(195, 0)
  })
})

// 「不传 trailing 时没有多余元素」是 `MatchBar.test.tsx` 的单测（对战页总会传）；这里量的是对战页真实的右端：
test.describe('对战页状态条右端', () => {
  test('白方、手数、「?」键依次排列，「?」是占了位置的真实元素', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    const children = await page.getByTestId('match-moves').evaluate((moves) =>
      [...moves.parentElement!.children].map((el) => ({
        testId: el.getAttribute('data-testid'),
        hasRulesButton: el.querySelector('button[aria-label="规则与快捷键"]') !== null,
        width: el.getBoundingClientRect().width,
        height: el.getBoundingClientRect().height,
      })),
    )
    expect(children).toHaveLength(3)
    expect(children[0]!.testId).toBe('match-side-2')
    expect(children[1]!.testId).toBe('match-moves')
    expect(children[2]!.hasRulesButton).toBe(true)
    expect(children[2]!.width).toBeGreaterThan(0)
    expect(children[2]!.height).toBeGreaterThan(0)
  })
})
