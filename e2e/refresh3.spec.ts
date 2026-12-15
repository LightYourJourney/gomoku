import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { expect, test, type Page } from '@playwright/test'

import { PUZZLES } from '../src/learn/puzzles'
import { seedLongGame } from './helpers/longGame'
import { seedGameRecords } from './helpers/seed'

/**
 * UI/UX 第三轮（手谈与棋谱）在真实浏览器里才验得了的那部分：
 * 动画事件、触控几何、字体加载、localStorage 往返、下载下来的文件。
 * 方案与每一步的验收口径见 `docs/ui-redesign/V3_HAND_AND_KIFU.md`。
 */

const SETTINGS_KEY = 'gomoku-lab:settings'

const FONT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../src/assets/fonts')
const FONT_MANIFEST = JSON.parse(readFileSync(resolve(FONT_DIR, 'title-serif.json'), 'utf8')) as {
  bytes: number
  sha256: string
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (window.sessionStorage.getItem('e2e-fresh') === null) {
      window.localStorage.clear()
      window.sessionStorage.setItem('e2e-fresh', '1')
    }
  })
})

async function startLocalGame(page: Page): Promise<void> {
  await page.goto('/')
  await page.getByRole('radio', { name: '本地双人' }).click()
}

const at = (page: Page, x: number, y: number) => page.getByTestId(`intersection-${x}-${y}`)

/** 九手、黑棋竖着成五；终局后停在对战页（弹窗已关）。 */
async function playNineMoveWin(page: Page): Promise<void> {
  await startLocalGame(page)
  const moves: Array<[number, number]> = [
    [7, 7], [8, 7], [7, 8], [8, 8], [7, 9], [8, 9], [7, 10], [9, 9], [7, 11],
  ]
  for (const [x, y] of moves) await at(page, x, y).click()
  await expect(page.getByRole('dialog')).toContainText('黑方获胜')
  await page.getByRole('button', { name: '看看棋盘' }).click()
}

test.describe('悔棋：被拿掉的子有离场', () => {
  test('棋子数立刻是对的；影子出现过，播完自己消失', async ({ page }) => {
    await startLocalGame(page)
    await at(page, 7, 7).click()
    await at(page, 8, 8).click()
    await expect(page.getByTestId(/^stone-/)).toHaveCount(2)

    // 影子只活 140ms，事后去查多半已经没了——先架好观察，再点悔棋
    await page.evaluate(() => {
      const seen = { ghost: false }
      ;(window as unknown as { __ghostSeen: typeof seen }).__ghostSeen = seen
      new MutationObserver(() => {
        if (document.querySelector('[data-testid="board-ghosts"] .motion-stone-lift') !== null) seen.ghost = true
      }).observe(document.querySelector('[data-testid="board"]')!, { childList: true, subtree: true })
    })
    await page.getByRole('button', { name: '悔棋' }).click()

    await expect(page.getByTestId(/^stone-/)).toHaveCount(1)
    // 真浏览器里的 `animationend` 把影子清掉（jsdom 里那个事件的名字都不一样，单测替不了这一步）
    await expect(page.getByTestId('board-ghosts')).toHaveCount(0)
    expect(
      await page.evaluate(() => (window as unknown as { __ghostSeen: { ghost: boolean } }).__ghostSeen.ghost),
      '悔棋之后没有出现过离场的影子',
    ).toBe(true)
  })

  test('系统开了「减少动态效果」：影子不显形', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await startLocalGame(page)
    await at(page, 7, 7).click()
    await at(page, 8, 8).click()
    await page.getByRole('button', { name: '悔棋' }).click()
    await expect(page.getByTestId(/^stone-/)).toHaveCount(1)

    // 动画被关掉后没有 `animationend`，影子留在 DOM 里等下一次盘面变化；它必须是看不见的
    const opacities = await page
      .locator('[data-testid="board-ghosts"] circle')
      .evaluateAll((circles) => circles.map((circle) => getComputedStyle(circle).opacity))
    expect(opacities).toEqual(['0'])
  })
})

test.describe('落子前确认', () => {
  test('默认关；在设置里打开后：第一下只放预览，再点同一处才落子，刷新后仍开着', async ({ page }) => {
    await startLocalGame(page)
    await at(page, 7, 7).click()
    await expect(page.getByTestId(/^stone-/)).toHaveCount(1)

    await page.getByRole('button', { name: /显示与声音/ }).click()
    await page.getByRole('switch', { name: /落子前确认/ }).click()

    await at(page, 8, 8).click()
    await expect(page.getByTestId('pending-stone')).toBeVisible()
    await expect(page.getByTestId(/^stone-/)).toHaveCount(1)
    await expect(page.getByTestId('pending-announcer')).toHaveText('已选 I7，再按一次落子')

    // 点别处：预览挪过去，还是不落子
    await at(page, 9, 9).click()
    await expect(page.getByTestId(/^stone-/)).toHaveCount(1)
    await expect(page.getByTestId('pending-announcer')).toHaveText('已选 J6，再按一次落子')

    await at(page, 9, 9).click()
    await expect(page.getByTestId(/^stone-/)).toHaveCount(2)
    await expect(page.getByTestId('stone-9-9')).toHaveAttribute('data-player', '2')
    await expect(page.getByTestId('pending-stone')).toHaveCount(0)

    await page.reload()
    await at(page, 3, 3).click()
    await expect(page.getByTestId('pending-stone')).toBeVisible()
    await expect(page.getByTestId(/^stone-/)).toHaveCount(2)
  })

  for (const key of ['Enter', 'Space']) {
    test(`按住 ${key} 只预览，松开再按才落子`, async ({ page }) => {
      await startLocalGame(page)
      await page.getByRole('button', { name: /显示与声音/ }).click()
      await page.getByRole('switch', { name: /落子前确认/ }).click()
      await at(page, 7, 7).focus()

      await page.keyboard.down(key)
      await page.keyboard.down(key)
      await page.keyboard.up(key)
      await expect(page.getByTestId('pending-stone')).toBeVisible()
      await expect(page.getByTestId('stone-7-7')).toHaveCount(0)
      await page.keyboard.press(key)
      await expect(page.getByTestId('stone-7-7')).toBeVisible()
    })
  }

  test('空盘重开不会沿用上一局的预选', async ({ page }) => {
    await startLocalGame(page)
    await page.getByRole('button', { name: /显示与声音/ }).click()
    await page.getByRole('switch', { name: /落子前确认/ }).click()
    await at(page, 7, 7).click()
    await expect(page.getByTestId('pending-stone')).toBeVisible()
    await page.getByRole('button', { name: '重新开始' }).click()
    await expect(page.getByTestId('pending-stone')).toHaveCount(0)
    await at(page, 7, 7).click()
    await expect(page.getByTestId('pending-stone')).toBeVisible()
    await expect(page.getByTestId('stone-7-7')).toHaveCount(0)
  })

  test('键盘：回车放预览、Esc 取消、两次回车落子', async ({ page }) => {
    await page.addInitScript((key) => {
      window.localStorage.setItem(key, JSON.stringify({ state: { confirmMove: true } }))
    }, SETTINGS_KEY)
    await startLocalGame(page)

    await at(page, 7, 7).focus()
    await page.keyboard.press('Enter')
    await expect(page.getByTestId('pending-stone')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('pending-stone')).toHaveCount(0)
    await expect(page.getByTestId(/^stone-/)).toHaveCount(0)

    await page.keyboard.press('Enter')
    await page.keyboard.press('Enter')
    await expect(page.getByTestId('stone-7-7')).toBeVisible()
  })

  test('残局题同样先预览再落子', async ({ page }) => {
    await page.addInitScript((key) => {
      window.localStorage.setItem(key, JSON.stringify({ state: { confirmMove: true } }))
    }, SETTINGS_KEY)
    await page.goto('/puzzles')
    await page.getByTestId(`puzzle-${PUZZLES[0]!.id}`).click()
    await expect(page.getByTestId('board')).toBeVisible()
    const before = await page.getByTestId(/^stone-/).count()

    // 找一个空点：随便哪一个都行，这里验的是「第一下不落子」
    const empty = page.locator('[data-testid^="intersection-"][aria-label$="空位"]').first()
    await empty.click()
    await expect(page.getByTestId('pending-stone')).toBeVisible()
    await expect(page.getByTestId(/^stone-/)).toHaveCount(before)
  })
})

test.describe('棋盘材质', () => {
  test('选了青石：棋盘换色、页面主题不动；刷新后还在', async ({ page }) => {
    await page.goto('/')
    const boardColor = () =>
      page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--c-board-a').trim())
    const pageColor = () =>
      page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--c-bg').trim())
    const kaya = await boardColor()
    const background = await pageColor()

    await page.getByRole('button', { name: /显示与声音/ }).click()
    await page.getByRole('radio', { name: '青石' }).click()

    await expect(page.locator('html')).toHaveAttribute('data-board', 'slate')
    expect(await boardColor()).not.toBe(kaya)
    expect(await pageColor()).toBe(background)

    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('data-board', 'slate')

    // 「跟随主题」：属性拿掉，颜色回到主题给的那一组
    await page.getByRole('button', { name: /显示与声音/ }).click()
    await page.getByRole('radio', { name: '跟随主题' }).click()
    await expect(page.locator('html')).not.toHaveAttribute('data-board')
    expect(await boardColor()).toBe(kaya)
  })

  test('深色页面上也能摆榧木盘：点选的材质压得过主题', async ({ page }) => {
    await page.addInitScript((key) => {
      window.localStorage.setItem(key, JSON.stringify({ state: { theme: 'dark', boardMaterial: 'kaya' } }))
    }, SETTINGS_KEY)
    await page.goto('/')
    await expect(page.locator('html')).toHaveClass(/dark/)
    const wood = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--c-board-a').trim(),
    )
    expect(wood).toBe('#eccd98')
  })

  test('两项只存本机的偏好不进完整备份', async ({ page }) => {
    await page.addInitScript((key) => {
      window.localStorage.setItem(
        key,
        JSON.stringify({
          state: { theme: 'dark', showCoords: false, soundEnabled: false, boardMaterial: 'slate', confirmMove: true },
        }),
      )
    }, SETTINGS_KEY)
    await page.goto('/review')

    const [file] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: '完整备份' }).click(),
    ])
    const backup = JSON.parse(readFileSync((await file.path())!, 'utf8')) as { preferences?: Record<string, unknown> }
    expect(backup.preferences).toEqual({ theme: 'dark', showCoords: false, soundEnabled: false })
  })
})

test.describe('棋谱的样子', () => {
  test('棋谱库每一行带一张终局缩略盘，成五的一线垫着色带', async ({ page }) => {
    await playNineMoveWin(page)
    await page.getByRole('button', { name: '复盘', exact: true }).click()

    const row = page.getByTestId(/^record-/).first()
    const thumb = row.getByTestId('mini-board')
    await expect(thumb).toBeVisible()
    await expect(thumb.locator('circle')).toHaveCount(9)
    await expect(thumb.getByTestId('mini-board-win')).toHaveCount(1)
    // 缩略盘是正方形，且没有把这一行撑得比原来的按钮高太多（行高由它决定：56 + 上下各 8）
    const box = (await thumb.boundingBox())!
    expect(Math.abs(box.width - box.height)).toBeLessThan(1)
    expect((await row.boundingBox())!.height).toBeLessThanOrEqual(76)
  })

  test('390 宽：加了缩略盘之后，结果与对局信息各自不被拆成两行，行也不横向溢出', async ({ page }) => {
    // 最挤的一种：结果带「（对手认输）」，对局信息带难度档
    const moves = [
      { x: 7, y: 7 }, { x: 8, y: 7 }, { x: 7, y: 8 }, { x: 8, y: 8 }, { x: 6, y: 6 }, { x: 9, y: 9 },
    ]
    await seedGameRecords(page, [
      { schemaVersion: 1, moves, firstPlayer: 1, mode: 'pve', humanColor: 1, difficulty: 'hard', resignedBy: 2 },
      { schemaVersion: 1, moves: moves.slice(0, 5), firstPlayer: 1, mode: 'pvp', humanColor: 1, difficulty: 'easy', resignedBy: 1 },
    ])
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/review')
    const rows = page.getByTestId(/^record-/)
    await expect(rows).toHaveCount(2)

    const report = await rows.evaluateAll((buttons) =>
      buttons.map((button) => {
        const box = button.getBoundingClientRect()
        const thumb = button.querySelector('[data-testid="mini-board"]')!.getBoundingClientRect()
        // 结果与对局信息：缩略盘右边那一列里的头两段文字
        const [result, meta] = [...button.querySelectorAll(':scope > span > span > span')].map((span) => ({
          lines: span.getClientRects().length,
          rect: span.getBoundingClientRect(),
          lineHeight: Number.parseFloat(getComputedStyle(span).lineHeight),
        }))
        const intact = (part: typeof result): boolean =>
          part !== undefined &&
          // 没被拆成两行：只有一个行框，且高度就是一行
          part.lines === 1 &&
          part.rect.height <= part.lineHeight + 1 &&
          // 没被裁掉：整段都在这一行的按钮里、在缩略盘右边
          part.rect.left >= thumb.right &&
          part.rect.right <= box.right + 0.5
        return { result: intact(result), meta: intact(meta), overflow: button.scrollWidth - button.clientWidth }
      }),
    )
    for (const row of report) expect(row).toEqual({ result: true, meta: true, overflow: 0 })
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
    ).toBe(0)
  })

  test('残局列表每道题带题面缩略盘', async ({ page }) => {
    await page.goto('/puzzles')
    await expect(page.getByTestId(`puzzle-${PUZZLES[0]!.id}`)).toBeVisible()
    await expect(page.getByTestId('mini-board')).toHaveCount(PUZZLES.length)
    // 每一行里各有一张，不是堆在别处
    for (const puzzle of PUZZLES) {
      await expect(page.getByTestId(`puzzle-${puzzle.id}`).getByTestId('mini-board')).toHaveCount(1)
    }
  })

  test('回放的手数印在棋子上：没有底牌，当前手带一圈环；亏损分布条跟着游标走', async ({ page }) => {
    await playNineMoveWin(page)
    await page.getByRole('button', { name: '复盘', exact: true }).click()
    await page.getByTestId(/^record-/).first().click()
    for (let i = 0; i < 3; i += 1) await page.getByRole('button', { name: '下一步' }).click()

    const marks = page.getByTestId(/^board-mark-/)
    await expect(marks).toHaveCount(3)
    await expect(page.locator('[data-testid^="board-mark-"][data-shape="ink"]')).toHaveCount(3)
    await expect(page.locator('[data-testid^="board-mark-"] rect')).toHaveCount(0)
    await expect(page.getByTestId('current-move-ring')).toHaveCount(1)
    // 数字颜色与所在棋子相反：第 1、3 手是黑子（白字），第 2 手是白子（黑字）
    const colors = await marks.evaluateAll((groups) =>
      groups.map((group) => getComputedStyle(group.querySelector('text')!).fill),
    )
    expect(colors[0]).toBe(colors[2])
    expect(colors[0]).not.toBe(colors[1])

    await page.getByRole('button', { name: '开始分析' }).click()
    await expect(page.getByTestId('loss-strip')).toBeVisible({ timeout: 30_000 })
    const cursorLeft = () => page.getByTestId('loss-cursor').evaluate((el) => (el as HTMLElement).style.left)
    const before = await cursorLeft()
    await page.getByRole('button', { name: '下一步' }).click()
    expect(await cursorLeft()).not.toBe(before)
  })
})

test.describe('标题字体', () => {
  test('一级标题用的是自托管的那份字体，文件真的载入了', async ({ page }) => {
    await page.goto('/learn')
    const title = page.getByRole('heading', { level: 1, name: '互动教学' })
    await expect(title).toBeVisible()
    await page.evaluate(() => document.fonts.ready)

    expect(await title.evaluate((el) => getComputedStyle(el).fontFamily)).toMatch(/^"?Gomoku Lab Title"?,/)
    // `check` 为真 = 这个字族里声明的那一份（只有一份 600 字重）已经载入可用
    expect(await page.evaluate(() => document.fonts.check('600 24px "Gomoku Lab Title"', '互动教学'))).toBe(true)
    const loaded = await page.evaluate(() =>
      [...document.fonts].filter((face) => face.family.replace(/"/g, '') === 'Gomoku Lab Title').map((face) => face.status),
    )
    expect(loaded).toEqual(['loaded'])
  })

  test('清单、仓库里的文件、页面实际取到的文件是同一份', async ({ page }) => {
    // 仓库里的文件与清单
    const local = readFileSync(resolve(FONT_DIR, 'title-serif.woff2'))
    expect(local.byteLength).toBe(FONT_MANIFEST.bytes)
    expect(createHash('sha256').update(local).digest('hex')).toBe(FONT_MANIFEST.sha256)

    // 页面真正拿去用的那一份（构建会给它换名字、挪位置，内容不能变）
    await page.goto('/learn')
    await expect(page.getByRole('heading', { level: 1, name: '互动教学' })).toBeVisible()
    // 字体是标题渲染出来之后才去取的：等它载入完，资源记录里才有这一条
    await expect
      .poll(() =>
        page.evaluate(() => [...document.fonts].some((face) => face.family.includes('Gomoku Lab Title') && face.status === 'loaded')),
      )
      .toBe(true)
    const served = await page.evaluate(async () => {
      // 开发服务器给资源地址带查询串，所以不能只认结尾
      const entry = performance.getEntriesByType('resource').find((item) => /\.woff2(\?|$)/.test(item.name))
      if (entry === undefined) return null
      const bytes = await (await fetch(entry.name)).arrayBuffer()
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
      return { bytes: bytes.byteLength, sha256: [...digest].map((b) => b.toString(16).padStart(2, '0')).join('') }
    })
    expect(served, '页面没有请求任何 woff2').not.toBeNull()
    expect(served).toEqual({ bytes: FONT_MANIFEST.bytes, sha256: FONT_MANIFEST.sha256 })
  })

  test('字体到不到，导航都不挪位置（字标定宽）', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    // 先挡掉字体：看到的是后备字体下的排法
    await page.route('**/*.woff2', (route) => route.abort())
    await page.goto('/')
    await expect(page.getByRole('button', { name: '对战', exact: true })).toBeVisible()
    const without = (await page.getByRole('button', { name: '对战', exact: true }).boundingBox())!.x

    await page.unroute('**/*.woff2')
    await page.reload()
    // 第二次量之前字体必须真的到了：`fonts.ready` 可能在字体还没开始取的时候就兑现，那样两次量的都是后备字体
    await expect
      .poll(() =>
        page.evaluate(() => [...document.fonts].some((face) => face.family.includes('Gomoku Lab Title') && face.status === 'loaded')),
      )
      .toBe(true)
    const withFont = (await page.getByRole('button', { name: '对战', exact: true }).boundingBox())!.x

    expect(Math.abs(withFont - without)).toBeLessThan(0.5)
  })
})

test.describe('手机上跳到对局设置', () => {
  for (const width of [360, 390]) {
    test(`${width} 宽：操作栏仍是一行；点了之后设置滚进视口并接住焦点`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 })
      await page.goto('/')
      const bar = page.getByRole('group', { name: '对局操作' })
      const jump = bar.getByRole('button', { name: '跳到对局设置' })
      await expect(jump).toBeVisible()

      // 一行：五颗键的上沿在同一条线上
      const tops = await bar.locator('button').evaluateAll((buttons) =>
        buttons.map((button) => Math.round(button.getBoundingClientRect().top)),
      )
      expect(new Set(tops).size, `操作栏换行了：各键的上沿 ${tops.join(' / ')}`).toBe(1)
      const box = (await jump.boundingBox())!
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(36)

      await jump.click()
      await expect(page.locator('#battle-settings')).toBeFocused()
      await expect(page.getByRole('radiogroup', { name: '对战模式' })).toBeInViewport()
    })
  }

  test('1024 两栏：设置排在右栏最底下，这颗键照样在，点了设置进视口并接住焦点', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 })
    // 第七轮 F20：设置已在视口里时这颗键隐藏。空盘时右栏很短、设置在首屏里，所以先摆一局长棋把它顶下去
    await seedLongGame(page)
    await page.goto('/')
    const jump = page.getByRole('group', { name: '对局操作' }).getByRole('button', { name: '跳到对局设置' })
    await expect(jump).toBeVisible()
    await jump.click()
    await expect(page.locator('#battle-settings')).toBeFocused()
    await expect(page.getByRole('radiogroup', { name: '对战模式' })).toBeInViewport()
  })

  test('宽桌面的设置就在左栏，不出这颗键', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    await expect(page.getByRole('group', { name: '对局操作' })).toBeVisible()
    await expect(page.getByRole('button', { name: '跳到对局设置' })).toHaveCount(0)
  })
})

test.describe('换页与展开', () => {
  test('首屏不淡入；站内换页时新页面的正文带淡入', async ({ page }) => {
    await page.goto('/')
    await expect(page.locator('main')).not.toHaveClass(/motion-page-in/)
    await page.getByRole('button', { name: '教学', exact: true }).click()
    await expect(page.getByRole('heading', { level: 1, name: '互动教学' })).toBeVisible()
    await expect(page.locator('main')).toHaveClass(/motion-page-in/)
    // 淡入播完之后正文是完全不透明的（不能停在半透明上）
    await expect.poll(() => page.locator('main').evaluate((el) => getComputedStyle(el).opacity)).toBe('1')
  })

  test('直接打开教学页的地址也是首屏：载入占位不算「上一页」，真页面不淡入', async ({ page }) => {
    await page.goto('/learn')
    await expect(page.getByRole('heading', { level: 1, name: '互动教学' })).toBeVisible()
    await expect(page.locator('main')).not.toHaveClass(/motion-page-in/)
  })

  test('课程讲解换到下一步是换一张图：上一步的棋子不播离场', async ({ page }) => {
    // 「活三与眠三」连着三步都有棋盘，每一步的棋子摆在不同的地方
    await page.goto('/learn/three')
    await expect(page.getByRole('heading', { level: 1, name: '活三与眠三' })).toBeVisible()
    // 影子只活 140ms：先架好观察再翻页
    await page.evaluate(() => {
      const seen = { ghost: false }
      ;(window as unknown as { __ghostSeen: typeof seen }).__ghostSeen = seen
      new MutationObserver(() => {
        if (document.querySelector('[data-testid="board-ghosts"]') !== null) seen.ghost = true
      }).observe(document.body, { childList: true, subtree: true })
    })
    let boards = 0
    for (let step = 0; step < 3; step += 1) {
      boards += await page.getByTestId('board').count()
      const next = page.getByRole('button', { name: '下一步' })
      if ((await next.count()) === 0) break
      await next.click()
    }
    // 至少翻过两张有棋盘的图，否则这条什么也没验
    expect(boards).toBeGreaterThanOrEqual(2)
    expect(
      await page.evaluate(() => (window as unknown as { __ghostSeen: { ghost: boolean } }).__ghostSeen.ghost),
      '换步时出现了离场的影子',
    ).toBe(false)
  })
})
