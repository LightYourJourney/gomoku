import { DB_NAME } from '../src/persist/schema'
import { expect, test, type Page } from '@playwright/test'

/**
 * 每个用例都从干净的状态开始：对局存档在 localStorage，学习进度在 IndexedDB，
 * 两样都要清。只在本次标签页的第一次导航时清一次——`addInitScript` 每次导航
 * 都会执行，无条件清空会把「刷新后进度还在」这类用例刚写进去的数据抹掉。
 */
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (window.sessionStorage.getItem('e2e-fresh') !== null) return
    window.localStorage.clear()
    window.sessionStorage.setItem('e2e-fresh', '1')
    indexedDB.deleteDatabase('gomoku-lab')
  })
})

/** 进入课程页。 */
async function gotoLearn(page: Page): Promise<void> {
  await page.goto('/')
  await page.getByRole('button', { name: '教学', exact: true }).click()
  await expect(page.getByRole('heading', { name: '互动教学' })).toBeVisible()
}

/**
 * 翻过全部讲解页，停在练习上。
 *
 * **最后一步点的是「进入练习 →」**（Phase 04 改的）：原先一路都写「下一步」，
 * 可最后那一点下去直接跳到练习——动作发生了，按钮却没说实话。
 * 所以这里按标签点，顺带把这条文案变化也测了。
 */
async function gotoPractice(page: Page, steps: number): Promise<void> {
  for (let i = 0; i < steps - 1; i++) {
    await page.getByRole('button', { name: '下一步' }).click()
  }
  await page.getByRole('button', { name: '进入练习 →' }).click()
}

test('从对战页进入课程页，打开一节课并走到练习', async ({ page }) => {
  await gotoLearn(page)

  await expect(page.getByTestId(/^lesson-/)).toHaveCount(8)
  await page.getByTestId('lesson-rules').click()

  // 第一页讲解
  await expect(page.getByRole('heading', { name: '轮流落子，黑棋先行' })).toBeVisible()

  await gotoPractice(page, 3)

  await expect(page.getByText(/补上哪一点能让它变成五子/)).toBeVisible()
})

test('练习做对：出现通过反馈与解法说明', async ({ page }) => {
  await gotoLearn(page)
  await page.getByTestId('lesson-rules').click()
  await gotoPractice(page, 3)

  await page.getByTestId('intersection-4-7').click()

  const feedback = page.getByTestId('feedback')
  await expect(feedback).toHaveAttribute('data-ok', 'true')
  await expect(feedback).toContainText('补上任意一端就连成五子')
})

/** 棋盘的大小跟着正文的高度走：做对之后正文里多出什么，都不能从棋盘下面挤。 */
test('练习做对之后棋盘不挪不缩', async ({ page }) => {
  await gotoLearn(page)
  await page.getByTestId('lesson-rules').click()
  await gotoPractice(page, 3)
  const before = await page.getByTestId('board').boundingBox()

  await page.getByTestId('intersection-4-7').click()
  await expect(page.getByText('这一节已经完成，随时可以从课程列表回来复习。')).toBeVisible()

  expect(await page.getByTestId('board').boundingBox()).toEqual(before)
})

test('练习做错：给出理由，直接点别处换掉', async ({ page }) => {
  await gotoLearn(page)
  await page.getByTestId('lesson-rules').click()
  await gotoPractice(page, 3)

  await page.getByTestId('intersection-0-0').click()

  const feedback = page.getByTestId('feedback')
  await expect(feedback).toHaveAttribute('data-ok', 'false')
  await expect(feedback).toContainText('没有连成五子')

  // 错子留在盘上带红环，棋盘不锁
  await expect(page.getByTestId('stone-0-0')).toBeVisible()
  await expect(page.getByTestId('board-mark-0-0')).toHaveAttribute('data-shape', 'ring')
  await expect(page.getByRole('button', { name: '重试' })).toHaveCount(0)

  await page.getByTestId('intersection-14-0').click()
  await expect(page.getByTestId('stone-0-0')).toHaveCount(0)
  await expect(page.getByTestId('stone-14-0')).toBeVisible()

  await page.getByTestId('intersection-4-7').click()
  await expect(page.getByTestId('stone-14-0')).toHaveCount(0)
  await expect(feedback).toHaveAttribute('data-ok', 'true')
})

/**
 * 判错不锁盘：焦点留在那一格，方向键直接挪走。判对之后棋盘变只读，拿着焦点的那一格不再可聚焦——
 * 真浏览器会把焦点丢到 body（jsdom 不做这一步），应接到反馈条上。
 */
test('键盘判错焦点留在棋盘，判对后接到反馈条上', async ({ page }) => {
  await gotoLearn(page)
  await page.getByTestId('lesson-rules').click()
  await gotoPractice(page, 3)

  await page.getByTestId('intersection-0-0').focus()
  await page.keyboard.press('Enter')

  const feedback = page.getByTestId('feedback')
  await expect(feedback).toHaveAttribute('data-ok', 'false')
  await expect(page.getByTestId('intersection-0-0')).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByTestId('intersection-1-0')).toBeFocused()
  // 反馈填进常驻的播报区里，而不是自己带着 role="status" 现挂
  await expect(page.getByRole('status').filter({ has: feedback })).toHaveCount(1)

  await page.getByTestId('intersection-4-7').focus()
  await page.keyboard.press('Enter')
  await expect(feedback).toHaveAttribute('data-ok', 'true')
  await expect(feedback).toBeFocused()
})

/**
 * 「进入练习 →」「回到讲解」按下去，按钮随内容一起换掉、外壳不重挂——
 * 真浏览器会把焦点丢到 body。键盘按下后，焦点应落到新内容的开头。
 */
test('键盘「进入练习 →」/「回到讲解」后焦点落在新内容上', async ({ page }) => {
  await gotoLearn(page)
  await page.getByTestId('lesson-rules').click()
  for (let i = 0; i < 2; i++) await page.getByRole('button', { name: '下一步' }).click()

  await page.getByRole('button', { name: '进入练习 →' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByText(/补上哪一点能让它变成五子/)).toBeFocused()

  await page.getByRole('button', { name: '回到讲解' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: '下满没人赢就是和棋' })).toBeFocused()
})

test('三级提示：第三次才在棋盘上标出点位', async ({ page }) => {
  await gotoLearn(page)
  await page.getByTestId('lesson-rules').click()
  await gotoPractice(page, 3)

  await page.getByRole('button', { name: '要提示' }).click()
  await expect(page.getByTestId('hint')).toContainText('两头')
  await expect(page.getByTestId(/^board-mark-/)).toHaveCount(0)

  await page.getByRole('button', { name: /再具体一点/ }).click()
  await expect(page.getByTestId(/^board-mark-/)).toHaveCount(0)

  await page.getByRole('button', { name: /再具体一点/ }).click()
  await expect(page.getByTestId(/^board-mark-/)).toHaveCount(1)

  // 标出点位不等于替玩家通关
  await expect(page.getByTestId('feedback')).toHaveCount(0)
})

test('做完一节课刷新页面，完成标记还在', async ({ page }) => {
  await gotoLearn(page)
  await page.getByTestId('lesson-rules').click()
  await gotoPractice(page, 3)
  await page.getByTestId('intersection-4-7').click()
  await expect(page.getByTestId('feedback')).toHaveAttribute('data-ok', 'true')

  await page.reload()

  // 刷新后回到课程页，而且直接停在刚才那节课里（从第一页讲解重新讲起）——
  // 视图与位置都记下来了
  await expect(page.getByRole('heading', { name: '轮流落子，黑棋先行' })).toBeVisible()

  await page.getByRole('button', { name: '← 课程列表' }).click()
  await expect(page.getByTestId('learn-progress')).toContainText('1 / 8')
  await expect(page.getByTestId('lesson-rules')).toHaveAttribute('data-done', 'true')

  /*
    完成状态必须能被**读屏**拿到——`data-done` 是给测试用的，读屏不认；
    ✓ 徽标与 `›` 都是 `aria-hidden`。初版把「已完成」放在按钮**外面**，
    于是浏览模式读得到、**Tab 到按钮时读不到**（子代理审计发现，见 §20.3 第 5 条）。

    这两条断言是一对，缺一不可：
    描述里有「已完成」= 焦点模式读得到；名称里**没有**它 = 语音控制说
    「点击基本规则」在完成后依然点得中（名字不随状态漂移）。
    用 `toHaveAccessibleName/Description` 而不是读 DOM：量的就是无障碍树
    算出来的那两个字段，与读屏拿到的同源。
  */
  const rules = page.getByTestId('lesson-rules')
  await expect(rules).toHaveAccessibleDescription('已完成')
  await expect(rules).toHaveAccessibleName(/基本规则/)
  await expect(rules).not.toHaveAccessibleName(/已完成/)

  // 对照组：没做完的那节课不该冒出「已完成」的描述
  await expect(page.getByTestId('lesson-two')).not.toHaveAccessibleDescription(/已完成/)
})

test('点「下一节」换课，从头讲起而不是停在上一课的页码', async ({ page }) => {
  await gotoLearn(page)
  await page.getByTestId('lesson-rules').click()
  await gotoPractice(page, 3)
  await page.getByTestId('intersection-4-7').click()
  await expect(page.getByTestId('feedback')).toHaveAttribute('data-ok', 'true')

  await page.getByRole('button', { name: '下一节 →' }).click()

  // 必须回到讲解的第一页，而不是直接跳到第二课的练习
  await expect(page.getByRole('heading', { name: '活二：两头都能长' })).toBeVisible()
})

/**
 * 载入态（任务书 §三）：「未加载时显示加载/占位，不得错误显示『已完成 0 节』」。
 *
 * **必须让它稳定地停在载入态**。真实载入只有几毫秒，Playwright 抓不到那一帧——
 * 写一条「碰运气看它闪不闪」的用例等于没写。做法：把 `indexedDB.open` 对**本应用那个库**
 * 换成永不兑现的请求（其余库照常放行），`loadProgress()` 就永远悬着，占位一直在。
 *
 * 顺带把「占位与读出来之后差不多高、不会把下面的内容整体推下去」也量了——
 * 那是**布局**声称，只在 jsdom 里断个文本不算验过（`AGENTS.md` 第 2 条）。
 */
test('进度没读出来时给占位：不出现任何数字，也不提前推荐', async ({ browser }) => {
  /*
    这条要开**两个上下文、两次完整加载**（一个挂住 IndexedDB 看占位，一个正常看真身，
    再比高度），全量并行跑时 30 s 不够——**这正是我刚在 `tablet.spec` 修过的同一类毛病，
    自己写新用例时又犯了一次**。给它 60 s。
  */
  test.setTimeout(60_000)
  const stall = async (context: import('@playwright/test').BrowserContext): Promise<void> => {
    await context.addInitScript((dbName: string) => {
      const real = indexedDB.open.bind(indexedDB)
      indexedDB.open = ((name: string, version?: number) =>
        name === dbName
          ? // 只挂住这一个库；别的照常。返回一个空壳：调用方只会往上挂回调，不会有人回调它
            ({} as IDBOpenDBRequest)
          : real(name, version)) as typeof indexedDB.open
    }, DB_NAME)
  }

  const stalled = await browser.newContext()
  await stall(stalled)
  const page = await stalled.newPage()
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await page.getByRole('button', { name: '教学', exact: true }).click()

  /*
    Phase 05：占位块的 testid 从 `learn-loading` 改成 `learn-progress-loading`
    ——`ProgressBlock` 抽出来之后，四个测试点（主 / -block / -bar / -loading）
    统一由传进来的 `testId` 派生，规则只有一条。改名是有意的，不是回归。
  */
  const placeholder = page.getByTestId('learn-progress-loading')
  await expect(placeholder).toBeVisible()
  await expect(placeholder).toHaveAttribute('aria-busy', 'true')
  // 一个数字都不许出现——那是在说一件还不知道的事
  await expect(page.getByTestId('learn-progress')).toHaveCount(0)
  await expect(page.getByText(/已完成/)).toHaveCount(0)
  // 也还没有推荐：推谁要等进度读出来才知道
  await expect(page.getByRole('button', { name: /继续学习/ })).toHaveCount(0)
  const loadingBox = await placeholder.boundingBox()
  await stalled.close()

  const fresh = await browser.newContext()
  const loadedPage = await fresh.newPage()
  await loadedPage.setViewportSize({ width: 1440, height: 900 })
  await loadedPage.goto('/')
  await loadedPage.getByRole('button', { name: '教学', exact: true }).click()
  await expect(loadedPage.getByTestId('learn-progress')).toBeVisible()
  // 比的是**整块**：learn-progress 只是里头那个 span，拿它比等于拿一行字比一整块
  const loadedBox = await loadedPage.getByTestId('learn-progress-block').boundingBox()
  await fresh.close()

  expect(loadingBox).not.toBeNull()
  expect(loadedBox).not.toBeNull()
  if (loadingBox === null || loadedBox === null) return
  // 差在 8px 以内就不会看出跳动
  expect(Math.abs(loadingBox.height - loadedBox.height)).toBeLessThanOrEqual(8)
})
