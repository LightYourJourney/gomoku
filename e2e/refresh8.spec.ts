import { expect, test, type Page } from '@playwright/test'
import { BLACK, type Point } from '../src/core/types'
import { applyEdit, createPosition } from '../src/core/position'
import { createPositionShare } from '../src/sharing/link'
import { seedGameRecords } from './helpers/seed'

/**
 * 第八轮：矮横屏的棋盘不小于 320px（`docs/ui-redesign/V8_LANDSCAPE_BOARD.md`，验收表见第四节）。
 * 手机横屏下棋盘固定在左，顶栏、工具栏、状态与面板全在右列。
 */

/** WebKit 的棋盘高比宽多约 2px（同 `layout.spec.ts` 的 `pixelTolerance`）。 */
function pixelTolerance(): number {
  return test.info().project.name.includes('webkit') ? 3 : 1
}

const MIN_BOARD = 320

/** 手机横屏这一档的代表视口（Playwright 与真机横屏的可视区）；最后一个是这一档最窄的宽度。 */
const LANDSCAPE = [
  [844, 390],
  [734, 343],
  [667, 375],
  [640, 360],
  [900, 490],
  [560, 500],
] as const

interface Box {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

async function boardBox(page: Page): Promise<Box> {
  const board = page.getByTestId('board')
  await expect(board).toBeVisible()
  return (await board.boundingBox())!
}

function expectBigSquare(board: Box, label: string): void {
  expect(board.width, `${label}：棋盘只有 ${board.width}px 宽`).toBeGreaterThanOrEqual(MIN_BOARD)
  expect(Math.abs(board.width - board.height), `${label}：棋盘不是正方形`).toBeLessThanOrEqual(pixelTolerance())
}

async function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(() =>
    Math.max(
      document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ...[...document.querySelectorAll('main, main aside, header')].map((node) => node.scrollWidth - node.clientWidth),
    ),
  )
}

/** 右列里从上到下的几块：顶栏、页面工具栏（对战页没有）、正文里除棋盘容器以外的各块。 */
async function rightColumn(page: Page): Promise<{ name: string; left: number; right: number; top: number; bottom: number }[]> {
  return page.evaluate(() => {
    const main = document.querySelector('main')!
    const column = main.querySelector('[data-testid="battle-center-column"]')
    const parts: [string, Element][] = [['顶栏', document.querySelector('header')!]]
    const toolbar = main.previousElementSibling
    if (toolbar !== null && toolbar.tagName === 'DIV') parts.push(['工具栏', toolbar])
    if (column !== null) {
      for (const child of column.children) {
        if (child.querySelector('[data-testid="board"]') === null) parts.push(['中列', child])
      }
    }
    for (const aside of main.querySelectorAll(':scope > aside')) parts.push(['侧栏', aside])
    return parts
      .map(([name, node]) => {
        const rect = node.getBoundingClientRect()
        return { name, left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom }
      })
      .filter((rect) => rect.bottom > rect.top)
  })
}

async function expectLandscapeLayout(page: Page, width: number, height: number): Promise<void> {
  const label = `${width}×${height}`
  const board = await boardBox(page)
  expectBigSquare(board, label)
  expect(board.x, `${label}：棋盘出了左沿`).toBeGreaterThanOrEqual(0)
  expect(board.y, `${label}：棋盘出了上沿`).toBeGreaterThanOrEqual(0)
  expect(board.x + board.width, `${label}：棋盘出了右沿`).toBeLessThanOrEqual(width)
  expect(board.y + board.height, `${label}：棋盘出了下沿`).toBeLessThanOrEqual(height)

  const parts = await rightColumn(page)
  expect(parts.length, `${label}：右列没量到东西`).toBeGreaterThanOrEqual(2)
  for (const part of parts) {
    expect(part.left, `${label}：${part.name}没在棋盘右侧`).toBeGreaterThanOrEqual(board.x + board.width)
    expect(part.right, `${label}：${part.name}出了视口`).toBeLessThanOrEqual(width + 0.5)
  }
  // 从上到下互不压盖（中列里的几块按视觉位置排：状态、提示、操作栏）
  const stacked = [...parts].sort((a, b) => a.top - b.top)
  for (let i = 1; i < stacked.length; i += 1) {
    expect(stacked[i]!.top, `${label}：${stacked[i]!.name}压在${stacked[i - 1]!.name}上`).toBeGreaterThanOrEqual(
      stacked[i - 1]!.bottom - 0.5,
    )
  }
  expect(await horizontalOverflow(page), `${label}：横向溢出`).toBeLessThanOrEqual(0)

  // 右列与工具栏的下边线不叠成双线
  const borders = await page
    .locator('main > aside')
    .evaluateAll((nodes) => nodes.map((node) => getComputedStyle(node).borderTopWidth))
  if ((await page.locator('[data-testid="battle-center-column"]').count()) === 0) {
    expect(borders, `${label}：侧栏上沿的线与工具栏叠成双线`).toEqual(['0px'])
  }

  // 滚到底：垫高正文保证这一页一定能滚，棋盘纹丝不动
  await page.evaluate(() => {
    const spacer = document.createElement('div')
    spacer.style.flex = 'none'
    spacer.style.height = '1500px'
    const main = document.querySelector('main')!
    main.append(spacer)
    window.scrollTo(0, document.documentElement.scrollHeight)
  })
  expect(await page.evaluate(() => window.scrollY), `${label}：页面没滚动，下面的断言是空转`).toBeGreaterThan(100)
  expect(await page.getByTestId('board').boundingBox(), `${label}：右列滚动后棋盘动了`).toEqual(board)
}

async function openLessonPractice(page: Page): Promise<void> {
  await page.goto('/learn/rules')
  const next = page.getByRole('button', { name: '下一步' })
  await next.click()
  await next.click()
  await page.getByRole('button', { name: '进入练习 →' }).click()
  await expect(page.getByTestId('board')).toBeVisible()
}

const RECORD = {
  schemaVersion: 1,
  moves: [
    { x: 7, y: 7 },
    { x: 7, y: 8 },
    { x: 8, y: 7 },
    { x: 8, y: 8 },
  ],
  firstPlayer: 1,
  mode: 'pvp',
  humanColor: 1,
  difficulty: 'easy',
  resignedBy: 1,
}

function positionToken(): string {
  const position = applyEdit(createPosition(BLACK), { x: 7, y: 7 }, 'black')
  const share = createPositionShare(position, null)
  if (!share.ok) throw new Error('分享链接生成失败')
  return share.token
}

/** 六种带棋盘的页面：`setup` 只跑一次（造数据），`open` 每个视口重新进一次。 */
const BOARD_PAGES: ReadonlyArray<{
  readonly name: string
  readonly setup?: (page: Page) => Promise<void>
  readonly open: (page: Page) => Promise<void>
}> = [
  {
    name: '对战页',
    open: async (page) => {
      await page.goto('/')
    },
  },
  { name: '课程练习', open: openLessonPractice },
  {
    name: '残局题',
    open: async (page) => {
      await page.goto('/puzzles/win-h')
    },
  },
  {
    name: '回放',
    setup: (page) => seedGameRecords(page, [RECORD]),
    open: async (page) => {
      await page.goto('/review/1')
      await expect(page.getByTestId('move-counter')).toBeVisible()
    },
  },
  {
    name: '编辑器',
    open: async (page) => {
      await page.goto('/review/editor')
    },
  },
  {
    name: '分享预览',
    open: async (page) => {
      await page.goto(`/#share=${positionToken()}`)
      await expect(page.getByTestId('share-kind')).toBeVisible()
    },
  },
]

test.describe('手机横屏：有棋盘的页面', () => {
  for (const { name, setup, open } of BOARD_PAGES) {
    test(`${name}：棋盘 ≥320 在左、整块可见，其余在右，滚动时棋盘不动`, async ({ page }) => {
      test.setTimeout(90_000)
      await setup?.(page)
      for (const [width, height] of LANDSCAPE) {
        await page.setViewportSize({ width, height })
        // 先离开再进，免得同地址的 `goto` 只是一次片段跳转、沿用上一个视口里垫高过的正文
        await page.goto('about:blank')
        await open(page)
        await expectLandscapeLayout(page, width, height)
      }
    })
  }

  /* 窗口比棋盘高出一截时，操作栏跟着棋盘的底边走，不掉到窗口最底下 */
  for (const [width, height] of [
    [844, 390],
    [700, 620],
  ] as const) {
    test(`@${width}×${height} 对战页：操作栏与棋盘底边齐平`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.goto('/')
      const board = await boardBox(page)
      const bar = (await page.getByRole('group', { name: '对局操作' }).boundingBox())!
      expect(Math.abs(bar.y + bar.height - (board.y + board.height))).toBeLessThanOrEqual(4)
    })
  }

  test('课程练习的工具栏：「课程列表」四个字收给读屏，课名与翻页键都在视口里', async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 360 })
    await openLessonPractice(page)
    const back = page.getByRole('button', { name: '← 课程列表' })
    expect((await back.boundingBox())!.width, '「课程列表」还占着工具栏').toBeLessThanOrEqual(48)
    await expect(page.getByRole('button', { name: '回到讲解' })).toBeInViewport({ ratio: 1 })
  })

  /* 右列比竖屏手机还窄：课名要整个读得到，翻页键放不下就另起一行 */
  for (const [width, height] of [
    [640, 360],
    [568, 320],
  ] as const) {
    test(`@${width}×${height} 课程讲解的工具栏：课名不截断，页码与按钮不折字`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.goto('/learn/combo')
      await page.getByRole('button', { name: '下一步' }).click()
      await expect(page.getByTestId('board')).toBeVisible()
      const title = page.getByRole('heading', { level: 1 })
      expect(await title.evaluate((node) => node.scrollWidth - node.clientWidth), '课名被截断了').toBeLessThanOrEqual(0)
      expect((await page.locator('main').locator('xpath=preceding-sibling::div[1]/span').boundingBox())!.height).toBeLessThan(24)
      for (const name of ['← 课程列表', '上一步', '下一步']) {
        const button = page.getByRole('button', { name })
        await expect(button).toBeInViewport({ ratio: 1 })
        expect((await button.boundingBox())!.height, `「${name}」折成两行了`).toBeLessThan(44)
      }
      expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0)
    })
  }

  test('@640×360 残局题的工具栏：长题名不截断', async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 360 })
    await page.goto('/puzzles/double-four')
    await expect(page.getByTestId('board')).toBeVisible()
    const title = page.getByRole('heading', { level: 1 })
    expect(await title.evaluate((node) => node.scrollWidth - node.clientWidth), '题名被截断了').toBeLessThanOrEqual(0)
    await expect(page.getByRole('button', { name: '← 残局列表' })).toBeInViewport({ ratio: 1 })
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0)
  })
})

test.describe('手机横屏的顶栏', () => {
  const nav = (page: Page) => page.getByRole('navigation', { name: '主导航' })
  const theme = (page: Page) => page.getByRole('button', { name: /^主题：/ })
  const mark = (page: Page) => page.locator('header svg[viewBox="0 0 28 28"]')

  async function expectLabelsFit(page: Page): Promise<void> {
    const items = await nav(page)
      .getByRole('button')
      .evaluateAll((buttons) => buttons.map((button) => [button.scrollWidth, button.clientWidth]))
    expect(items).toHaveLength(4)
    for (const [scroll, client] of items) expect(scroll, '导航标签放不下自己那一格').toBeLessThanOrEqual(client!)
  }

  for (const [width, height, withMark] of [
    [844, 390, true],
    [734, 343, true],
    [900, 490, true],
    [667, 375, false],
    [640, 360, false],
  ] as const) {
    test(`@${width}×${height}：一行，导航吃满中间，品牌图形${withMark ? '在' : '收起'}，字标只给读屏`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.goto('/')
      const n = (await nav(page).boundingBox())!
      const t = (await theme(page).boundingBox())!
      expect(Math.abs(n.y + n.height / 2 - (t.y + t.height / 2)), '导航与主题按钮不在同一行').toBeLessThan(4)
      expect(t.x - (n.x + n.width), '导航没吃满中间的宽度').toBeLessThan(24)
      expect(t.x - (n.x + n.width), '导航压到主题按钮上了').toBeGreaterThanOrEqual(0)
      if (withMark) await expect(mark(page)).toBeVisible()
      else await expect(mark(page)).toBeHidden()
      const title = (await page.locator('header [data-title-font]').boundingBox())!
      expect(title.width, '字标没收成只给读屏').toBeLessThanOrEqual(1)
      await expectLabelsFit(page)
      expect((await page.getByRole('banner').boundingBox())!.height).toBeLessThan(72)
    })
  }

  test('@568×320：右列太窄，导航另起一行', async ({ page }) => {
    await page.setViewportSize({ width: 568, height: 320 })
    await page.goto('/')
    const n = (await nav(page).boundingBox())!
    const t = (await theme(page).boundingBox())!
    expect(n.y, '导航没有另起一行').toBeGreaterThanOrEqual(t.y + t.height - 1)
    expect(n.x, '导航没在棋盘右边').toBeGreaterThanOrEqual((await boardBox(page)).x + (await boardBox(page)).width)
    await expectLabelsFit(page)
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0)
  })

  test('@640×360 分享预览没有导航：品牌图形留着', async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 360 })
    await page.goto(`/#share=${positionToken()}`)
    await expect(page.getByTestId('share-kind')).toBeVisible()
    await expect(nav(page)).toHaveCount(0)
    await expect(mark(page)).toBeVisible()
  })
})

test.describe('没有棋盘的页面照旧', () => {
  async function expectFullWidthHeader(page: Page, label: string): Promise<void> {
    await expect(page.getByTestId('board')).toHaveCount(0)
    const header = (await page.getByRole('banner').boundingBox())!
    expect(header.x, `${label}：顶栏没从左沿开始`).toBeLessThanOrEqual(0.5)
    expect(header.y, `${label}：顶栏不在顶上`).toBeLessThanOrEqual(0.5)
    expect(header.width, `${label}：顶栏没通栏`).toBeGreaterThanOrEqual(843)
  }

  test('@844×390：三个列表页与纯文字讲解步骤，顶栏通栏在上', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 })
    for (const [path, title] of [
      ['/learn', '互动教学'],
      ['/puzzles', '残局挑战'],
      ['/review', '复盘'],
    ] as const) {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(title)
      await expectFullWidthHeader(page, title)
    }

    await page.goto('/learn/rules')
    const next = page.getByRole('button', { name: '下一步' })
    await next.click()
    await next.click()
    await expect(page.getByRole('heading', { level: 2, name: '下满没人赢就是和棋' })).toBeVisible()
    await expectFullWidthHeader(page, '纯文字讲解')
    // 翻回有棋盘的一步，棋盘回到左边、顶栏让到右边
    await page.getByRole('button', { name: '上一步' }).click()
    const board = await boardBox(page)
    expect((await page.getByRole('banner').boundingBox())!.x).toBeGreaterThanOrEqual(board.x + board.width)
  })
})

test.describe('单列与矮的桌面窗口', () => {
  for (const [width, height] of [
    [400, 600],
    [472, 422],
  ] as const) {
    test(`@${width}×${height} 单列：对战、编辑器、残局题的棋盘 ≥320`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      for (const path of ['/', '/review/editor', '/puzzles/win-h']) {
        await page.goto(path)
        expectBigSquare(await boardBox(page), `${path} @${width}×${height}`)
        expect(await horizontalOverflow(page), `${path}：横向溢出`).toBeLessThanOrEqual(0)
      }
    })
  }

  test('@1280×400：二级页面的棋盘 ≥320，正文自己滚', async ({ page }) => {
    test.setTimeout(90_000)
    await page.setViewportSize({ width: 1280, height: 400 })
    for (const { name, setup, open } of BOARD_PAGES.slice(1)) {
      await setup?.(page)
      await open(page)
      const board = await boardBox(page)
      expectBigSquare(board, `${name} @1280×400`)
      // 放不下的部分靠正文滚出来，整页不滚
      const main = page.locator('main')
      await main.evaluate((node) => (node.scrollTop = node.scrollHeight))
      const after = await boardBox(page)
      expect(after.y + after.height, `${name}：滚到底仍看不到棋盘下沿`).toBeLessThanOrEqual(400)
      expect(await page.evaluate(() => window.scrollY), `${name}：整页滚了`).toBe(0)
      expect(await horizontalOverflow(page), `${name}：横向溢出`).toBeLessThanOrEqual(0)
    }
  })
})

test('右列滚下去之后用方向键移动棋盘焦点，页面不跳', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 })
  await page.goto('/')
  // 正文挂载之后会接走焦点（`useFocusOnMount`），比棋盘出现晚一拍：先等它拿到，再把焦点交给棋盘
  await expect(page.getByRole('main')).toBeFocused()
  const start = page.getByTestId('intersection-7-7')
  await start.focus()
  await page.evaluate(() => window.scrollTo(0, 200))
  const scrolled = await page.evaluate(() => window.scrollY)
  expect(scrolled, '页面没滚动，这条等于没测').toBeGreaterThan(100)
  // 一路走到最上面一行：顶栏若被当成压在棋盘上方，这里会把页面往回拉
  for (let row = 6; row >= 0; row -= 1) {
    await page.keyboard.press('ArrowUp')
    await expect(page.getByTestId(`intersection-7-${row}`)).toBeFocused()
  }
  expect(await page.evaluate(() => window.scrollY)).toBe(scrolled)
})

test('@844×390 根字号 200%：棋盘大小不变，没有横向溢出', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 })
  await page.goto('/')
  const before = await boardBox(page)
  expectBigSquare(before, '默认字号')
  await page.addStyleTag({ content: 'html { font-size: 32px }' })
  await expect.poll(async () => (await page.getByRole('banner').boundingBox())!.height).toBeGreaterThan(100)
  const after = await boardBox(page)
  expect(Math.abs(after.width - before.width)).toBeLessThanOrEqual(pixelTolerance())
  expect(Math.abs(after.height - before.height)).toBeLessThanOrEqual(pixelTolerance())
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0)
})

test('@844×390：规则浮层在右列里，不被固定的棋盘盖住', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 })
  await page.goto('/')
  const board = await boardBox(page)
  expectBigSquare(board, '844×390')
  await page.getByRole('button', { name: '规则与快捷键' }).click()
  const button = page.getByRole('button', { name: '去教学' }).first()
  await expect(button).toBeVisible()
  const panel = page.locator(`#${await page.getByRole('button', { name: '规则与快捷键' }).getAttribute('aria-controls')}`)
  const box = (await panel.boundingBox())!
  expect(box.x, '浮层伸到棋盘上了').toBeGreaterThanOrEqual(board.x + board.width)
  expect(box.x + box.width).toBeLessThanOrEqual(844)
  // 四角与中心最上层的元素都还是浮层自己
  const covered = await panel.evaluate((node) => {
    const rect = node.getBoundingClientRect()
    const points = [
      [rect.left + 4, rect.top + 4],
      [rect.right - 4, rect.top + 4],
      [rect.left + 4, rect.bottom - 4],
      [rect.right - 4, rect.bottom - 4],
      [rect.left + rect.width / 2, rect.top + rect.height / 2],
    ]
    return points.filter(([x, y]) => !node.contains(document.elementFromPoint(x!, y!))).length
  })
  expect(covered, '浮层有地方被别的东西盖住').toBe(0)
})

/** 轮到黑方、下在天元即成五的双人残局。 */
const ONE_FROM_WIN: readonly Point[] = [3, 4, 5, 6].flatMap((x) => [
  { x, y: 7 },
  { x, y: 9 },
])

for (const [width, height] of [
  [844, 390],
  [667, 375],
  [640, 360],
] as const) {
  test(`@${width}×${height}：终局弹窗停在棋盘右侧，不压棋盘`, async ({ page }) => {
    await page.addInitScript((moves) => {
      window.localStorage.setItem(
        'gomoku-lab:session',
        JSON.stringify({
          schemaVersion: 3,
          moves,
          firstPlayer: 1,
          mode: 'pvp',
          humanColor: 1,
          difficulty: 'easy',
          resignedBy: null,
        }),
      )
    }, ONE_FROM_WIN)
    await page.setViewportSize({ width, height })
    await page.goto('/')
    const board = await boardBox(page)
    expectBigSquare(board, `${width}×${height}`)
    await page.getByTestId('intersection-7-7').click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    // 存档结果那一行后到，等它出来再量（弹窗会变高）
    await expect(dialog).toContainText(/已存入棋谱库|已存入本次会话/, { timeout: 10_000 })
    await expect
      .poll(async () => (await dialog.boundingBox())!.x, { message: '弹窗没停到棋盘右侧' })
      .toBeGreaterThanOrEqual(board.x + board.width)
    const box = (await dialog.boundingBox())!
    expect(box.x + box.width).toBeLessThanOrEqual(width)
    expect(box.y).toBeGreaterThanOrEqual(0)
    expect(box.y + box.height).toBeLessThanOrEqual(height)
    // 弹窗里的键都放得下：不横向滚动
    expect(await dialog.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(0)
  })
}
