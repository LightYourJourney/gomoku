/**
 * UI 基线探针：`yarn ui:probe`。
 *
 * 跑在**真实 dev server + 真实 Chrome** 上，对 15 个受控界面状态 × 视口 × 主题
 * 各截一张图，并在同一时刻量一组 DOM 指标（尺寸、字号、命中区、对比度、溢出）。
 *
 * 为什么要有它：改版前后的截图必须是**同一批状态、同一批视口**拍的，否则
 * 「看起来好多了」这种结论没有可比性。把状态构造与量测都写成代码，改版之后再跑
 * 一次就是一份同口径的对照，而不是重新手工点一遍。
 *
 * 与 `render.probe.mjs` 的分工：那个量**性能**（首屏、落子耗时），这个量**外观与
 * 可达性**。两者都跑真浏览器、都在 `bench/`（`vite.config.ts` 的 watcher 白名单
 * 里已排除 `bench/**`，跑的时候不会把页面刷掉）。
 *
 * 状态构造一律走**受控夹具**：存档写 localStorage、进度与棋谱写 IndexedDB，
 * 都在应用启动之前落好，不点几十手去凑一个局面（那既慢又不可复现）。
 * 唯一的例外是提示 / 判题 / 分析这几个必须点出来的状态，它们用选择器等待。
 */
import { execFile, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { connect } from 'node:net'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'
import { chromium } from '@playwright/test'

const execFileAsync = promisify(execFile)

const PORT = 5184
const BASE_URL = `http://127.0.0.1:${PORT}`
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
/**
 * 输出目录。**默认是 `before/`，但改版期间必须用 `--out` 换个地方**——
 * 直接重跑会把基线覆盖掉，而基线一旦没了，「有没有变好」就没有对照物了。
 */
const outArg = process.argv.indexOf('--out')
const DEFAULT_DIR = 'before'
const OUT_DIR = resolve(
  repoRoot,
  'docs/ui-redesign/screenshots',
  outArg === -1 ? DEFAULT_DIR : (process.argv[outArg + 1] ?? 'after'),
)

// ── 受控夹具 ────────────────────────────────────────────────────
// 每个夹具都由下面的 `assertFixture()` 在**探针开跑之前**验一遍：
// 坐标在盘内、无重复落子、任何一方都没有提前成五。
// （这句注释原先写着「经 `bench/ui.fixtures.mjs` 校验」——那份文件**并不存在**，
// 于是「有校验器守着」是一句纸面承诺。Phase 03 新增夹具时把它补成了真的。）

/** 30 手的中局。双方都没有「下一手成五」的点，盘面看起来像一盘真下过的棋。 */
const MIDGAME = [
  [7, 7], [8, 8], [7, 8], [8, 7], [6, 6], [9, 9], [6, 8], [6, 7], [5, 7], [9, 7],
  [7, 6], [7, 9], [5, 8], [5, 9], [4, 6], [9, 6], [10, 8], [10, 7], [8, 5], [8, 4],
  [9, 5], [11, 6], [6, 5], [5, 5], [2, 7], [3, 9], [11, 8], [12, 9], [10, 9], [7, 10],
].map(([x, y]) => ({ x, y }))

/**
 * 11 手的散局，专门用来拍「AI 正在思考」。
 *
 * **为什么不能用中局那张**：中局里白棋有 3 手算杀（`threat.ts` 一走 VCF 就直接
 * 返回，整轮只花 1–4 ms），「思考中」在屏上根本留不住。散局的子两两相隔 2 格以上，
 * 构不成四，算杀无从下手，主搜索于是老老实实跑满专家档 2600 ms 的预算
 * （实测 2604 ms、深度 5、8666 个节点，见 BASELINE.md）。
 */
const SPARSE = [
  [2, 2], [5, 3], [8, 2], [11, 4], [3, 6], [6, 8], [9, 6], [12, 8], [4, 11], [7, 12], [10, 11],
].map(([x, y]) => ({ x, y }))

/**
 * 6 手的开局。任务书 §三 点名要「开局少量落子」——
 * 空盘核不了棋子，初稿拿 `battle-empty` 顶替是错的。
 */
const OPENING = [
  [7, 7], [8, 8], [7, 8], [8, 7], [6, 6], [9, 9],
].map(([x, y]) => ({ x, y }))

/**
 * 两片**贴在一起**的棋子：中间一条压在棋盘最亮处（晕影最淡的地方），
 * 边上一片贴着暗角。任务书 §三 要的「黑棋密集」「白棋密集」，
 * 以及「白棋不能与高亮背景融为一体」都靠这两片看。
 *
 * 摆法：**4 连的跑动，行距 2**。于是同色棋子**两两相邻**（这正是要看阴影会不会互相干扰），
 * 但任何方向上最多连成 4 颗——构造上就不可能提前成五。
 * 随手摆一片子当「密集」是不行的：几乎必然在某条线上凑够五子，
 * 那样照出来的不是密集局面，是一局已经结束的棋。
 */
const band = (x0, rows) => rows.flatMap((y) => [0, 1, 2, 3].map((i) => ({ x: x0 + i, y })))

const CENTER_BAND = band(5, [2, 4, 6, 8, 10, 12])
const SIDE_BAND = band(0, [1, 3, 5, 7, 9, 11])

/**
 * 黑白交替的一局：`centerIsBlack` 决定**中间那一片**归谁。
 * 两种状态看的是同一件事的两面——黑子压在亮处，与白子压在亮处。
 *
 * 先后由数组下标决定（`firstPlayer: 1`，偶数下标是黑），所以这里按
 * 「黑一手、白一手」交替着塞。
 */
function denseSession(centerIsBlack) {
  const moves = []
  for (let i = 0; i < CENTER_BAND.length; i++) {
    const [blackPoint, whitePoint] = centerIsBlack
      ? [CENTER_BAND[i], SIDE_BAND[i]]
      : [SIDE_BAND[i], CENTER_BAND[i]]
    moves.push(blackPoint, whitePoint)
  }
  return moves
}

/** 9 手，黑在 H 列连成五子——终局弹窗与胜利连线的夹具。 */
const BLACK_WINS = [
  [7, 7], [8, 8], [7, 8], [8, 7], [7, 9], [8, 6], [7, 10], [9, 9], [7, 11],
].map(([x, y]) => ({ x, y }))

/** 10 手，白在 E 列连成五子。 */
const WHITE_WINS = [
  [3, 3], [4, 4], [3, 4], [4, 5], [3, 5], [4, 6], [5, 5], [4, 7], [6, 6], [4, 8],
].map(([x, y]) => ({ x, y }))

/**
 * 夹具自校验：**没有它，一个违规的夹具会照出一张「棋盘本身就违规」的图，
 * 而那张图看起来完全正常。**
 *
 * 原先这里（`:42`）的注释声称夹具「全部经 `bench/ui.fixtures.mjs` 的校验器验过」——
 * **那个文件并不存在**，注释是过期的。本阶段新增夹具，于是把校验补成真的。
 *
 * 三条：坐标在盘内、没有重复落子、**任何一方都没有提前成五**（含每个中间局面）。
 */
function assertFixture(name, moves) {
  const KEY = (p) => `${p.x},${p.y}`
  const seen = new Set()
  const black = new Set()
  const white = new Set()

  const five = (set) => {
    for (const k of set) {
      const [x, y] = k.split(',').map(Number)
      for (const [dx, dy] of [
        [1, 0],
        [0, 1],
        [1, 1],
        [1, -1],
      ]) {
        let run = 1
        for (let i = 1; i < 5; i++) {
          if (set.has(`${x + dx * i},${y + dy * i}`)) run += 1
          else break
        }
        if (run >= 5) return k
      }
    }
    return null
  }

  moves.forEach((point, index) => {
    if (point.x < 0 || point.x > 14 || point.y < 0 || point.y > 14) {
      throw new Error(`夹具 ${name}：第 ${index + 1} 手 (${point.x},${point.y}) 出界`)
    }
    const key = KEY(point)
    if (seen.has(key)) throw new Error(`夹具 ${name}：第 ${index + 1} 手 ${key} 重复落子`)
    seen.add(key)

    const own = index % 2 === 0 ? black : white
    own.add(key)
    const won = five(own)
    if (won !== null) {
      throw new Error(`夹具 ${name}：走到第 ${index + 1} 手时 ${index % 2 === 0 ? '黑' : '白'}在 ${won} 成五了`)
    }
  })
}

// 每个夹具在**探针开跑之前**就验一遍。违规就响亮地停，不照出一张骗人的图。
assertFixture('MIDGAME', MIDGAME)
assertFixture('SPARSE', SPARSE)
assertFixture('OPENING', OPENING)
assertFixture('BLACK_WINS（去掉成五的最后一手）', BLACK_WINS.slice(0, BLACK_WINS.length - 1))
assertFixture('WHITE_WINS（去掉成五的最后一手）', WHITE_WINS.slice(0, WHITE_WINS.length - 1))
assertFixture('dense-black', denseSession(true))
assertFixture('dense-white', denseSession(false))

const session = (patch) => ({
  schemaVersion: 2,
  moves: [],
  firstPlayer: 1,
  mode: 'pve',
  humanColor: 1,
  difficulty: 'easy',
  resignedBy: null,
  ...patch,
})

const RECORDS = [
  { seq: 1, firstPlayer: 1, mode: 'pve', humanColor: 1, difficulty: 'easy', resignedBy: null, moves: BLACK_WINS },
  { seq: 2, firstPlayer: 1, mode: 'pve', humanColor: 2, difficulty: 'hard', resignedBy: null, moves: WHITE_WINS },
  { seq: 3, firstPlayer: 1, mode: 'pvp', humanColor: 1, difficulty: 'easy', resignedBy: 2, moves: MIDGAME },
].map((record) => ({ ...record, schemaVersion: 1 }))

const progress = (patch) => ({
  schemaVersion: 1,
  completedLessons: [],
  solvedPuzzles: [],
  lastVisited: null,
  lastView: 'battle',
  ...patch,
})

// ── 视口矩阵 ────────────────────────────────────────────────────

const WIDTHS = [390, 768, 1024, 1280, 1440, 1920]
const SHORT = [
  { id: '1280x680', width: 1280, height: 680 },
  { id: '1440x700', width: 1440, height: 700 },
]

function matrix() {
  const entries = []
  // 全状态 × 六档宽度（浅色）：响应式的完整证据
  for (const width of WIDTHS) {
    entries.push({ id: `${width}`, width, height: width <= 390 ? 844 : 900, theme: 'light' })
  }
  // 全状态 × 两档宽度（深色）：深浅两套主题都要看
  for (const width of [390, 1440]) {
    entries.push({ id: `${width}-dark`, width, height: width <= 390 ? 844 : 900, theme: 'dark' })
  }
  return entries
}

/** 较矮的桌面窗口只跑两个最吃高度的状态，避免上百张重复图。 */
const SHORT_FOR = new Set(['battle-empty', 'battle-midgame'])

// ── 状态 ────────────────────────────────────────────────────────

/** 等应用挂到第一帧。`board` 是四个页面共有的稳定锚点（复盘列表页除外）。 */
async function waitApp(page) {
  await page.waitForSelector('[data-testid="status-pill"], nav[aria-label="主导航"]')
  // 阶段 C 起教学 / 残局 / 复盘按页加载：顶栏先出来，页面分块到了才换掉「正在载入…」。
  await page.waitForSelector('[role="status"]:has-text("正在载入…")', { state: 'detached' })
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(120)
}

async function seedIndexedDb(page, { records = null, learn = null }) {
  await page.evaluate(
    async ({ records, learn }) => {
      const db = await new Promise((resolvePromise, rejectPromise) => {
        // 与 src/persist/schema.ts 的 DB_VERSION 同步（0.6.0: 4）
        const request = indexedDB.open('gomoku-lab', 4)
        request.onupgradeneeded = () => {
          const database = request.result
          if (!database.objectStoreNames.contains('progress')) database.createObjectStore('progress')
          if (!database.objectStoreNames.contains('records')) {
            database.createObjectStore('records', { keyPath: 'seq', autoIncrement: true })
          }
          if (!database.objectStoreNames.contains('positions')) {
            database.createObjectStore('positions', { keyPath: 'id', autoIncrement: true })
          }
        }
        request.onsuccess = () => resolvePromise(request.result)
        request.onerror = () => rejectPromise(request.error)
      })

      await new Promise((resolvePromise, rejectPromise) => {
        const tx = db.transaction(['progress', 'records'], 'readwrite')
        const progressStore = tx.objectStore('progress')
        const recordsStore = tx.objectStore('records')
        recordsStore.clear()
        if (learn !== null) progressStore.put(JSON.parse(JSON.stringify(learn)), 'learning')
        else progressStore.delete('learning')
        for (const record of records ?? []) recordsStore.put(JSON.parse(JSON.stringify(record)))
        tx.oncomplete = () => resolvePromise()
        tx.onerror = () => rejectPromise(tx.error)
      })

      db.close()
    },
    { records, learn },
  )
}

/**
 * 每个状态返回 `{ boot }`：`boot` 负责把页面带到该状态并**确认到位**。
 *
 * 确认一律用断言式的等待（等一个只在该状态下出现的元素），不用固定 sleep——
 * 状态没到位时探针要**响亮地失败**，否则会安静地拍下一张错的图。
 */
const STATES = [
  {
    id: 'battle-empty',
    group: 'battle',
    async boot(page) {
      await page.addInitScript((value) => localStorage.setItem('gomoku-lab:session', value), '')
      await page.goto(BASE_URL)
      await waitApp(page)
      await page.waitForSelector('[data-testid="status-pill"]:has-text("轮到你落子")')
    },
  },
  {
    id: 'battle-midgame',
    group: 'battle',
    async boot(page) {
      await seedSession(page, session({ moves: MIDGAME }))
      await page.waitForSelector('[data-testid="stone-7-10"]')
    },
  },
  {
    id: 'battle-thinking',
    group: 'battle',
    async boot(page) {
      // 11 手散局 + 专家档：既没有成五点也没有算杀，引擎会搜满 2600 ms 的预算
      await seedSession(page, session({ moves: SPARSE, difficulty: 'expert' }))
      await page.waitForSelector('[data-testid="status-pill"]:has-text("AI 思考中")')
    },
    /**
     * 拍完再确认一次「思考中」还在屏上——**这一条不能省**。
     *
     * 这是全场唯一一个会自己结束的状态：早先没有这道复核时，探针在算杀局面下
     * 拍到的其实是「AI 已经落子」的下一帧，图看着正常、状态却是错的。
     * 状态没拍到就响亮地失败，别留一张骗人的图。
     */
    async postAssert(page) {
      const pill = await page.locator('[data-testid="status-pill"]').textContent()
      if (!(pill ?? '').includes('AI 思考中')) {
        throw new Error(`截图时「AI 思考中」已经结束（当前状态条：${pill}）——这张图不是思考态`)
      }
    },
  },
  {
    id: 'battle-hint',
    group: 'battle',
    async boot(page) {
      await seedSession(page, session({ moves: MIDGAME }))
      await page.getByRole('button', { name: '求提示' }).click()
      await page.waitForSelector('[data-testid^="hint-candidate-"]')
      await page.waitForSelector('[data-testid="board-marks"]')
    },
  },
  {
    id: 'battle-confirm-restart',
    group: 'battle',
    /**
     * 防误触确认弹窗（Phase 02）。任务书 §十 点名要这张截图。
     *
     * 用**进行中且有落子**的存档：只有这种局面才会拦一道，
     * 空盘与终局都不拦——所以这张图同时是「什么时候会拦」的证据。
     */
    async boot(page) {
      await seedSession(page, session({ moves: MIDGAME }))
      await page.waitForSelector('[data-testid="stone-7-10"]')
      await page.getByRole('button', { name: '重新开始' }).click()
      await page.waitForSelector('[role="dialog"]')
    },
    async postAssert(page) {
      const text = await page.locator('[role="dialog"]').textContent()
      if (!(text ?? '').includes('会被清空')) {
        throw new Error(`确认弹窗没有说清后果（实际文案：${text}）——这张图不是确认态`)
      }
    },
  },
  {
    id: 'battle-display-settings',
    group: 'battle',
    /**
     * 「显示与声音」**展开**的状态。
     *
     * Phase 02 把它改成默认折叠之后，主题 / 坐标 / 音效这三颗控件
     * 在其余每一个状态里都不在 DOM 里——于是它们从**所有**对比度与命中区扫描里
     * 消失了（基线里它们是扫得到的，那会儿它默认展开）。
     * 判据 1 与判据 5 因此对这三颗控件失明，这条把那个洞补上。
     */
    async boot(page) {
      await seedSession(page, session({ moves: MIDGAME }))
      await page.waitForSelector('[data-testid="stone-7-10"]')
      await page.getByRole('button', { name: '显示与声音' }).click()
      await page.waitForSelector('[aria-label="主题"]')
    },
  },
  {
    id: 'battle-finished',
    group: 'battle',
    async boot(page) {
      await seedSession(page, session({ moves: BLACK_WINS }))
      await page.waitForSelector('[role="dialog"]')
    },
  },
  {
    /** 任务书 §三 点名的「开局少量落子」。空盘核不了棋子，这一档不能省。 */
    id: 'battle-opening',
    group: 'battle',
    async boot(page) {
      await seedSession(page, session({ moves: OPENING }))
      await page.waitForSelector('[data-testid="stone-9-9"]')
    },
  },
  {
    /**
     * 黑棋密集：中间那一片（棋盘最亮处）是黑子，边上贴暗角的是白子。
     * 同色棋子两两相邻，正好用来核「棋子阴影会不会干扰相邻棋子」。
     */
    id: 'battle-dense-black',
    group: 'battle',
    async boot(page) {
      await seedSession(page, session({ moves: denseSession(true) }))
      await page.waitForSelector('[data-testid="stone-5-12"]')
    },
  },
  {
    /** 白棋密集：同上一局，两种颜色对调——白子压在棋盘最亮处。 */
    id: 'battle-dense-white',
    group: 'battle',
    async boot(page) {
      await seedSession(page, session({ moves: denseSession(false) }))
      await page.waitForSelector('[data-testid="stone-5-12"]')
    },
  },
  {
    /**
     * 终局但**关掉弹窗**——胜利连线唯一拍得到的那一帧。
     *
     * `battle-finished` 那张图里，五颗获胜子有两颗被居中弹窗压住
     * （H 列正好穿过棋盘中线）。没有这一档，「胜利连线清晰」就没有证据。
     */
    id: 'battle-win-board',
    group: 'battle',
    async boot(page) {
      await seedSession(page, session({ moves: BLACK_WINS }))
      await page.waitForSelector('[role="dialog"]')
      await page.getByRole('button', { name: '看看棋盘' }).click()
      await page.waitForSelector('[data-testid="win-line"]')
      await page.waitForSelector('[data-testid="last-move-dot"]')
    },
  },
  {
    /**
     * AI 真的走完一手、面板上有分析结果。
     *
     * **这一档是补一个空断言**：在此之前，21 个状态里没有任何一个让 AI 走过一手
     * （`battle-ai-error` 用 Worker 桩、`battle-thinking` 在思考中就被拦下），
     * 于是「默认界面不出现算法说明」那条判据**恒真**——不是因为修好了，
     * 而是因为那段说明根本没被渲染过。
     *
     * 用 `beginner` 档 + 6 手开局：盘面简单、预算最低，不吃满 2600ms。
     */
    id: 'battle-ai-moved',
    group: 'battle',
    async boot(page) {
      // humanColor 2 = 人执白，于是第 7 手轮到 AI（黑）。开局 6 手后正是它。
      await seedSession(page, session({ moves: OPENING, humanColor: 2, difficulty: 'beginner' }))
      await page.waitForSelector('[data-testid="ai-player-view"]')
      await page.waitForSelector('[data-testid="status-pill"]:has-text("轮到你落子")')
    },
  },
  {
    /** 同上 + 点开「?」。任务书 §九 点名要「AI 技术详情」这张图，没有它就没有对照。 */
    id: 'battle-ai-moved-expanded',
    group: 'battle',
    async boot(page) {
      await seedSession(page, session({ moves: OPENING, humanColor: 2, difficulty: 'beginner' }))
      await page.waitForSelector('[data-testid="ai-player-view"]')
      await page.getByRole('button', { name: 'AI 引擎的技术详情' }).click()
      await page.waitForSelector('text=Negamax')
    },
  },
  {
    id: 'battle-ai-error',
    group: 'battle',
    async boot(page) {
      // **Worker 桩**：一 postMessage 就回一个 error 事件。截图里的 DOM 全是应用
      // 自己的错误路径渲染的，桩只负责把它触发出来（仓库自己的 e2e 也这么干）。
      await page.addInitScript(() => {
        class FailingWorker {
          listeners = {}
          addEventListener(type, handler) {
            ;(this.listeners[type] ??= []).push(handler)
          }
          removeEventListener(type, handler) {
            this.listeners[type] = (this.listeners[type] ?? []).filter((fn) => fn !== handler)
          }
          postMessage() {
            queueMicrotask(() => {
              for (const handler of this.listeners.error ?? []) {
                handler({ message: '审计用 Worker 桩：AI 引擎异常' })
              }
            })
          }
          terminate() {}
        }
        window.Worker = FailingWorker
      })
      // 29 手（奇数）→ 轮到 AI，它才会真的发请求，桩才有机可乘
      await seedSession(page, session({ moves: MIDGAME.slice(0, 29) }))
      await page.waitForSelector('[role="alert"]:has-text("AI 引擎异常")')
    },
  },
  {
    id: 'battle-finish-unsaved',
    group: 'battle',
    async boot(page) {
      // 存储不可用（隐私模式一类）：终局弹窗要如实说「已存入本次会话」（刷新就没了，
      // 棋谱库的降级横幅里写着这件事；文案刻意与「没能保存这局」等长，见 ResultDialog），
      // 同时棋盘、按钮照常可用——降级不等于不可操作。0.7.4 起这一局在会话里确实存下了，
      // 文案从「没能保存这局」改为如实说明它的寿命（`recordSaveState: 'session'`）。
      await page.addInitScript(() => {
        Object.defineProperty(window, 'indexedDB', {
          configurable: true,
          get() {
            return { open: () => { throw new Error('审计：IndexedDB 不可用') } }
          },
        })
      })
      // 必须让对局**在页面上真的结束**：`restore` 走的是「恢复」而不是
      // 「结束了一局」，不触发入库，弹窗上根本不会出现存档状态那一行。
      // 所以播种前 8 手，再由页面点下最后一手。
      await seedSession(page, session({ moves: BLACK_WINS.slice(0, 8) }))
      await page.getByTestId('intersection-7-11').click()
      await page.waitForSelector('[role="dialog"]:has-text("已存入本次会话")')
    },
  },
  {
    id: 'learn-list',
    group: 'learn',
    async boot(page) {
      await bootLearned(page, progress({ lastView: 'learn' }))
      await page.waitForSelector('[data-testid="learn-progress"]:has-text("已完成 0 / 8 节")')
    },
  },
  {
    id: 'learn-list-done',
    group: 'learn',
    async boot(page) {
      // 做过一部分的样子：完成标记与进度计数是这一页的主要视觉状态之一。
      await bootLearned(
        page,
        progress({
          lastView: 'learn',
          completedLessons: ['rules', 'two', 'three', 'four', 'double'],
        }),
      )
      await page.waitForSelector('[data-testid="learn-progress"]:has-text("已完成 5 / 8 节")')
    },
  },
  {
    id: 'learn-diagram',
    group: 'learn',
    async boot(page) {
      // 恢复上次停留的课程，再翻到带棋盘演示的那一页
      await bootLearned(
        page,
        progress({ lastView: 'learn', lastVisited: { kind: 'lesson', id: 'rules' } }),
      )
      // 第 1 页是纯文字，第 2 页才带棋盘演示
      await page.waitForSelector('button:has-text("下一步")')
      await page.getByRole('button', { name: '下一步' }).click()
      await page.waitForSelector('[data-testid="sequence-progress"]')
    },
  },
  {
    id: 'learn-practice',
    group: 'learn',
    async boot(page) {
      await openLessonPractice(page)
      await page.waitForSelector('button:has-text("要提示")')
    },
  },
  {
    id: 'learn-practice-wrong',
    group: 'learn',
    async boot(page) {
      await openLessonPractice(page)
      // 故意走一个与目标无关的点：第一课练习是「补满这一排」，(0,0) 必错
      await page.getByTestId('intersection-0-0').click()
      await page.waitForSelector('[data-testid="feedback"][data-ok="false"]')
    },
  },
  {
    id: 'learn-practice-correct',
    group: 'learn',
    async boot(page) {
      await openLessonPractice(page)
      /*
        点「解」那一格——**坐标从 DOM 里读出来，不写死**。
        点三次「要提示」之后引擎会把一种解法标在棋盘上（`Board` 的标记带
        `board-mark-x-y`），这里反解出它的 x/y 再点。写死坐标等于把答案抄进探针，
        而内容层的题只声明目标、不声明答案（`learn/types.ts`）——
        抄的那份一旦与题面不符，这张截图会照着错的点拍，还显示「做得对」。
      */
      for (let i = 0; i < 3; i++) await page.getByTestId('ask-hint').click()
      const mark = page.locator('[data-testid^="board-mark-"]').first()
      await mark.waitFor()
      const id = await mark.getAttribute('data-testid')
      const [, x, y] = /^board-mark-(\d+)-(\d+)$/.exec(id ?? '') ?? []
      await page.getByTestId(`intersection-${x}-${y}`).click()
      await page.waitForSelector('[data-testid="feedback"][data-ok="true"]')
    },
  },
  {
    id: 'learn-list-all-done',
    group: 'learn',
    async boot(page) {
      /*
        八节全做完：任务书 §十一 点名要的那张「已全部完成进度」。

        **课程 id 从页面上读，不从源码 import。** 探针跑在裸 node 下
        （`yarn ui:probe` 就是 `node bench/ui.probe.mjs`），而 `src/learn/lessons.ts`
        里是没带扩展名的 TS import，node 解析不了——构建工具那条路在这里不通。
        从 DOM 读还多一层好处：加了第 9 节课，这张图会跟着变成 9 / 9，
        而不是拿着手抄的八条假装「全部完成」。
      */
      await bootLearned(page, progress({ lastView: 'learn' }))
      const ids = await page.$$eval('[data-testid^="lesson-"]', (nodes) =>
        nodes.map((node) => (node.getAttribute('data-testid') ?? '').replace('lesson-', '')),
      )
      await seedIndexedDb(page, {
        learn: progress({ lastView: 'learn', completedLessons: ids }),
        records: [],
      })
      // 回到裸的根地址再进：阶段 C 起地址就是位置，在 `/puzzles` 上刷新不会按 lastView / lastVisited 恢复。
      await page.goto(BASE_URL)
      await waitApp(page)
      await page.waitForSelector(
        `[data-testid="learn-progress"]:has-text("已完成 ${ids.length} / ${ids.length} 节")`,
      )
    },
  },
  {
    id: 'puzzle-list',
    group: 'puzzles',
    async boot(page) {
      await bootLearned(page, progress({ lastView: 'puzzles' }))
      await page.waitForSelector('[data-testid="puzzle-progress"]:has-text("已通过 0 / 15 题")')
    },
  },
  {
    id: 'puzzle-wrong',
    group: 'puzzles',
    async boot(page) {
      await bootLearned(
        page,
        progress({ lastView: 'puzzles', lastVisited: { kind: 'puzzle', id: 'win-h' } }),
      )
      await page.waitForSelector('[data-testid="board"]')
      await page.getByTestId('intersection-0-0').click()
      await page.waitForSelector('[data-testid="feedback"][data-ok="false"]')
    },
  },
  {
    id: 'puzzle-correct',
    group: 'puzzles',
    async boot(page) {
      await bootLearned(
        page,
        progress({ lastView: 'puzzles', lastVisited: { kind: 'puzzle', id: 'win-h' } }),
      )
      await page.waitForSelector('[data-testid="board"]')
      await solveFromHint(page)
    },
  },
  {
    /* Phase 05：部分完成的首页——分类计数一半亮、推荐指向第一道没做的 */
    id: 'puzzle-list-partial',
    group: 'puzzles',
    async boot(page) {
      await bootLearned(
        page,
        progress({
          lastView: 'puzzles',
          // 「一步获胜」做了两道（该类 2 / 3），「连续冲四」做完一道
          solvedPuzzles: ['win-h', 'win-diag', 'vcf-basic'],
        }),
      )
      await page.waitForSelector('[data-testid="puzzle-progress"]:has-text("已通过 3 / 15 题")')
    },
  },
  {
    /*
      Phase 05 复查补的那一档：**某一类恰好全做完、而全局没做完**。
      `puzzle-list-partial` 拍的是 2 / 3 那一档，看不到分类计数走到 3 / 3 的样子。
    */
    id: 'puzzle-category-done',
    group: 'puzzles',
    async boot(page) {
      await bootLearned(
        page,
        progress({
          lastView: 'puzzles',
          // 「一步获胜」三道全通（3 / 3），全局仍然只有 3 / 15
          solvedPuzzles: ['win-h', 'win-diag', 'win-vertical'],
        }),
      )
      await page.waitForSelector('[data-testid="puzzle-progress"]:has-text("已通过 3 / 15 题")')
    },
  },
  {
    /* Phase 05：十五道全做完的首页（完成态文案取代主操作） */
    id: 'puzzle-all-done',
    group: 'puzzles',
    async boot(page) {
      await bootLearned(page, progress({ lastView: 'puzzles' }))
      const ids = await readPuzzleIds(page)
      await seedIndexedDb(page, {
        learn: progress({ lastView: 'puzzles', solvedPuzzles: ids }),
        records: [],
      })
      // 回到裸的根地址再进：阶段 C 起地址就是位置，在 `/puzzles` 上刷新不会按 lastView / lastVisited 恢复。
      await page.goto(BASE_URL)
      await waitApp(page)
      await page.waitForSelector(
        `[data-testid="puzzle-progress"]:has-text("已通过 ${ids.length} / ${ids.length} 题")`,
      )
    },
  },
  {
    /* Phase 05：三级提示全部揭开的样子——棋盘上标着「解」，面板里是第三级文案 */
    id: 'puzzle-hint',
    group: 'puzzles',
    async boot(page) {
      await bootLearned(
        page,
        progress({ lastView: 'puzzles', lastVisited: { kind: 'puzzle', id: 'win-h' } }),
      )
      await page.waitForSelector('[data-testid="board"]')
      await revealHint(page)
      await page.waitForSelector('[data-testid="hint"]')
      await page.locator('[data-testid^="board-mark-"]').first().waitFor()
    },
  },
  {
    /* Phase 05：做到题库最后一道——结束状态（不是「下一题」，也不谎称全部通过） */
    id: 'puzzle-last-step',
    group: 'puzzles',
    async boot(page) {
      await bootLearned(page, progress({ lastView: 'puzzles' }))
      const ids = await readPuzzleIds(page)
      await seedIndexedDb(page, {
        learn: progress({
          lastView: 'puzzles',
          lastVisited: { kind: 'puzzle', id: ids[ids.length - 1] },
        }),
        records: [],
      })
      // 回到裸的根地址再进：阶段 C 起地址就是位置，在 `/puzzles` 上刷新不会按 lastView / lastVisited 恢复。
      await page.goto(BASE_URL)
      await waitApp(page)
      await page.waitForSelector('[data-testid="board"]')

      await solveFromHint(page)
    },
  },
  {
    id: 'review-empty',
    group: 'review',
    async boot(page) {
      await bootLearned(page, progress({ lastView: 'review' }), { records: [] })
      await page.waitForSelector('text=还没有保存的对局')
    },
  },
  {
    id: 'review-library',
    group: 'review',
    async boot(page) {
      await bootLearned(page, progress({ lastView: 'review' }), { records: RECORDS })
      await page.waitForSelector('[data-testid="record-3"]')
    },
  },
  {
    id: 'review-replay',
    group: 'review',
    async boot(page) {
      await bootLearned(page, progress({ lastView: 'review' }), { records: RECORDS })
      await page.getByTestId('record-1').click()
      // 打开时游标在第 0 手，一路走到终局：编号徽标与胜利连线都在这一帧上
      await stepReplayToEnd(page, BLACK_WINS.length)
    },
  },
  {
    id: 'review-analysis',
    group: 'review',
    async boot(page) {
      await bootLearned(page, progress({ lastView: 'review' }), { records: RECORDS })
      await page.getByTestId('record-1').click()
      await stepReplayToEnd(page, BLACK_WINS.length)
      await page.getByRole('button', { name: '开始分析' }).click()
      // 分析逐手串行（9 手 × 400ms 预算）。等它**跑完**而不是等第一条结论——
      // 全部与引擎一致时一张结论卡都不会出现，等 verdict 会永远等不到。
      await page.waitForSelector('[data-testid="analysis-progress"]:has-text("已完成 9 / 9 手")', {
        timeout: 90_000,
      })
    },
  },
  {
    id: 'review-replay-start',
    group: 'review',
    async boot(page) {
      await bootLearned(page, progress({ lastView: 'review' }), { records: RECORDS })
      await page.getByTestId('record-1').click()
      // 开局那一帧：空盘、时间轴在最左、「开局」与「上一步」都是禁用的
      await page.waitForSelector('[data-testid="move-counter"]:has-text("0 / 9")')
    },
  },
  {
    id: 'review-replay-mid',
    group: 'review',
    async boot(page) {
      await bootLearned(page, progress({ lastView: 'review' }), { records: RECORDS })
      await page.getByTestId('record-1').click()
      // 中盘：用**时间轴**定位，不再一路点「下一步」——顺带让这条状态
      // 走一遍新控件，图里也就能看到滑块停在中间的样子
      await page.getByLabel('回放手数').fill('4')
      await page.waitForSelector('[data-testid="move-counter"]:has-text("4 / 9")')
    },
  },
  {
    id: 'review-analyzing',
    group: 'review',
    async boot(page) {
      await bootLearned(page, progress({ lastView: 'review' }), { records: RECORDS })
      await page.getByTestId('record-1').click()
      await stepReplayToEnd(page, BLACK_WINS.length)
      await page.getByRole('button', { name: '开始分析' }).click()
      // 点在「开始分析」之后**立刻**取这一帧：进度行一出现就说明在跑
      await page.waitForSelector('[data-testid="analysis-progress"]')
    },
  },
  {
    id: 'review-verdict-selected',
    group: 'review',
    async boot(page) {
      await bootLearned(page, progress({ lastView: 'review' }), { records: RECORDS })
      await page.getByTestId('record-1').click()
      await stepReplayToEnd(page, BLACK_WINS.length)
      await page.getByRole('button', { name: '开始分析' }).click()
      await page.waitForSelector('[data-testid="analysis-progress"]:has-text("已完成 9 / 9 手")', {
        timeout: 90_000,
      })
      // 点第一条结论：棋盘跳到那一手、卡片高亮——就是「点击关键手之后」那一帧
      await page.getByTestId(/^verdict-/).first().click()
      await page.waitForSelector('[data-testid^="verdict-"][data-selected="true"]')
    },
  },
]

/** 走到回放终局。`下一步` 到末手会自动禁用，所以按手数点即可。 */
async function stepReplayToEnd(page, total) {
  await page.waitForSelector('[data-testid="move-counter"]')
  for (let i = 0; i < total; i++) {
    await page.getByRole('button', { name: '下一步' }).click()
  }
  await page.waitForSelector(`[data-testid="move-counter"]:has-text("${total} / ${total}")`)
}

/** 打开第一课的练习页：第 1 页纯文字 → 第 2、3 页图解 → 练习。 */
async function openLessonPractice(page) {
  await bootLearned(
    page,
    progress({ lastView: 'learn', lastVisited: { kind: 'lesson', id: 'rules' } }),
  )
  await page.waitForSelector('button:has-text("下一步")')
  // 最后一步的按钮是「进入练习 →」（Phase 04 改的），不是「下一步」
  for (let i = 0; i < 2; i++) await page.getByRole('button', { name: '下一步' }).click()
  await page.getByRole('button', { name: '进入练习 →' }).click()
  await page.waitForSelector('[data-testid="board"]')
}

/** 对战页的存档走 localStorage，在导航之前落好。 */
async function seedSession(page, value) {
  await page.addInitScript(
    (payload) => localStorage.setItem('gomoku-lab:session', payload),
    JSON.stringify(value),
  )
  await page.goto(BASE_URL)
  await waitApp(page)
}

/** 教学 / 残局 / 复盘三页的状态在 IndexedDB 里，落库之后必须重载才生效。 */
async function bootLearned(page, learn, extra = {}) {
  await page.goto(BASE_URL)
  await seedIndexedDb(page, { learn, records: extra.records ?? [] })
  await page.reload()
  await waitApp(page)
}

/**
 * 残局题目的 id，**从页面上读**，不从源码 import——探针跑在裸 node 下，
 * 解析不了没带扩展名的 TS import（`learn-list-all-done` 那儿的注释写了同一件事）。
 * 从 DOM 读还多一层好处：题库换了，这些状态跟着变，而不是拿着手抄的一份假装同步。
 *
 * 选择器带 `[data-done]`：残局的进度块也用 `puzzle-` 前缀（`puzzle-progress`、
 * `puzzle-progress-bar`……），只有卡片带这个属性。
 */
async function readPuzzleIds(page) {
  return page.$$eval('[data-testid^="puzzle-"][data-done]', (nodes) =>
    nodes.map((node) => (node.getAttribute('data-testid') ?? '').replace('puzzle-', '')),
  )
}

/** 连点三次「要提示」，把三级提示揭满。 */
async function revealHint(page) {
  for (let i = 0; i < 3; i++) {
    await page.getByRole('button', { name: /要提示|再具体一点/ }).click()
  }
}

/**
 * 揭满提示，从**棋盘上的标记**读回解法坐标再落子，等判定为对；连续冲四的题一手手走到五子。
 *
 * **不写死任何答案坐标**——那正是这套题库的设计（答案由引擎现场算出来），
 * 所以剧本只能这么写。三处残局状态共用这一份（此前是逐字抄了两遍 + 一遍半）。
 */
async function solveFromHint(page) {
  const hint = page.getByTestId('ask-hint')
  const feedback = page.locator('[data-testid="feedback"][data-ok="true"]')
  do {
    // 对方的子落下之前按钮是禁用的
    await page.locator('[data-testid="ask-hint"]:enabled').waitFor()
    while (await hint.isEnabled()) await hint.click()
    const mark = page.locator('[data-testid^="board-mark-"]').first()
    await mark.waitFor()
    const testId = await mark.getAttribute('data-testid')
    const [, x, y] = /board-mark-(\d+)-(\d+)/.exec(testId)
    await page.getByTestId(`intersection-${x}-${y}`).click()
    await feedback.waitFor()
  } while ((await feedback.textContent()).includes('接着走'))
}

// ── 量测 ────────────────────────────────────────────────────────

/**
 * 在页面里跑的一组量测。**全部输出数字与选择器，不输出判断**——
 * 判断留在报告里写，探针只负责把事实带回来。
 */
const MEASURE = () => {
  const vw = document.documentElement.clientWidth
  const vh = document.documentElement.clientHeight

  const parse = (value) => {
    const match = /rgba?\(([^)]+)\)/.exec(value ?? '')
    if (match === null) return null
    const [r, g, b, a = 1] = match[1].split(/[,\s/]+/).filter(Boolean).map(Number)
    return { r, g, b, a }
  }
  const over = (top, bottom) => ({
    r: top.r * top.a + bottom.r * (1 - top.a),
    g: top.g * top.a + bottom.g * (1 - top.a),
    b: top.b * top.a + bottom.b * (1 - top.a),
    a: 1,
  })
  const luminance = ({ r, g, b }) => {
    const channel = (value) => {
      const c = value / 255
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    }
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
  }
  const contrast = (a, b) => {
    const la = luminance(a)
    const lb = luminance(b)
    const [hi, lo] = la > lb ? [la, lb] : [lb, la]
    return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100
  }

  /** 元素的有效背景：沿祖先链把半透明背景合成到底，遇到渐变就认输。 */
  const effectiveBackground = (element) => {
    const stack = []
    let node = element
    while (node !== null && node instanceof Element) {
      const style = getComputedStyle(node)
      if (style.backgroundImage !== 'none') return null
      const color = parse(style.backgroundColor)
      if (color !== null && color.a > 0) {
        stack.push(color)
        if (color.a >= 1) break
      }
      node = node.parentElement
    }
    let base = { r: 255, g: 255, b: 255, a: 1 }
    for (let i = stack.length - 1; i >= 0; i--) base = over(stack[i], base)
    return base
  }

  const describe = (element) => {
    const testId = element.getAttribute('data-testid')
    const tag = element.tagName.toLowerCase()
    const text = (element.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 24)
    return `${tag}${testId === null ? '' : `[${testId}]`}${text === '' ? '' : `{${text}}`}`
  }

  const rectOf = (element) => {
    if (element === null) return null
    const r = element.getBoundingClientRect()
    return {
      x: Math.round(r.x),
      y: Math.round(r.y),
      w: Math.round(r.width),
      h: Math.round(r.height),
    }
  }

  /**
   * 从 `:root` 的计算样式里读一个颜色令牌，解析不了返回 null。
   *
   * 两个坑，各踩过一次，两次的表现都是**整块量测静默地全 null**：
   *
   * 1. **`getPropertyValue` 返回的字符串带前导空格**（自定义属性保留原样空白）→ 要 trim；
   * 2. **令牌是十六进制写的**（`#5c5c63`），而 `parse()` 只认 `rgb()/rgba()` 语法
   *    ——它服务的是 DOM 计算样式那条路，那边浏览器给的一律是 `rgb(...)`。
   *    所以这里先把 `#rgb` / `#rrggbb` 归一成 `rgb(...)` 再交给它。
   */
  const token = (name) => {
    const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
    const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(raw)
    if (hex !== null) {
      const body = hex[1]
      const full =
        body.length === 3
          ? body
              .split('')
              .map((ch) => ch + ch)
              .join('')
          : body
      const [r, g, b] = [0, 2, 4].map((i) => Number.parseInt(full.slice(i, i + 2), 16))
      return { r, g, b, a: 1 }
    }
    return parse(raw)
  }

  /** 元素的计算 `fill` / `stroke`（`var()` 在这里已经被浏览器解析成实际颜色）。 */
  const paint = (element, prop) =>
    element === null ? null : parse(getComputedStyle(element).getPropertyValue(prop))

  const round2 = (value) => Math.round(value * 100) / 100

  /**
   * 网格线的设备像素宽度。
   *
   * 棋盘 viewBox 是 16 个用户单位（`MARGIN 1 + EXTENT 14 + MARGIN 1`），
   * 所以 1 用户单位 = 棋盘宽 / 16。
   */
  const gridLineMetrics = () => {
    const grid = document.querySelector('[data-testid="board-grid"]')
    const boardEl = document.querySelector('[data-testid="board"]')
    if (grid === null || boardEl === null) return null

    const strokeWidth = Number.parseFloat(
      grid.getAttribute('stroke-width') ?? getComputedStyle(grid).strokeWidth,
    )
    const unitPx = boardEl.getBoundingClientRect().width / 16
    const dpr = window.devicePixelRatio

    return {
      userUnits: strokeWidth,
      unitPx: round2(unitPx),
      dpr,
      devicePx: round2(strokeWidth * unitPx * dpr),
    }
  }

  /**
   * 棋盘装饰的对比度。
   *
   * **为什么单开一个函数**：下面那个对比度循环对 SVG 直接 `continue`
   * （「底色是木纹渐变，量不了」）。跳过是对的——但它跳掉的不只是坐标标签，
   * 还有最后一手标记、胜利连线、标记文字这三组**必须看得见**的东西。
   * 量不了渐变，就把该量的两两组合挑出来单独量。
   *
   * 棋子对木色只**记录**不设阈值：黑子边缘在深色主题下贴着底（≈1:1），
   * 而它在截图里清清楚楚——可辨性来自高光表达的形状，不是边界的亮度差。
   * 拿亮度当门禁会逼着人去给棋子加白边（理由见 PHASE_03.md §3.4.1）。
   */
  const boardContrastMetrics = () => {
    const out = {
      lastMoveDot: null,
      winRing: null,
      markText: null,
      stones: null,
      note: null,
    }

    const stone = {
      blackA: token('--c-stone-black-a'),
      blackB: token('--c-stone-black-b'),
      whiteA: token('--c-stone-white-a'),
      whiteB: token('--c-stone-white-b'),
    }
    const boardA = token('--c-board-a')
    const boardB = token('--c-board-b')

    if (stone.blackA !== null && stone.blackB !== null && boardA !== null && boardB !== null) {
      // 木色是渐变，取**两端里最不利的那一端**——那是棋子最容易糊掉的地方
      const worst = (fg) => round2(Math.min(contrast(fg, boardA), contrast(fg, boardB)))
      out.stones = {
        blackEdge: worst(stone.blackB),
        blackBody: worst(stone.blackA),
        whiteEdge: worst(stone.whiteB),
        whiteBody: worst(stone.whiteA),
      }
    }

    // 最后一手：与**所在棋子**的对比。最不利的一侧是棋子渐变里离它最近的那端。
    const dot = document.querySelector('[data-testid="last-move-dot"]')
    if (dot !== null) {
      const fill = paint(dot, 'fill')
      const onBlack = dot.getAttribute('fill') === 'var(--c-stone-white-a)'
      const bg = onBlack ? [stone.blackA, stone.blackB] : [stone.whiteA, stone.whiteB]
      if (fill !== null && bg[0] !== null && bg[1] !== null) {
        out.lastMoveDot = {
          fill: dot.getAttribute('fill'),
          radius: Number.parseFloat(dot.getAttribute('r') ?? '0'),
          // 与半径一起报出来，「在最小棋盘上还剩几 px」才不用另算
          diameterPxAt320: round2(Number.parseFloat(dot.getAttribute('r') ?? '0') * 2 * (320 / 16)),
          ratio: round2(Math.min(contrast(fill, bg[0]), contrast(fill, bg[1]))),
          threshold: 3,
        }
      }
    }

    /*
     * 胜利环：画在棋子**上面**（r=0.49 的那一圈）。
     *
     * 它是**双色**的——反色晕（宽）+ 强调色环（窄）盖在上面，与焦点环同一套 recipe。
     * 判据因此是「**两者之中至少有一个**对所在棋子达到 3:1」：
     * 实测 `--c-accent` 压在黑子上只有 1.25:1，而反色晕正好补上那一侧。
     * 拿单色去判会把它判成不合格，然后逼着人去改一个其实看得见的东西。
     */
    const winRing = document.querySelector('[data-testid="win-ring"]')
    const winHalo = document.querySelector('[data-testid="win-ring-halo"]')
    if (winRing !== null && winHalo !== null) {
      const accent = paint(winRing, 'stroke')
      const halo = paint(winHalo, 'stroke')
      // 晕的填色直接说明它压在哪一色的棋子上（与最后一手点同一套约定）
      const onBlack = winHalo.getAttribute('stroke') === 'var(--c-stone-white-a)'
      const bg = onBlack ? [stone.blackA, stone.blackB] : [stone.whiteA, stone.whiteB]
      if (accent !== null && halo !== null && bg[0] !== null && bg[1] !== null) {
        const worst = (fg) => Math.min(contrast(fg, bg[0]), contrast(fg, bg[1]))
        out.winRing = {
          onBlack,
          accent: round2(worst(accent)),
          halo: round2(worst(halo)),
          best: round2(Math.max(worst(accent), worst(halo))),
          threshold: 3,
        }
      }
    }

    /*
     * 终局时**有几颗获胜子被弹窗盖住**。
     *
     * 这条此前是「记录不判」，触发线设在「遮 ≥3 颗才考虑动」——那等于把一条
     * 能自动判的判据写成人工判断。弹窗贴下沿之后它就该是 0，于是它变成判据。
     */
    const winners = [...document.querySelectorAll('[data-testid="board"] [data-win]')]
    if (winners.length > 0) {
      const dialogRect = document.querySelector('[role="dialog"]')?.getBoundingClientRect() ?? null
      const covered = winners.filter((element) => {
        if (dialogRect === null) return false
        const r = element.getBoundingClientRect()
        return (
          r.left < dialogRect.right &&
          r.right > dialogRect.left &&
          r.top < dialogRect.bottom &&
          r.bottom > dialogRect.top
        )
      }).length
      out.winStones = { total: winners.length, covered }
    }

    // 标记文字 vs 标记底色（字对底，阈值是 4.5 而不是 3）
    // 红环（走错的那一手）没有字也没有底牌，不归这一条判
    const markGroup = document.querySelector('[data-testid^="board-mark-"]:not([data-shape="ring"])')
    if (markGroup !== null) {
      const text = markGroup.querySelector('text')
      const fill = paint(text, 'fill')
      if (markGroup.getAttribute('data-shape') === 'ink') {
        /*
         * 印在棋子上的数字（回放的手数）：没有底牌，底就是**所在的那颗棋子**。
         * 棋子是径向渐变，取两端里最不利的一端——与上面「最后一手」同一个量法。
         * 逐个看全盘的数字、报最差的那个：第一手是黑子白字，白子黑字得走到第二手才出现。
         */
        let worst = null
        for (const group of document.querySelectorAll('[data-testid^="board-mark-"][data-shape="ink"]')) {
          const label = group.querySelector('text')
          const ink = paint(label, 'fill')
          const raw = label?.getAttribute('fill')
          const bg =
            raw === 'var(--c-stone-white-a)'
              ? [stone.blackA, stone.blackB]
              : raw === 'var(--c-stone-black-b)'
                ? [stone.whiteA, stone.whiteB]
                : [boardA, boardB]
          if (ink === null || bg[0] === null || bg[1] === null) continue
          const ratio = round2(Math.min(contrast(ink, bg[0]), contrast(ink, bg[1])))
          if (worst === null || ratio < worst) worst = ratio
        }
        if (worst !== null) out.markText = { tone: 'ink', shape: 'ink', ratio: worst, threshold: 4.5 }
      } else {
        const shape = markGroup.querySelector('circle, rect')
        const background = paint(shape, 'fill')
        if (fill !== null && background !== null) {
          out.markText = {
            tone: markGroup.getAttribute('data-tone'),
            shape: markGroup.getAttribute('data-shape'),
            ratio: round2(contrast(fill, background)),
            threshold: 4.5,
          }
        }
      }
    }

    if (out.stones !== null && out.stones.blackEdge < 2) {
      out.note = '棋子对木色的亮度对比只作记录，不作判据（见 PHASE_03.md §3.4.1）'
    }

    return out
  }

  const all = [...document.querySelectorAll('*')]
  const visible = (element) => {
    const r = element.getBoundingClientRect()
    if (r.width === 0 || r.height === 0) return false
    const style = getComputedStyle(element)
    return style.visibility !== 'hidden' && style.display !== 'none'
  }

  /**
   * 纵向装不下的滚动容器。
   *
   * 侧栏是 `overflow-y-auto`，装不下时**界面看起来完全正常**——只是有几块
   * 面板落在折线以下。不量它，「右栏四块面板在 900px 高度下要滚」这件事
   * 在截图上很难看出来。
   */
  const scrollContainers = []
  for (const element of all) {
    if (!visible(element)) continue
    const style = getComputedStyle(element)
    if (style.overflowY !== 'auto' && style.overflowY !== 'scroll') continue
    if (element.scrollHeight <= element.clientHeight + 1) continue
    scrollContainers.push({
      element: describe(element),
      clientHeight: element.clientHeight,
      scrollHeight: element.scrollHeight,
      hidden: element.scrollHeight - element.clientHeight,
    })
  }

  const overflowing = []
  const clipped = []
  for (const element of all) {
    if (!visible(element)) continue
    // `sr-only` 那类元素是 1×1 且刻意裁掉的（例如棋盘播报），不是布局问题
    if (element.clientWidth <= 2 || element.clientHeight <= 2) continue
    const r = element.getBoundingClientRect()
    if (r.right > vw + 0.5 || r.left < -0.5) {
      overflowing.push({ element: describe(element), ...rectOf(element) })
    }
    if (
      element.scrollWidth > element.clientWidth + 1 &&
      ['hidden', 'clip'].includes(getComputedStyle(element).overflowX)
    ) {
      clipped.push({
        element: describe(element),
        clientWidth: element.clientWidth,
        scrollWidth: element.scrollWidth,
      })
    }
  }

  // 字号直方图：只看真正承载文字的节点，避免把容器算进去
  const fontHistogram = {}
  const typeSamples = new Map()
  const contrastRows = []
  for (const element of all) {
    if (!visible(element)) continue
    const hasText = [...element.childNodes].some(
      (node) => node.nodeType === 3 && node.textContent.trim() !== '',
    )
    if (!hasText) continue

    const style = getComputedStyle(element)
    const size = style.fontSize
    fontHistogram[size] = (fontHistogram[size] ?? 0) + 1

    const key = `${size}|${style.lineHeight}|${style.color}|${style.fontWeight}`
    if (!typeSamples.has(key)) {
      typeSamples.set(key, {
        fontSize: size,
        lineHeight: style.lineHeight,
        color: style.color,
        weight: style.fontWeight,
        sample: describe(element),
        count: 0,
      })
    }
    typeSamples.get(key).count++

    // 棋盘上的 SVG 文字（坐标、编号徽标）底色是木纹渐变，量不了，如实跳过
    if (element instanceof SVGElement) continue
    const foreground = parse(style.color)
    const background = foreground === null || foreground.a === 0 ? null : effectiveBackground(element)
    if (foreground === null || background === null) continue

    const composited = foreground.a < 1 ? over(foreground, background) : foreground
    const ratio = contrast(composited, background)
    const px = Number.parseFloat(size)
    const large = px >= 24 || (px >= 18.66 && Number(style.fontWeight) >= 700)
    const threshold = large ? 3 : 4.5

    if (ratio < threshold) {
      contrastRows.push({
        element: describe(element),
        fontSize: size,
        weight: style.fontWeight,
        color: style.color,
        ratio,
        threshold,
      })
    }
  }

  // 命中区：WCAG 2.5.8 的 24px 下限，以及移动端常用的 44px 建议值
  const targets = []
  const interactive =
    'button, a[href], input, select, textarea, [role="radio"], [role="switch"], [tabindex]:not([tabindex="-1"])'
  for (const element of document.querySelectorAll(interactive)) {
    if (!visible(element)) continue
    const r = element.getBoundingClientRect()
    const w = Math.round(r.width)
    const h = Math.round(r.height)
    if (w < 44 || h < 44) {
      targets.push({ element: describe(element), w, h, under24: w < 24 || h < 24 })
    }
  }

  const headings = [...document.querySelectorAll('h1, h2, h3, h4')]
    .filter(visible)
    .map((element) => ({
      level: element.tagName.toLowerCase(),
      text: (element.textContent ?? '').trim().replace(/\s+/g, ' '),
      /*
       * 顶边与高度。**没有几何就判不了「内容落在折线以下」**——
       * `PLAN.md` 的验收标准 1 写着「`棋谱` 顶边 ≤ 750」，
       * 而这份量测此前只记 `level` 与 `text`，那条判据一直判不了。
       * 覆盖棘轮按 `level:text` 比对，多这两个字段不影响它。
       */
      top: Math.round(element.getBoundingClientRect().top),
      h: Math.round(element.getBoundingClientRect().height),
    }))

  const buttons = [...document.querySelectorAll('button')]
    .filter(visible)
    .map((element) => (element.textContent ?? '').trim().replace(/\s+/g, ' '))
    .filter((text) => text !== '')

  const main = document.querySelector('main')
  const board = document.querySelector('[data-testid="board"]')
  const header = document.querySelector('header')
  const asides = [...document.querySelectorAll('aside')].filter(visible)

  // 棋盘上的小字与命中区：坐标标签是个 SVG <text>，字号按用户坐标算，
  // 换算成 CSS 像素才知道它到底几 px；命中区同理。
  const coord = document.querySelector('[data-testid="coord"]')
  const intersection = document.querySelector('[data-testid="intersection-0-0"]')
  const counterRect = (element) => {
    if (element === null) return null
    const r = element.getBoundingClientRect()
    return {
      width: Math.round(r.width * 100) / 100,
      height: Math.round(r.height * 100) / 100,
    }
  }

  // 状态药丸里那个转圈。`animate-spin` 是 Tailwind 的动画，不在
  // index.css 的 `prefers-reduced-motion` 名单里——把动画名带回来，
  // 「减少动态下它照转」这句话才有据可查。
  const spinner = document.querySelector('[data-testid="status-pill"] .animate-spin')

  return {
    boardDetails: {
      coordText: counterRect(coord),
      intersectionHit: counterRect(intersection),
    },
    spinner: spinner === null ? null : {
      animationName: getComputedStyle(spinner).animationName,
      animationDuration: getComputedStyle(spinner).animationDuration,
    },
    metaThemeColor:
      document.querySelector('meta[name="theme-color"]')?.getAttribute('content') ?? null,
    scrollContainers,
    viewport: { vw, vh },
    document: {
      scrollWidth: document.documentElement.scrollWidth,
      scrollHeight: document.documentElement.scrollHeight,
      horizontalOverflow: document.documentElement.scrollWidth > vw,
      bodyScrollHeight: document.body.scrollHeight,
    },
    regions: {
      header: rectOf(header),
      main: rectOf(main),
      asides: asides.map(rectOf),
      mainGridTemplate: main === null ? null : getComputedStyle(main).gridTemplateColumns,
    },
    board: rectOf(board),
    /*
     * 网格线的**设备像素**宽度。
     *
     * 任务书 §二 点名要「避免在高分辨率屏幕上出现明显的线条模糊」。
     * SVG 的描边宽度是用户单位，换算到设备像素之后如果不是整数就会抗锯齿——
     * 这不是缺陷，但**「是不是细到碎掉」需要一个数**：
     * 判据是 ≥ 0.5 设备像素（见 `checkCriteria` 第 6 条）。
     */
    gridLine: gridLineMetrics(),
    /*
     * 棋盘装饰的对比度：最后一手标记 / 胜利连线 / 标记文字。
     *
     * 这三组此前**完全没有守卫**——探针在下面的对比度循环里
     * `if (element instanceof SVGElement) continue`（底色是木纹渐变，量不了）。
     * 量不了就把该量的东西挑出来单独量，而不是一起跳过。
     */
    boardContrast: boardContrastMetrics(),
    boardRatioOfViewport:
      board === null ? null : Math.round(((board.getBoundingClientRect().width / vw) * 100 + Number.EPSILON) * 10) / 10,
    statusPill: document.querySelector('[data-testid="status-pill"]')?.textContent?.trim() ?? null,
    fontHistogram,
    typeSamples: [...typeSamples.values()].sort(
      (a, b) => Number.parseFloat(b.fontSize) - Number.parseFloat(a.fontSize),
    ),
    contrastViolations: contrastRows,
    smallTargets: targets,
    headings,
    buttons,
    overflowing: overflowing.slice(0, 40),
    clipped: clipped.slice(0, 40),
    counts: {
      elements: all.length,
      overflowing: overflowing.length,
      clipped: clipped.length,
      contrastViolations: contrastRows.length,
      smallTargets: targets.length,
    },
  }
}

// ── 主流程 ──────────────────────────────────────────────────────

/** 端口上已经有东西在听就是 true（连得上即占用，不管它是不是 HTTP）。 */
function portInUse() {
  return new Promise((resolvePort) => {
    const socket = connect({ host: '127.0.0.1', port: PORT })
    socket.once('connect', () => {
      socket.destroy()
      resolvePort(true)
    })
    socket.once('error', () => resolvePort(false))
  })
}

/** 子进程的退出状态；`null` 表示还活着。 */
let serverExit = null

/**
 * `PORT` 上正在 LISTEN 的进程 PID。
 *
 * lsof 是 macOS 自带、GitHub Actions 的 ubuntu runner 预装的；**查不清就失败关闭**——
 * 「不知道谁在听」不能当成「是自己在听」。lsof 没匹配到监听者时退出码为 1、stdout 为空，
 * 那是「没人听」，不是错误。
 */
async function listeningPids() {
  try {
    const { stdout } = await execFileAsync('lsof', ['-nP', `-iTCP:${PORT}`, '-sTCP:LISTEN', '-t'], { timeout: 10_000 })
    return stdout
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map(Number)
  } catch (err) {
    if (err.code === 1 && String(err.stdout ?? '').trim() === '') return []
    throw new Error(
      `lsof 查不到 ${PORT} 的监听进程（${err.code ?? err.message}）：无法确认 200 是不是自己起的服务给的，探针中止`,
    )
  }
}

/*
 * 起服务器前先探端口，占用就响亮失败。以前不探：5184 上要是坐着别的工作树 / 别的代理
 * 的 dev server，自己这份因 --strictPort 起不来（stdio 又是 ignore，看不见），
 * 而 waitForServer 照样从别人的服务拿到 200，于是量的是别人的代码，照样报绿。
 *
 * 但「探测」与「spawn」之间仍有 TOCTOU：判空之后、vite 绑定之前，别的工作树可能抢先
 * 绑上 5184。所以端口探测只是第一道；200 之后还必须确认监听 PID 是自己的子进程
 * （waitForServer 里的 listeningPids）。为了拿到可比的 PID，这里**直接 spawn
 * `node vite/bin/vite.js`**，而不是 `yarn vite`——中间的 yarn 进程不监听端口，
 * 监听的是它的子进程，还要再爬一层进程树才判得清。
 */
async function startDevServer() {
  if (await portInUse()) {
    console.error(
      `✗ ${BASE_URL} 已被占用：探针要量自己起的 dev server，不复用现成的服务（它可能是别的工作树的代码）。\n` +
        `  先停掉占着 ${PORT} 的进程（\`lsof -nP -iTCP:${PORT} -sTCP:LISTEN\`）再跑。`,
    )
    process.exit(2)
  }
  const viteBin = resolve(repoRoot, 'node_modules/vite/bin/vite.js')
  if (!existsSync(viteBin)) {
    console.error(`✗ 找不到 ${viteBin}：探针直接用它起 dev server（这样监听 PID 才是自己这个子进程）。先 yarn install。`)
    process.exit(2)
  }
  const child = spawn(
    process.execPath,
    [viteBin, '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'],
    // stderr 透传：vite 起不来（端口被抢、配置错）时要看得见原因。
    { cwd: repoRoot, stdio: ['ignore', 'ignore', 'inherit'] },
  )
  child.once('exit', (code, signal) => {
    serverExit = { code, signal }
  })
  return child
}

async function waitForServer(child) {
  let lastForeign = []
  for (let attempt = 0; attempt < 60; attempt++) {
    // 自己的子进程已经退了：哪怕端口上此刻有响应，也不是它的，不能开测。
    if (serverExit !== null) {
      throw new Error(
        `dev server 子进程提前退出（退出码 ${serverExit.code ?? '无'}，信号 ${serverExit.signal ?? '无'}），探针中止`,
      )
    }
    let response
    try {
      response = await fetch(BASE_URL)
    } catch {
      await delay(500)
      continue // 还没起来
    }
    if (!response.ok) {
      await delay(500)
      continue
    }
    // 200 只证明「有人在答」，不证明是**自己**的服务。监听 PID 必须是自己 spawn 的
    // 那个进程；否则（TOCTOU 窗口里别的工作树抢先绑了端口）继续等——自己的子进程
    // 要么随后绑上，要么因 --strictPort 退出并在下一轮报错。
    const pids = await listeningPids()
    if (pids.includes(child.pid)) return
    lastForeign = pids
    await delay(500)
  }
  throw new Error(
    `dev server 在 ${BASE_URL} 上没起来` +
      (lastForeign.length > 0
        ? `：端口上的监听进程是 ${lastForeign.join('、')}，不是自己的子进程 ${child.pid}`
        : ''),
  )
}

const args = process.argv.slice(2)
/**
 * `--merge`：把本次结果并回已有的 `measurements.json`，而不是整份覆盖。
 *
 * 修好某一个状态之后只想重拍它，不该被迫把一百多张都重来一遍。
 */
const merge = args.includes('--merge')
/** 位置参数即状态名，留空表示全部（`--out` 的值要被排掉）。 */
const only = args.filter(
  (value, index) => !value.startsWith('-') && args[index - 1] !== '--out',
)

// 指名的状态有任何一个不存在（多半是打错字）就响亮地失败——在起 dev server 之前。
// 否则一个都没量到也会印「✓ 七条量化判据全部通过（本次 0 条量测）」并退出 0。
const unknownStates = only.filter((id) => !STATES.some((state) => state.id === id))
if (unknownStates.length > 0) {
  console.error(`✗ 没有这些状态：${unknownStates.join('、')}。可用的状态：${STATES.map((s) => s.id).join('、')}`)
  process.exit(2)
}

/*
 * **别让一次手滑毁掉基线。**
 *
 * `--out` 只是「可以换个目录」，不带它跑一次照样整份覆写 `before/`——
 * 而基线一旦没了，「改好了没有」就没有对照物了，这是不可逆的损失。
 * 所以默认目录已存在量测报告时必须显式 `--force`，否则直接拒绝开跑。
 * 这道闸门是量出来的教训：光在文档里写「记得加 --out」挡不住手滑。
 *
 * **必须排在 `startDevServer()` 之前**：它拒绝时走 `process.exit(2)`，
 * 若 dev server 已经 spawn，子进程会成孤儿、一直占着 5184，下次探针因端口被占而失败
 * （实际发生过）。在起服务器之前拒绝，就没有子进程要收。
 */
if (OUT_DIR.endsWith(`/${DEFAULT_DIR}`) && !process.argv.includes('--force')) {
  const existing = await readFile(resolve(OUT_DIR, 'measurements.json'), 'utf8').catch(() => null)
  if (existing !== null) {
    console.error(
      `拒绝覆盖基线：${resolve(OUT_DIR, 'measurements.json')} 已存在。\n` +
        `  · 改版之后重拍请用：yarn ui:probe --out after-phaseNN\n` +
        `  · 确实要重拍基线（例如基线本身拍错了）才加 --force`,
    )
    process.exit(2)
  }
}

const server = await startDevServer()
/*
 * **dev server 只有一个出口：`shutdown()`。**
 *
 * spawn 之后任何退出路径（正常结束、`finally`、`process.exit`、收到信号）都得把子进程收掉，
 * 否则它成孤儿占着 5184，下一次探针就起不来。统一挂在 `'exit'` 上：无论谁调的 `process.exit`，
 * 进程退出前都会同步走到这里（`child.kill` 是同步的）。信号默认会直接杀掉本进程而不触发
 * `'exit'`，所以显式把它们转成 `process.exit`。spawn 之前的 `process.exit(2)`（端口被占、
 * 找不到 vite、状态名打错、拒绝覆盖基线）没有子进程，本来就不需要收。
 */
function shutdown() {
  if (server.exitCode === null && server.signalCode === null) server.kill('SIGTERM')
}
process.on('exit', shutdown)
for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) {
  process.once(signal, () => process.exit(code))
}
let browser
const measurements = []
let shot = 0

try {
  await waitForServer(server)
  await mkdir(OUT_DIR, { recursive: true })

  browser = await chromium.launch({ channel: 'chrome' })

  const states = only.length > 0 ? STATES.filter((state) => only.includes(state.id)) : STATES

  for (const state of states) {
    for (const entry of matrix()) {
      const sizes = [{ id: entry.id, width: entry.width, height: entry.height }]
      // 矮窗口的补充采样只在浅色的 1440 那一档加，别在每个主题里重复一遍
      if (SHORT_FOR.has(state.id) && entry.theme === 'light' && entry.id === '1440') {
        sizes.push(...SHORT)
      }

      for (const size of sizes) {
        const context = await browser.newContext({
          viewport: { width: size.width, height: size.height },
          deviceScaleFactor: 1,
        })
        const page = await context.newPage()

        // 主题通过设置里的偏好落地，不靠 colorScheme——应用的两套主题就是由它切的
        await page.addInitScript(
          (theme) =>
            localStorage.setItem(
              'gomoku-lab:settings',
              JSON.stringify({ state: { theme, showCoords: true, soundEnabled: true }, version: 0 }),
            ),
          entry.theme,
        )

        const startedAt = Date.now()
        try {
          await state.boot(page)
        } catch (error) {
          // 带上当时的界面事实再抛：只有一句「等待超时」的诊断价值等于零
          const seen = await page
            .evaluate(() => ({
              pill: document.querySelector('[data-testid="status-pill"]')?.textContent ?? null,
              alerts: [...document.querySelectorAll('[role="alert"]')].map((el) =>
                (el.textContent ?? '').slice(0, 80),
              ),
              testIds: [...document.querySelectorAll('[data-testid]')]
                .slice(0, 12)
                .map((el) => el.getAttribute('data-testid')),
            }))
            .catch(() => null)
          await context.close()
          throw new Error(
            `状态 ${state.id} 在 ${size.id}/${entry.theme} 下没能就位：${error.message}\n` +
              `  当时界面：${JSON.stringify(seen)}`,
          )
        }

        const name = `${state.group}-${state.id}__${size.id}-${entry.theme}.png`
        await page.screenshot({
          path: resolve(OUT_DIR, name),
          fullPage: false,
          animations: 'disabled',
        })
        shot++

        if (typeof state.postAssert === 'function') await state.postAssert(page)

        const metrics = await page.evaluate(MEASURE)
        measurements.push({
          state: state.id,
          group: state.group,
          // 视口标签。页面里量到的 `viewport: {vw, vh}` 在 `...metrics` 里，
          // 两者不要同名，否则后者会把前者盖掉。
          size: size.id,
          theme: entry.theme,
          file: name,
          setupMs: Date.now() - startedAt,
          ...metrics,
        })

        const where = `${state.id} @ ${size.id} ${entry.theme}`
        const flags = []
        if (metrics.document.horizontalOverflow) flags.push('横向溢出')
        if (metrics.counts.contrastViolations > 0) flags.push(`对比度 ${metrics.counts.contrastViolations}`)
        if (metrics.counts.overflowing > 0) flags.push(`越界 ${metrics.counts.overflowing}`)
        if (metrics.counts.clipped > 0) flags.push(`裁切 ${metrics.counts.clipped}`)
        console.log(
          `✓ ${where.padEnd(46)} 棋盘 ${String(metrics.boardRatioOfViewport ?? '—').padStart(5)}%  ` +
            `${flags.length === 0 ? '—' : flags.join(' · ')}`,
        )

        await context.close()
      }
    }
  }

  /*
   * 减少动态效果下的实际行为。
   *
   * `index.css` 的 `prefers-reduced-motion` 名单关的是 `.motion-*` 自定义动画（当时四个，第二轮改版后八个），
   * 而状态药丸里的转圈是 Tailwind 的 `animate-spin`。**名单之外的东西还转不转**，
   * 只能在真浏览器里开着 reducedMotion 问一句——顺带把全场所有还在跑的动画
   * 一起列出来，免得只盯着一处。
   */
  let reducedMotion = null
  {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
      reducedMotion: 'reduce',
    })
    const page = await context.newPage()
    await STATES.find((state) => state.id === 'battle-thinking').boot(page)
    reducedMotion = await page.evaluate(() => {
      const running = []
      for (const element of document.querySelectorAll('*')) {
        const style = getComputedStyle(element)
        if (style.animationName !== 'none' && style.animationPlayState === 'running') {
          const r = element.getBoundingClientRect()
          if (r.width === 0 || r.height === 0) continue
          running.push(`${element.tagName.toLowerCase()}.${element.className || '(无类名)'}`.slice(0, 60))
        }
      }
      return {
        mediaMatches: matchMedia('(prefers-reduced-motion: reduce)').matches,
        stillAnimating: running,
      }
    })
    await context.close()
    console.log(
      `\n减少动态效果：媒体查询命中=${reducedMotion.mediaMatches}，仍在播放动画的元素 ` +
        `${reducedMotion.stillAnimating.length} 个 ${JSON.stringify(reducedMotion.stillAnimating)}`,
    )
  }

  const reportPath = resolve(OUT_DIR, 'measurements.json')
  let all = measurements
  if (merge) {
    const previous = JSON.parse(await readFile(reportPath, 'utf8'))
    const shotStates = new Set(measurements.map((row) => row.state))
    all = [...previous.measurements.filter((row) => !shotStates.has(row.state)), ...measurements]
  }
  const covered = [...new Set(all.map((row) => row.state))].sort()

  await writeFile(
    reportPath,
    `${JSON.stringify(
      {
        generatedFrom: { baseUrl: BASE_URL, devServer: 'vite dev', deviceScaleFactor: 1 },
        states: covered,
        reducedMotion,
        measurements: all,
      },
      null,
      2,
    )}\n`,
  )

  console.log(`\n本次 ${states.length} 个状态、${shot} 张截图 → ${OUT_DIR}`)
  console.log(`量测报告共 ${covered.length} 个状态 / ${all.length} 条`)
  console.log(`量测数据 → ${reportPath}`)

  /*
   * ── 七条量化判据的自检闸门 ──────────────────────────────────
   *
   * `DESIGN.md` §8.3 的判据此前只是「量得到」：探针把它们写进
   * `measurements.json`，人再去翻。于是代码注释里「由探针守着」这句话是假的——
   * 采集不等于判定。**一条永远不红的判据等于没有判据**，这个仓库已经为此吃过亏
   * （F-UI-01 就是这么活下来的：169px 的棋盘在 46 条 e2e 全绿的状态下存在了两天）。
   *
   * 所以在这里真的判一次，不合格就响亮地退出。
   * **只判本次跑到的状态**，不判 merge 进来的历史快照——
   * 重拍修好之前的基线（`--force` 拍 `before/`）本来就应该红，那是它的意义。
   */
  const violations = checkCriteria(measurements)
  if (violations.length > 0) {
    console.error(`\n✗ ${violations.length} 处违反 DESIGN.md §8.3 的量化判据：`)
    for (const line of violations.slice(0, 20)) console.error(`   ${line}`)
    if (violations.length > 20) console.error(`   ……另有 ${violations.length - 20} 处`)
    process.exitCode = 1
  } else {
    console.log(`\n✓ 七条量化判据全部通过（本次 ${measurements.length} 条量测）`)
  }
} catch (error) {
  /*
   * **中途红掉会让产物变成混合状态**，这件事必须喊出来，不能只抛栈。
   *
   * 截图是**逐张即时落盘**的（`page.screenshot({ path })`），量测报告是**最后才写**的。
   * 所以进程一旦中断，目录里留下的是「**新截图 + 上一次的旧报告**」——
   * 两个产物来自不同的代码状态，而七条判据读的正是那份旧报告。
   *
   * 这不是假想：Phase 03 交上去的基线就长这样（截图是改后拍的、报告是改前留下的），
   * 复核时对不上才发现。所以在重跑到完整通过之前，别引用这个目录。
   */
  console.error(
    `\n✗ 本次探针中断（已落盘 ${shot} 张截图）。\n` +
      `  截图逐张即时写、量测报告最后才写，所以 ${OUT_DIR} 现在是**混合状态**：\n` +
      `  新截图 ＋ 上一次留下的旧报告。判据读的是那份旧报告，**别引用它**。\n` +
      `  一直重跑到看见「✓ 七条量化判据全部通过」为止。`,
  )
  throw error
} finally {
  if (browser !== undefined) await browser.close()
  shutdown()
}

/**
 * 量化判据，逐条判真假，返回人话形式的违规清单。前五条出自
 * `DESIGN.md` §8.3，后两条是 Phase 03 补的（棋盘上有两样东西此前**没有任何守卫**）。
 *
 * 判据的口径与那份文档逐条一致，**改一处要同步另一处**：
 *
 * 1. `contrastViolations` 全 0；
 * 2. `board` 宽高 ≥ 320（任何状态、任何视口）；
 * 3. `boardRatioOfViewport` 在任何 ≥1024 的视口下 ≥ 35%；
 * 4. `document.horizontalOverflow` 全 false；
 * 5. `smallTargets.under24` 只允许剩下棋盘交叉点（`rect[intersection-*]`）——
 *    一格 = 棋盘/16，390 屏幕满幅也只有约 24px，棋盘永远过不了这条线，
 *    而规范又明令不许放大命中区；棋盘的安全由判据 2、3 单独守。
 * 6. `gridLine.devicePx ≥ 0.5`——网格线细到碎掉才算「明显模糊」（任务书 §二）；
 * 7. `boardContrast`：最后一手点对所在棋子 ≥ 3:1 且最小棋盘上直径 ≥ 5px、
 *    标记文字对标记底色 ≥ 4.5:1。
 *
 * **判据 7 只吃「量到了」的那几项。** 不含最后一手的画面（空盘、复盘）本来就没有
 * 那个元素，字段是 `null`，跳过是对的；但如果**所有**行都量不到，
 * 说明选择器写错了——那时判据会一次都不执行却印 ✓，
 * 也就是一条**恒真的空断言**。所以下面专门有**两条**「全 null 就红」的自检：
 *
 * - 一条看**令牌**通路（`stones`）——第一版是 `getPropertyValue` 没 trim、
 *   第二版是没把十六进制归一成 `rgb()`，两次都是几十行全 null 而探针印 ✓；
 * - 一条看**元素**通路（`lastMoveDot`）——令牌通路绿**不代表**选择器活着，
 *   少了这一条，元素选择器写错时判据 7 里靠元素判的那几项会一次都不执行。
 */
function checkCriteria(rows) {
  const bad = []

  for (const row of rows) {
    const where = `${row.state} @ ${row.size}`

    for (const violation of row.contrastViolations ?? []) {
      bad.push(`[1 对比度] ${where}：${violation.element} ${violation.ratio}:1 < ${violation.threshold}`)
    }

    const board = row.board
    if (board !== null && board !== undefined && (board.w < 320 || board.h < 320)) {
      bad.push(`[2 棋盘] ${where}：${board.w}×${board.h}，低于 320`)
    }

    const vw = row.viewport?.vw
    if (vw !== undefined && vw >= 1024 && row.boardRatioOfViewport !== null) {
      if (row.boardRatioOfViewport !== undefined && row.boardRatioOfViewport < 35) {
        bad.push(`[3 占比] ${where}：棋盘只占视口宽 ${row.boardRatioOfViewport}%，低于 35%`)
      }
    }

    if (row.document?.horizontalOverflow) {
      bad.push(`[4 横向溢出] ${where}：文档横向溢出 ${row.document.scrollWidth - row.document.clientWidth}px`)
    }

    for (const target of row.smallTargets ?? []) {
      if (target.under24 && !String(target.element).includes('intersection-')) {
        bad.push(`[5 命中区] ${where}：${target.element} 只有 ${target.w}×${target.h}`)
      }
    }

    /*
     * 6. 网格线不能细到碎掉。
     *
     * 「模糊」是主观的，「设备像素宽度」不是。SVG 的描边是用户单位，
     * 棋盘 viewBox 16 单位 → 1 单位 = 棋盘/16，再乘 DPR 才是真实的设备像素。
     * 低于 0.5 个设备像素时线会碎成不连续的灰点——那才是任务书 §二 说的「明显模糊」。
     * 分数宽度引起的抗锯齿是 SVG 的正常渲染，**不判它**。
     */
    const grid = row.gridLine
    if (grid != null && grid.devicePx < 0.5) {
      bad.push(
        `[6 网格线] ${where}：一格 ${grid.unitPx}px、线宽 ${grid.userUnits} 单位 → ` +
          `${grid.devicePx} 设备像素，低于 0.5`,
      )
    }

    /*
     * 7. 棋盘上必须看得见的两样东西。
     *
     * 这一条此前**完全不存在**：对比度循环对 SVG 直接 continue，
     * 于是最后一手标记与标记文字的对比度从来没被量过。
     * 棋子对木色只记录不判（理由见 `boardContrastMetrics` 与 PHASE_03.md §3.4.1）。
     */
    const bc = row.boardContrast
    if (bc != null) {
      if (bc.lastMoveDot !== null && bc.lastMoveDot !== undefined) {
        if (bc.lastMoveDot.ratio < bc.lastMoveDot.threshold) {
          bad.push(
            `[7 最后一手] ${where}：点（${bc.lastMoveDot.fill}）在所在棋子上只有 ` +
              `${bc.lastMoveDot.ratio}:1，低于 ${bc.lastMoveDot.threshold}`,
          )
        }
        if (bc.lastMoveDot.diameterPxAt320 < 5) {
          bad.push(
            `[7 最后一手] ${where}：最小棋盘（320px）下点直径只有 ` +
              `${bc.lastMoveDot.diameterPxAt320}px，低于 5`,
          )
        }
      }
      if (bc.markText !== null && bc.markText !== undefined) {
        if (bc.markText.ratio < bc.markText.threshold) {
          bad.push(
            `[7 标记文字] ${where}：${bc.markText.tone} 档的标记文字只有 ` +
              `${bc.markText.ratio}:1，低于 ${bc.markText.threshold}`,
          )
        }
      }
      // 胜利环：双色，两者之中至少一个够亮（与焦点环同一条判据）
      if (bc.winRing !== null && bc.winRing !== undefined) {
        if (bc.winRing.best < bc.winRing.threshold) {
          bad.push(
            `[7 胜利环] ${where}：主环 ${bc.winRing.accent}:1、反色晕 ${bc.winRing.halo}:1，` +
              `两个都低于 ${bc.winRing.threshold}`,
          )
        }
      }
      // 终局：一颗获胜子都不许被弹窗盖住
      if (bc.winStones !== null && bc.winStones !== undefined && bc.winStones.covered > 0) {
        bad.push(
          `[7 终局遮挡] ${where}：五颗获胜子里有 ${bc.winStones.covered} 颗被弹窗盖住`,
        )
      }
    }
  }

  /*
   * 判据 7 的「恒真空断言」自检。
   *
   * 它只在量到元素时才判，所以选择器一写错，它就**一次都不执行**，
   * 然后和别的判据一起印 ✓。第一版正是这样：`getPropertyValue` 返回的令牌
   * 带前导空格没 trim，58 行 `boardContrast.lastMoveDot` 全是 null，
   * 探针照样报「全部通过」。
   *
   * 「棋子对木色」那几项在任何有棋盘的画面上都量得到，拿它当哨兵最合适。
   */
  const withContrast = rows.filter((row) => row.boardContrast != null)
  const withStones = withContrast.filter(
    (row) => row.boardContrast.stones !== null && row.boardContrast.stones !== undefined,
  )
  if (withContrast.length > 0 && withStones.length === 0) {
    bad.push(
      `[7 自检] ${withContrast.length} 行都量到了 boardContrast，但没有一行量得到棋子对木色的对比——` +
        '令牌读取写错了，判据 7 一次都没真的执行',
    )
  }

  /*
   * 第二个哨兵，管的是**另一件事**。
   *
   * 上面那个只读 `:root` 的令牌——令牌通路好使，它就绿，
   * 跟「有没有选中棋盘上的元素」**毫无关系**。而选择器写错时，
   * `lastMoveDot` 会 220 行全 null，判据 7 照样印 ✓。
   * （这不是假想：`token()` 第一版没 trim、第二版没归一十六进制，
   * 两次都是「全 null 却报全部通过」。）
   *
   * 所以再要一个**来自元素**的哨兵：所有带最后一手的画面里都有那个点，
   * 一行都量不到就说明选择器断了。
   */
  const withDot = withContrast.filter(
    (row) => row.boardContrast.lastMoveDot !== null && row.boardContrast.lastMoveDot !== undefined,
  )
  if (withContrast.length > 0 && withDot.length === 0) {
    bad.push(
      `[7 自检] ${withContrast.length} 行都量到了 boardContrast，但没有一行量得到最后一手标记——` +
        '元素选择器写错了（改为只看令牌是看不出来的），判据 7 里靠元素判的那几项一次都没执行',
    )
  }

  return bad
}
