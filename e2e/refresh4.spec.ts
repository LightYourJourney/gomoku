import { expect, test, type Locator, type Page } from '@playwright/test'

/**
 * UI/UX 第四轮（应手）在真实浏览器里才验得了的那部分：
 * 过渡的终点几何、层叠次序与点击归属、View Transitions、音频上下文的创建时机。
 * 方案与每一步的验收口径见 `docs/ui-redesign/V4_ANSWERING_MOVE.md`。
 */

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (window.sessionStorage.getItem('e2e-fresh') === null) {
      window.localStorage.clear()
      window.sessionStorage.setItem('e2e-fresh', '1')
    }
  })
})

const at = (page: Page, x: number, y: number) => page.getByTestId(`intersection-${x}-${y}`)

async function startLocalGame(page: Page): Promise<void> {
  await page.goto('/')
  await page.getByRole('radio', { name: '本地双人' }).click()
}

/** 九手、黑棋竖着成五；终局弹窗开着。 */
async function playNineMoveWin(page: Page): Promise<void> {
  await startLocalGame(page)
  const moves: Array<[number, number]> = [
    [7, 7], [8, 7], [7, 8], [8, 8], [7, 9], [8, 9], [7, 10], [9, 9], [7, 11],
  ]
  for (const [x, y] of moves) await at(page, x, y).click()
  await expect(page.getByRole('dialog')).toContainText('黑方获胜')
}

interface Box {
  x: number
  y: number
  width: number
  height: number
}

const rect = (target: Locator): Promise<Box> =>
  target.evaluate((el) => {
    const r = el.getBoundingClientRect()
    return { x: r.x, y: r.y, width: r.width, height: r.height }
  })

/** 选中块停稳之后与选中项重合。过渡要 200ms，立刻量到的是半路，所以轮询到重合为止。 */
async function expectThumbOn(thumb: Locator, selected: Locator, message: string): Promise<void> {
  await expect
    .poll(
      async () => {
        const [a, b] = await Promise.all([rect(thumb), rect(selected)])
        return Math.max(
          Math.abs(a.x - b.x),
          Math.abs(a.y - b.y),
          Math.abs(a.width - b.width),
          Math.abs(a.height - b.height),
        )
      },
      { message },
    )
    .toBeLessThanOrEqual(1)
}

test.describe('选中块滑过去', () => {
  test('分段控件：滑块停在选中项上——横排、竖排、两行两列都是', async ({ page }) => {
    await page.goto('/')

    // 横排两项
    const mode = page.getByRole('radiogroup', { name: '对战模式' })
    await expectThumbOn(mode.locator('.slide-thumb'), mode.getByRole('radio', { checked: true }), '初始：模式')
    await mode.getByRole('radio', { name: '本地双人' }).click()
    await expectThumbOn(mode.locator('.slide-thumb'), mode.getByRole('radio', { name: '本地双人' }), '点选后：模式')

    // 竖排五项（AI 难度只在人机对战下出现）
    await mode.getByRole('radio', { name: '人机对战' }).click()
    const level = page.getByRole('radiogroup', { name: 'AI 难度' })
    for (const name of ['专家', '入门', '高级']) {
      await level.getByRole('radio', { name }).click()
      await expectThumbOn(level.locator('.slide-thumb'), level.getByRole('radio', { name }), `AI 难度：${name}`)
    }

    // 两行两列
    await page.getByRole('button', { name: '显示与声音' }).click()
    const material = page.getByRole('radiogroup', { name: '棋盘材质' })
    for (const name of ['青石', '榧木', '胡桃', '跟随主题']) {
      await material.getByRole('radio', { name }).click()
      await expectThumbOn(material.locator('.slide-thumb'), material.getByRole('radio', { name }), `棋盘：${name}`)
    }
  })

  test('选中项自己仍然带底色（晚一拍才显）：守卫与探针从它身上读得到', async ({ page }) => {
    await page.goto('/')
    const level = page.getByRole('radiogroup', { name: 'AI 难度' })
    const target = level.getByRole('radio', { name: '专家' })
    const thumbColor = await level.locator('.slide-thumb').evaluate((el) => getComputedStyle(el).backgroundColor)

    await target.click()

    await expect.poll(() => target.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(thumbColor)
  })

  test('顶栏：当前页的底块跟着换页走，宽屏与手机宽度都压在当前项上', async ({ page }) => {
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 844 })
      await page.goto('/')
      const nav = page.getByRole('navigation', { name: '主导航' })
      for (const name of ['复盘', '教学', '残局', '对战']) {
        await nav.getByRole('button', { name, exact: true }).click()
        await expect(nav.getByRole('button', { name, exact: true })).toHaveAttribute('aria-current', 'page')
        await expectThumbOn(nav.locator('.slide-thumb'), nav.getByRole('button', { name, exact: true }), `${width} 宽：${name}`)
      }
    }
  })

  test('减少动态：滑块不滑，底色不等', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/')
    const level = page.getByRole('radiogroup', { name: 'AI 难度' })

    expect(await level.locator('.slide-thumb').evaluate((el) => getComputedStyle(el).transitionDuration)).toBe('0s')
    const delays = await level
      .getByRole('radio', { checked: true })
      .evaluate((el) => getComputedStyle(el).transitionDelay)
    expect(delays.split(',').every((value) => value.trim() === '0s')).toBe(true)
  })

  test('正常情况下滑块真的有过渡（上一条不是因为根本没写过渡才通过的）', async ({ page }) => {
    await page.goto('/')
    const level = page.getByRole('radiogroup', { name: 'AI 难度' })

    expect(await level.locator('.slide-thumb').evaluate((el) => getComputedStyle(el).transitionDuration)).toBe('0.2s')
    // 选中项的底色晚一个滑动时长才显
    const delays = await level
      .getByRole('radio', { checked: true })
      .evaluate((el) => getComputedStyle(el).transitionDelay)
    expect(delays.split(',').map((value) => value.trim())).toContain('0.2s')
  })
})

test.describe('换主题', () => {
  test('点主题键：主题换过去，换完页面照常能点', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' })
    await page.goto('/')
    const html = page.locator('html')
    await expect(html).not.toHaveClass(/dark/)

    // 跟随系统 → 浅色（没变，不过渡） → 深色（交叉淡化）
    const toggle = page.getByRole('banner').getByRole('button', { name: /^主题/ })
    await toggle.click()
    await toggle.click()
    await expect(html).toHaveClass(/dark/)

    // 过渡期间页面不接点击；它结束之后必须恢复——落一颗子证明
    await page.getByRole('radio', { name: '本地双人' }).click()
    await at(page, 7, 7).click()
    await expect(page.getByTestId(/^stone-/)).toHaveCount(1)
  })

  test('减少动态：主题照样换得过去，换完页面照常能点；过渡的两张快照不叠在一起', async ({ page, browserName }) => {
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
    await page.goto('/')
    const html = page.locator('html')

    // 过渡期间才有这两个伪元素。先把读数的钩子挂上：过渡一就绪就读一次它们的样式
    await page.evaluate(() => {
      const seen: string[] = []
      ;(window as unknown as { __vt: string[] }).__vt = seen
      const start = document.startViewTransition?.bind(document)
      if (start === undefined) return
      document.startViewTransition = ((update: () => void) => {
        const transition = start(update)
        void transition.ready
          .then(() => {
            const root = document.documentElement
            const older = getComputedStyle(root, '::view-transition-old(root)')
            const newer = getComputedStyle(root, '::view-transition-new(root)')
            seen.push(`${older.display}|${newer.mixBlendMode}|${newer.animationName}`)
          })
          .catch(() => {})
        return transition
      }) as typeof document.startViewTransition
    })

    const toggle = page.getByRole('banner').getByRole('button', { name: /^主题/ })
    await toggle.click()
    await toggle.click()
    await expect(html).toHaveClass(/dark/)

    // 钩子是在过渡的 `ready` 兑现时记数的，比「dark 类换上」晚一帧：Chrome 一定支持，等它真的记下来再读，
    // 否则紧跟着的这一读若落在那一帧里，拿到的还是空的（下面那条 toHaveLength(1) 就红了）
    if (browserName === 'chromium') {
      await expect.poll(() => page.evaluate(() => (window as unknown as { __vt: string[] }).__vt.length)).toBe(1)
    }
    // 不支持 View Transitions 的引擎里没有东西可读，是空的；支持的引擎里必须是「旧的不画、新的正常叠、没有动画」
    const seen = await page.evaluate(() => (window as unknown as { __vt: string[] }).__vt)
    for (const entry of seen) expect(entry).toBe('none|normal|none')
    // Chrome 一定支持：读不到东西说明上面的钩子没挂上，这条断言就在空转
    if (browserName === 'chromium') expect(seen).toHaveLength(1)

    await page.getByRole('radio', { name: '本地双人' }).click()
    await at(page, 7, 7).click()
    await expect(page.getByTestId(/^stone-/)).toHaveCount(1)
  })

  test('深色主题「跟随主题」的棋盘是灯下榧木；点选胡桃仍然压得过它', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.goto('/')
    const boardFace = () =>
      page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--c-board-a').trim())

    await expect(page.locator('html')).toHaveClass(/dark/)
    expect(await boardFace()).toBe('#b9975f')

    await page.getByRole('button', { name: '显示与声音' }).click()
    await page.getByRole('radiogroup', { name: '棋盘材质' }).getByRole('radio', { name: '胡桃' }).click()
    await expect.poll(boardFace).toBe('#7a5a3a')
  })

  test('盘上的标记跟盘面走：深色页面上，亮盘面用深色的强调色，暗盘面（胡桃）用亮的', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.goto('/')
    const read = (target: Locator) =>
      target.evaluate((el) => getComputedStyle(el).getPropertyValue('--c-accent').trim())
    const board = page.getByTestId('board')

    // 主题是界面挂载之后才落到 <html> 上的（`useThemeEffect`），而 <body> 一直都在：
    // 不等这一步，下面那一读可能赶在挂载之前，读到的是浅色那一套
    await expect(page.locator('html')).toHaveClass(/dark/)
    // 页面自己（按钮、导航）仍是深色主题的亮强调色
    expect(await read(page.locator('body'))).toBe('#58b9a1')
    // 灯下榧木是亮底：盘上换成浅色主题那一套
    expect(await read(board)).toBe('#1f6a5b')

    await page.getByRole('button', { name: '显示与声音' }).click()
    const material = page.getByRole('radiogroup', { name: '棋盘材质' })
    await material.getByRole('radio', { name: '胡桃' }).click()
    await expect.poll(() => read(board)).toBe('#58b9a1')
    await material.getByRole('radio', { name: '青石' }).click()
    await expect.poll(() => read(board)).toBe('#1f6a5b')
  })

  test('浅色页面上点选胡桃：盘上的标记换成亮的那一套', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' })
    await page.goto('/')
    const board = page.getByTestId('board')
    const read = () => board.evaluate((el) => getComputedStyle(el).getPropertyValue('--c-accent').trim())
    expect(await read()).toBe('#1f6a5b')

    await page.getByRole('button', { name: '显示与声音' }).click()
    await page.getByRole('radiogroup', { name: '棋盘材质' }).getByRole('radio', { name: '胡桃' }).click()

    await expect.poll(read).toBe('#58b9a1')
  })
})

test.describe('弹窗的退场', () => {
  test('关掉确认框：弹窗立刻不在了；影子出现过，播完自己消失', async ({ page }) => {
    await startLocalGame(page)
    await at(page, 7, 7).click()
    // 用回车打开，不用鼠标点：Safari 点按钮不给它焦点，那样「关掉后焦点还给谁」在各引擎里就不是同一件事了
    const restart = page.getByRole('button', { name: '重新开始' })
    await restart.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('dialog')).toBeVisible()

    // 影子只活 120ms，事后去查多半已经没了——先架好观察，再关
    await page.evaluate(() => {
      const seen = { count: 0, interactive: false }
      ;(window as unknown as { __ghost: typeof seen }).__ghost = seen
      new MutationObserver((records) => {
        for (const record of records) {
          for (const node of record.addedNodes) {
            if (!(node instanceof HTMLElement) || !node.classList.contains('motion-leave')) continue
            seen.count += 1
            seen.interactive ||=
              !node.inert || node.querySelector('[role], [data-testid], [id]') !== null || getComputedStyle(node).pointerEvents !== 'none'
          }
        }
      }).observe(document.body, { childList: true })
    })
    await page.keyboard.press('Escape')

    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect.poll(() => page.evaluate(() => (window as unknown as { __ghost: { count: number } }).__ghost.count)).toBe(1)
    expect(await page.evaluate(() => (window as unknown as { __ghost: { interactive: boolean } }).__ghost.interactive)).toBe(false)
    await expect(page.locator('.motion-leave')).toHaveCount(0)
    // 焦点照旧还给打开它的按钮，不被影子拖住
    await expect(restart).toBeFocused()
  })

  test('减少动态：影子不显形', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await startLocalGame(page)
    await at(page, 7, 7).click()
    await page.getByRole('button', { name: '重新开始' }).click()
    await expect(page.getByRole('dialog')).toBeVisible()

    await page.evaluate(() => {
      const seen: string[] = []
      ;(window as unknown as { __ghostStyle: string[] }).__ghostStyle = seen
      new MutationObserver((records) => {
        for (const record of records) {
          for (const node of record.addedNodes) {
            if (!(node instanceof HTMLElement) || !node.classList.contains('motion-leave')) continue
            const style = getComputedStyle(node)
            seen.push(`${style.opacity}|${style.animationName}`)
          }
        }
      }).observe(document.body, { childList: true })
    })
    await page.keyboard.press('Escape')

    await expect
      .poll(() => page.evaluate(() => (window as unknown as { __ghostStyle: string[] }).__ghostStyle))
      .toEqual(['0|none'])
    await expect(page.locator('.motion-leave')).toHaveCount(0)
  })
})

test.describe('终局时棋盘不压暗', () => {
  /** 洞与棋盘容器的偏差（像素）；高度按「多留 4px」算 */
  async function holeOffset(page: Page): Promise<number> {
    return page.evaluate(() => {
      const hole = document.querySelector('[data-testid="modal-spotlight"]')!.getBoundingClientRect()
      const board = document.querySelector('[data-testid="board"]')!.closest('.aspect-square')!.getBoundingClientRect()
      return Math.max(
        Math.abs(hole.top - board.top),
        Math.abs(hole.left - board.left),
        Math.abs(hole.width - board.width),
        Math.abs(hole.height - 4 - board.height),
      )
    })
  }

  for (const [width, height, boardScrolls] of [
    [1440, 900, false],
    // 768 档视口改矮（原 1024）：第七轮去掉右栏 flex-1、终局不出空的 AI 提示后，768×1024 的终局页面只比视口长约 100px。
    // 但缩放前后高都要大于宽：横着的窗口从第八轮起归手机横屏（下面最后一档），不是单栏。
    [768, 840, true],
    // 390 档同理改矮（原 844）：Firefox 字形偏宽，终局页面在 390×844 下缩放后只剩约 27px 可滚
    [390, 760, true],
    // 缩到 728×700 时从两栏换成手机横屏：棋盘固定在左，页面滚了它也不动
    [768, 760, false],
  ] as const) {
    test(`${width}×${height}：洞压在棋盘上，缩放窗口、滚动页面之后仍然压着`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await playNineMoveWin(page)

      expect(await holeOffset(page), '初始').toBeLessThanOrEqual(1)

      await page.setViewportSize({ width: width - 40, height: height - 60 })
      await expect.poll(() => holeOffset(page), { message: '缩放窗口之后' }).toBeLessThanOrEqual(1)

      // 落子时页面可能已经自己滚到底，先回到顶上，不然剩下的余量不够滚
      await page.evaluate(() => window.scrollTo(0, 0))
      const before = await page.getByTestId('board').boundingBox()
      // 鼠标挪到页面左上角空处再滚：矮视口里终局弹窗压在刚点过的棋盘位置上，滚轮停在弹窗上会被它的 overscroll-contain 吃掉
      await page.mouse.move(4, 4)
      await page.mouse.wheel(0, 160)
      // 单栏布局里页面比视口长，棋盘必须真的被滚走了一段——否则下面量的还是初始位置
      if (boardScrolls) {
        await expect
          .poll(async () => (before?.y ?? 0) - ((await page.getByTestId('board').boundingBox())?.y ?? 0), {
            message: '页面没有滚动，这一步没在量「滚动之后」',
          })
          .toBeGreaterThan(40)
      }
      await expect.poll(() => holeOffset(page), { message: '滚动之后' }).toBeLessThanOrEqual(1)
    })
  }

  test('洞里只是不压暗：点它落不了子，焦点不会落到棋盘上，弹窗也不会被点掉', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await playNineMoveWin(page)
    const stones = await page.getByTestId(/^stone-/).count()

    const board = await page.getByTestId('board').boundingBox()
    expect(board).not.toBeNull()
    if (board === null) return
    // 棋盘左上角一带的空位。先问浏览器「这个点归谁」：必须是遮罩，不是棋盘——
    // 终局后的棋盘本来就不接落子，光看「没落下子」分辨不出洞有没有把点击漏过去
    const point = { x: board.x + board.width * 0.2, y: board.y + board.height * 0.2 }
    const owner = await page.evaluate(({ x, y }) => {
      const hit = document.elementFromPoint(x, y)
      return {
        inBoard: hit?.closest('[data-testid="board"]') != null,
        isOverlay: hit === document.querySelector('[role="dialog"]')?.parentElement,
      }
    }, point)
    expect(owner).toEqual({ inBoard: false, isOverlay: true })
    await page.mouse.click(point.x, point.y)

    await expect(page.getByRole('dialog')).toBeVisible()
    await expect(page.getByTestId(/^stone-/)).toHaveCount(stones)
    // 点的是遮罩（不可聚焦），焦点按浏览器的规矩退回 body——和点遮罩的其他地方一样；
    // 要紧的是它没有落到洞底下的棋盘格上，而且下一次 Tab 仍然回到弹窗里
    expect(await page.evaluate(() => document.activeElement?.closest('[data-testid="board"]') ?? null)).toBeNull()
    await page.keyboard.press('Tab')
    expect(await page.evaluate(() => document.activeElement?.closest('[role="dialog"]') !== null)).toBe(true)
  })

  test('弹窗在洞那一层之上：它自己没有被压暗', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await playNineMoveWin(page)

    // 弹窗正中的那个点，最上面的元素属于弹窗，而不是压暗层
    const hit = await page.getByRole('dialog').evaluate((dialog) => {
      const r = dialog.getBoundingClientRect()
      // 压暗层不接点击，`elementFromPoint` 看不到它；这里比的是绘制次序：
      // 压暗层的 z-index 必须是负的（落在遮罩这个层叠上下文的最底下）
      const layer = document.querySelector<HTMLElement>('[data-testid="modal-spotlight"]')!
      return {
        top: document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('[role="dialog"]') !== null,
        layerZ: Number(getComputedStyle(layer).zIndex),
      }
    })
    expect(hit.top).toBe(true)
    expect(hit.layerZ).toBeLessThan(0)
  })

  test('别的弹窗不留洞，照旧整页压暗', async ({ page }) => {
    await startLocalGame(page)
    await at(page, 7, 7).click()
    await page.getByRole('button', { name: '重新开始' }).click()

    await expect(page.getByRole('dialog')).toBeVisible()
    await expect(page.getByTestId('modal-spotlight')).toHaveCount(0)
  })
})

test.describe('第一次点击不等音频', () => {
  /** 记下每次创建音频上下文时在做什么：有没有手势、是不是正在某个手势的回调里。 */
  async function logAudio(page: Page): Promise<void> {
    await page.addInitScript(() => {
      const log: Array<{ afterGesture: boolean; duringGesture: boolean }> = []
      ;(window as unknown as { __audio: typeof log }).__audio = log
      let seen = false
      let inGesture = false
      for (const type of ['pointerdown', 'pointerup', 'click']) {
        // 捕获阶段最早、冒泡阶段最晚：两者之间就是「这个事件的回调正在跑」
        window.addEventListener(type, () => (seen = inGesture = true), { capture: true })
        window.addEventListener(type, () => queueMicrotask(() => (inGesture = false)))
      }
      const Native = window.AudioContext
      window.AudioContext = class extends Native {
        constructor(options?: AudioContextOptions) {
          super(options)
          log.push({ afterGesture: seen, duringGesture: inGesture })
        }
      }
    })
  }
  const audioLog = (page: Page) =>
    page.evaluate(
      () => (window as unknown as { __audio: Array<{ afterGesture: boolean; duringGesture: boolean }> }).__audio,
    )

  test('音频上下文趁页面闲着就建好，第一颗子落下时不再创建', async ({ page }) => {
    await logAudio(page)
    await page.goto('/')
    await expect.poll(async () => (await audioLog(page)).length).toBe(1)

    await at(page, 7, 7).click()
    await expect(page.getByTestId(/^stone-/)).toHaveCount(2)

    expect(await audioLog(page)).toEqual([{ afterGesture: false, duringGesture: false }])
  })

  test('手势来得比空闲还早：不在手势回调里同步创建', async ({ page }) => {
    await logAudio(page)
    // 让「页面闲下来」永远不来，只剩第一次手势这条路。两个一起换：WebKit 两个都没有
    await page.addInitScript(() => {
      window.requestIdleCallback = () => 0
      window.cancelIdleCallback = () => {}
    })
    await page.goto('/')
    await at(page, 7, 7).click()
    await expect(page.getByTestId(/^stone-/)).not.toHaveCount(0)

    await expect.poll(async () => (await audioLog(page)).length).toBe(1)
    expect(await audioLog(page), '音频上下文是在手势回调里同步创建的').toEqual([
      { afterGesture: true, duringGesture: false },
    ])
  })

  test('声音关着：一次也不创建', async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem(
        'gomoku-lab:settings',
        JSON.stringify({ state: { soundEnabled: false } }),
      )
      let count = 0
      const Native = window.AudioContext
      window.AudioContext = class extends Native {
        constructor(options?: AudioContextOptions) {
          super(options)
          count += 1
          ;(window as unknown as { __audioCount: number }).__audioCount = count
        }
      }
    })
    await page.goto('/')
    await page.getByRole('radio', { name: '本地双人' }).click()
    await at(page, 7, 7).click()
    await at(page, 8, 8).click()
    await expect(page.getByTestId(/^stone-/)).toHaveCount(2)

    expect(await page.evaluate(() => (window as unknown as { __audioCount?: number }).__audioCount ?? 0)).toBe(0)
  })
})

test.describe('列表行', () => {
  test('悬停时行尾的箭头前移 2px，行高不变', async ({ page }) => {
    await page.goto('/learn')
    const row = page.getByRole('button', { name: /^基本规则/ })
    const arrow = row.locator('span[aria-hidden="true"]').last()
    const before = await rect(row)
    const restX = (await rect(arrow)).x

    await row.hover()

    await expect.poll(async () => (await rect(arrow)).x - restX).toBeCloseTo(2, 0)
    expect((await rect(row)).height).toBe(before.height)
  })

  test('减少动态：悬停时箭头不动', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/learn')
    const row = page.getByRole('button', { name: /^基本规则/ })
    const arrow = row.locator('span[aria-hidden="true"]').last()
    const restX = (await rect(arrow)).x

    await row.hover()
    // 行的悬停底色先变了，说明悬停已经生效；这时箭头仍在原处
    await expect.poll(() => row.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)')
    await page.waitForTimeout(250)

    expect((await rect(arrow)).x).toBe(restX)
  })
})
