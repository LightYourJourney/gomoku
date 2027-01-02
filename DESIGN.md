---
name: Gomoku Lab
description: 静室里的一张榧木盘——五子棋的学、练、下、复盘
colors:
  accent: "#1f6a5b"
  accent-soft: "#d9eae3"
  accent-fg: "#ffffff"
  focus-ring: "#1d4f44"
  bg: "#eef0eb"
  surface: "#fbfcfa"
  surface-2: "#e5e9e2"
  raised: "#ffffff"
  border: "#d8ddd4"
  border-strong: "#bbc3b8"
  fg: "#161a17"
  muted: "#525c55"
  faint: "#5c665f"
  danger: "#ad3a26"
  danger-soft: "#f6e3dd"
  good: "#25743a"
  good-soft: "#dfeee1"
  warn: "#855a0f"
  warn-soft: "#f5ead0"
  accent-dark: "#58b9a1"
  accent-soft-dark: "#15332c"
  accent-fg-dark: "#06211b"
  focus-ring-dark: "#7fe0c6"
  bg-dark: "#0e1211"
  surface-dark: "#151a18"
  surface-2-dark: "#1d2421"
  raised-dark: "#303a35"
  border-dark: "#28312d"
  border-strong-dark: "#3a4640"
  fg-dark: "#e8ebe6"
  muted-dark: "#98a39c"
  faint-dark: "#8b9690"
  danger-dark: "#e5775f"
  danger-soft-dark: "#36211c"
  good-dark: "#63c27a"
  good-soft-dark: "#16311e"
  warn-dark: "#dba843"
  warn-soft-dark: "#342a19"
  paper: "#f4f1e6"
  paper-rule: "#d9d3c0"
  paper-dark: "#1a1d19"
  paper-rule-dark: "#2d3129"
  board-kaya-a: "#eccd98"
  board-kaya-b: "#dcb67c"
  board-kaya-edge: "#b08a4c"
  board-kaya-side: "#a17a40"
  board-kaya-coord: "#3f2b10"
  board-lamp-kaya-a: "#b9975f"
  board-lamp-kaya-b: "#ac8750"
  board-lamp-kaya-edge: "#866838"
  board-lamp-kaya-side: "#5c4421"
  board-lamp-kaya-coord: "#140c03"
  board-walnut-a: "#7a5a3a"
  board-walnut-b: "#5d4329"
  board-walnut-edge: "#8a6842"
  board-walnut-side: "#3b2a18"
  board-walnut-coord: "#f6e8cf"
  board-slate-a: "#a9bab6"
  board-slate-b: "#90a49f"
  board-slate-edge: "#7b8f8a"
  board-slate-side: "#647772"
  board-slate-coord: "#101c19"
  stone-black-a: "#54555c"
  stone-black-b: "#0b0b0d"
  stone-white-a: "#ffffff"
  stone-white-b: "#d3cdc0"
  stone-dot-black-dark: "#838685"
typography:
  display:
    fontFamily: "'Gomoku Lab Title', 'Source Han Serif SC', 'Noto Serif CJK SC', 'Noto Serif SC', 'Songti SC', -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif"
    fontSize: "1.5rem"
    fontWeight: 600
    lineHeight: "2rem"
    letterSpacing: "-0.025em"
  headline:
    fontFamily: "'Gomoku Lab Title', 'Source Han Serif SC', 'Noto Serif CJK SC', 'Noto Serif SC', 'Songti SC', -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif"
    fontSize: "1.25rem"
    fontWeight: 600
    lineHeight: "1.75rem"
  title:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans SC', sans-serif"
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: "1.75rem"
  title-sm:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans SC', sans-serif"
    fontSize: "1rem"
    fontWeight: 600
    lineHeight: "1.5rem"
  section:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans SC', sans-serif"
    fontSize: "0.875rem"
    fontWeight: 600
    lineHeight: "1.25rem"
  body:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans SC', sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: "1.375rem"
  body-strong:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans SC', sans-serif"
    fontSize: "0.875rem"
    fontWeight: 500
    lineHeight: "1.25rem"
  label:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans SC', sans-serif"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: "1rem"
    fontFeature: "tnum"
  micro:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans SC', sans-serif"
    fontSize: "0.6875rem"
    fontWeight: 400
    lineHeight: "1rem"
rounded:
  md: "6px"
  lg: "8px"
  xl: "12px"
  2xl: "16px"
  full: "9999px"
spacing:
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "6": "24px"
  "8": "32px"
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.accent-fg}"
    typography: "{typography.body-strong}"
    rounded: "{rounded.lg}"
    padding: "8px 12px"
    height: "36px"
  button-secondary:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.fg}"
    typography: "{typography.body-strong}"
    rounded: "{rounded.lg}"
    padding: "8px 12px"
    height: "36px"
  button-secondary-pressed:
    backgroundColor: "{colors.accent-soft}"
    textColor: "{colors.accent}"
  button-ghost:
    textColor: "{colors.muted}"
    typography: "{typography.body-strong}"
    rounded: "{rounded.lg}"
    padding: "8px 12px"
  button-danger:
    backgroundColor: "{colors.danger-soft}"
    textColor: "{colors.danger}"
    typography: "{typography.body-strong}"
    rounded: "{rounded.lg}"
    padding: "8px 12px"
    height: "36px"
  button-sm:
    typography: "{typography.label}"
    rounded: "{rounded.lg}"
    padding: "4px 8px"
    height: "24px"
  field:
    backgroundColor: "{colors.surface-2}"
    textColor: "{colors.fg}"
    typography: "{typography.body-strong}"
    rounded: "{rounded.lg}"
    padding: "8px 12px"
    height: "36px"
  segmented:
    backgroundColor: "{colors.surface-2}"
    rounded: "{rounded.lg}"
    padding: "4px"
  segmented-option-active:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.fg}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    padding: "8px"
  nav-item-active:
    backgroundColor: "{colors.accent-soft}"
    textColor: "{colors.accent}"
    typography: "{typography.body-strong}"
    rounded: "{rounded.md}"
    padding: "8px 12px"
  panel-card:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.xl}"
    padding: "12px"
  modal:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.2xl}"
    padding: "20px"
  move-paper:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.fg}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    padding: "4px 8px"
---

# Design System: Gomoku Lab

> **这份文件是 Gomoku Lab 唯一的视觉规范**（2026-12-11 起）。它由原 `docs/ui-redesign/DESIGN_SYSTEM.md`
> （Phase 00 定稿，第二至第五轮修订）整体并入，正文逐字搬过来，只按 DESIGN.md 的八节次序重排了章节号；
> 旧文件留着一张「旧节号 → 新节号」对照表，历史文档里的 `DESIGN_SYSTEM.md §x` 引用照表查。
> 开头的 YAML 是从 `src/index.css` 抽出来的令牌，**与代码冲突时以代码为准**，并回来改这里。
> 产品是什么、给谁用、为什么这样取舍，见 [PRODUCT.md](PRODUCT.md)。

这份规范写给**实现它的人**：每一条都能落到一个类名、一个令牌或一条判据上，
没有「更优雅」「更有呼吸感」这类无法验收的说法。它是从**当前真实的界面**里长出来的
（基线见 [BASELINE.md](docs/ui-redesign/BASELINE.md)，问题清单见 [FINDINGS.md](docs/ui-redesign/FINDINGS.md)），
不是另起一套设计稿。**已经达标的东西一个都不推翻**——§1.2 先把它们列清楚。
各轮改版改了什么、为什么，记在 `docs/ui-redesign/` 下的 `V2_VISUAL_REFRESH.md` 到 `V5_FINISHING_EDGES.md`。

## Overview

**Creative North Star: "静室里的一张榧木盘"**

木色是界面里唯一的暖色，也是唯一的大面积饱和色。页面、面板、文字全部退到带一点青的石灰色里：
浅色像铺着青席的棋室，深色像夜里只亮着一盏灯的棋室。棋盘因此不靠任何装饰就是焦点。

棋盘是一件有厚度的器物，不是一张贴图：顶沿一线受光、底下露出 3px 的侧面、再落一片影子在桌面上；
四种材质（榧木、灯下榧木、胡桃、青石）各有自己的线色、坐标色与标记色。
棋盘旁边的侧栏是一张连续的记录纸，分区靠标题与细线，不靠一张张卡片。

整体是安静、克制、为专注服务的：中等信息密度，一屏一个重点，动效只在「真的发生了什么」的那一刻播。
标题用思源宋体的自托管子集，正文、数字与棋盘上的字一律是系统无衬线。

**Key Characteristics:**

- 一暖众冷：只有木头是暖的，界面的中性色一律偏青。
- 棋盘优先：任何宽度下棋盘都是最大的可交互资产，先缩面板、再缩棋盘。
- 器物感只给棋盘：界面只有两级阴影，棋盘自己的影子不算层级。
- 侧栏是一张纸，不是一摞卡片。
- 宋体只做题目：字标、一级标题、终局结论三处。
- 动效标注变化，不做装饰；减少动态时全部关掉。

### 1.2 先确认：哪些已经是对的，不要动

改版最大的风险不是「改得不够」，是**把已经达标的东西改坏**。
下面这些在 156 次真实量测里全部通过，改版期间必须保持：

| 资产 | 现状 | 守卫 |
| --- | --- | --- |
| **对比度** | 19 个状态 × 8 档视口主题 + 4 张矮窗口补拍 = **156 次量测**逐元素扫过，**0 处低于 AA 4.5:1** | `src/lib/contrast.test.tsx` 两层守卫（令牌层 21 组配对 + 用法层逐元素扫真实页面） |
| **两套主题共用一份实现** | 主题只改 `<html>` 上的一个类；组件里的 `dark:` 前缀只有一处登记过的例外（顶栏选中项的深色描边，第五轮，见 §7.3） | `index.css` 的 `@theme inline` |
| **棋盘键盘可达** | `role="grid"` + roving tabindex（单一 Tab 停靠点）+ 方向键 / Home / End / Enter | `Board.test.tsx`、`e2e/a11y.spec.ts` |
| **播报只有一处** | 对局界面平时只有 `BoardAnnouncer` 一个 live region；药丸刻意**不是**。例外只在四种时刻出现：对战页 AI 出错或欠着一手时 AI 面板的 `role="alert"`、全站存储失败时的 `NoticeAnnouncer`（住在页面之外，换页不重念；对局存档的两条也由它念，裁定 30）、终局弹窗开着时它自己的存档结果节点（裁定 29）、复盘页分析面板的结论节点（裁定 28）。局面编辑器不是对局界面、没有 `BoardAnnouncer`，它自己有两个常驻节点：操作提示与分析结论（`position-analysis-announcement`） | `BoardAnnouncer.test.tsx`、`NoticeAnnouncer.test.tsx`、`e2e/a11y.spec.ts` |
| **棋盘焦点环** | 自绘双色环（主色 + 反色晕），四种底色下至少一个过 3:1 | `lib/contrast.test.tsx` 的棋盘一组 |
| **命中区无缝** | 按格铺满的正方形 + `strokeWidth 0`，不存在格间死区 | `e2e/tablet.spec.ts` 的四角与四边中点 |
| **棋盘自适应** | CSS 容器查询，`min(100cqw, 100cqh)`，无 JS 测量 | `BoardStage.tsx` |
| **动效降级** | 八个动效类走纯 CSS，`prefers-reduced-motion` 一并关掉（第二轮从四个加到八个，名单同步加） | `index.css`（**但见 §1.4 的例外**）、探针的 `reducedMotion.stillAnimating` |
| **错误态可恢复** | AI 报错有「重试」入口且不随错误消息一起消失；存档失败如实说 | `AiPanel.tsx` 的注释、`ResultDialog.tsx` |

> 改动本节任何一项，都必须在 `FINDINGS.md` 里留下「为什么要动它」的记录。

### 1.3 设计原则

**视觉方向（第二轮）：静室里的一张榧木盘。** 木色是界面里唯一的暖色与唯一的大面积饱和色；
页面、面板、文字全部退到带一点青的石灰色里（浅色像青席，深色像夜里的棋室）。
棋盘是一件有厚度的器物，不是一张贴图；侧栏是一张连续的记录纸，分区靠标题与细线，少用盒子。

七条原则，后面每一节都是它们的展开：

1. **棋盘优先。** 任何宽度下，棋盘都是屏幕上最大的可交互资产。侧栏、说明、次要按钮先让位——**先缩面板，再缩棋盘**。
2. **温润，不炫技。** 浅色干爽、深色沉稳。不做纯黑高对比、不做玻璃拟态、不做夸张渐变、不做持续动画。
   **暖色只给木头**（第二轮）：界面的中性色一律偏冷，别再让页面底与棋盘落进同一个米色家族。
3. **一屏一个重点。** 同一视口内，实心主色按钮**最多一个**（弹窗打开时不算同屏）。
4. **技术信息渐进披露。** 默认界面只给结论与可操作项；术语、算法、参数收进可展开处。
5. **中文优先的排版。** 正文不小于 14px，标签与辅助文字不小于 12px，**阅读性文字不用 11px**。
6. **少即是多。** 减少细小文字、减少重复边框、减少并排的同等权重按钮。
7. **动效只标注变化，不装饰。** 只在「真的发生了什么」的那一刻播。

### 1.4 动效

| 名称 | 令牌 | 时长 | 曲线 | 触发 |
| --- | --- | --- | --- | --- |
| `motion-stone-drop` | `--dur-stone` | 180ms | `--ease-settle` | 刚落下的那一颗（只加给最新一手）。从 1.14 倍落定——第二轮之前是 1.5 倍，桌面档上是一颗 60px 的子闪一下 |
| `motion-last-move-pulse` | `--dur-pulse` | 260ms | `--ease-entrance` | 最后一手的点 |
| `motion-panel-in` | `--dur-panel` | 160ms | `--ease-entrance` | 弹窗出现 |
| `motion-scrim-in`（第二轮） | `--dur-panel` | 160ms | `--ease-entrance` | 弹窗遮罩淡入 |
| `motion-banner-in` | `--dur-banner` | 140ms | `--ease-entrance` | 判题反馈条 |
| `motion-win-line`（第二轮） | `--dur-win` | 420ms，第 180ms 开始（第九轮） | `--ease-entrance` | 胜利连线从第一子画到第五子。等最后一子落定了再画 |
| `motion-win-ring`（第二轮） | `--dur-mark` | 140ms，第 180ms 起逐枚延时 90ms（第九轮，原先从 0 起、每枚 70ms） | `--ease-settle` | 五枚胜利环一枚接一枚点亮，同拍轻敲五下（§1.5） |
| `motion-mark-in`（第二轮） | `--dur-mark` | 140ms；**可落子的棋盘**上不超过 5 个标记时逐个延时 60ms | `--ease-settle` | 棋盘标记点出：提示的 1 / 2 / 3（错开）、判题的「对」「?」与走错的红环、回放的新编号（只读棋盘不错开——那里一步只多一个） |

| `motion-stone-lift`（第三轮） | `--dur-lift` | 140ms | `ease-out` | 被拿掉的子（悔棋、回放后退、重开、编辑器擦除）略微放大并淡出。影子在自己的一层里，不带棋子标识、不接点击、读屏不可见。**换一张图不算拿走**：课程讲解换步时棋盘按步重挂（`StepView` 的 `key`），不播离场 |
| `motion-panel-expand`（第三轮） | `--dur-expand` | 160ms | `--ease-entrance` | 折叠面板**被点开**的那一下，内容落下 4px 显出来。默认展开的面板不播；不做高度动画（要给内容套 `overflow: hidden`，会裁掉里面控件的焦点环） |
| `motion-page-in`（第三轮） | `--dur-page` | 120ms | `--ease-entrance` | 站内换页、或页内从列表进到详情时，新正文淡入。**首屏不播**（分块载入期间的占位不算一页，见 `usePageEnter`）；只动 `opacity`，不碰几何 |

| `motion-leave`（第四轮） | `--dur-leave` | 120ms | `ease-in` | 弹窗关闭。真正的弹窗立刻被摘掉、焦点立刻归还；淡出的是关闭瞬间克隆的一份影子（`Modal` 的 `leaveGhost`）：不可交互、读屏不可见，不带 `id` / `data-testid` / `role`。本身 `opacity: 0`，只在动画期间显形 |
| `motion-aim-in`（第九轮） | `--dur-aim` | 100ms | `--ease-entrance` | 按住瞄准：十字线与放大镜出现（消失直接没有）。只动 `opacity`，放大镜靠 `transform` 跟手 |

第四轮另有两处用的是过渡而不是关键帧动画：

| 名称 | 令牌 | 时长 | 曲线 | 触发 |
| --- | --- | --- | --- | --- |
| 选中块（`.slide-thumb`） | `--dur-slide` | 200ms | `--ease-slide` | 分段控件换选项、顶栏换页。只动 `transform` |
| 换主题 | `--dur-slide` | 200ms | 浏览器默认 | 整页交叉淡化（View Transitions，`lib/theme.ts`）。第一次落主题、解析出的主题没变、页面在后台、浏览器不支持时直接换；浏览器 300ms 还没开始画也跳过淡化直接换（第九轮：WebKit 要先截完旧画面，忙的时候能拖几秒） |

时长与曲线都在 `src/index.css` 的 `:root` 里，**按用途命名而不是按大小排刻度**。
`--ease-slide`（第四轮，`cubic-bezier(0.2, 0.8, 0.2, 1)`）起步快、收得稳、不过冲——选中块是界面的一部分，不是落下来的实物。
`--ease-entrance` 的值就是原先写死的 `ease-out`（`cubic-bezier(0, 0, 0.2, 1)`）；
`--ease-settle`（第二轮，`cubic-bezier(0.2, 0.9, 0.3, 1.25)`）略微过冲再回来，
只给「一个实物落到位」的那几个动效。

**节奏（第九轮）**：动画、声音与「什么时候说结果」要对得上拍子，所以这几个数写在 `lib/motion.ts` 一处。

| 常量 | 值 | 含义 |
| --- | --- | --- |
| `REPLY_PAUSE_MS` | 400ms | 你的子画出来之后，对方的子至少过这么久才落：每一档 AI 都一样，连续冲四的题也一样 |
| `WIN_RING_START_MS` / `WIN_RING_STEP_MS` | 180ms / 90ms | 最后一子落定才开始圈，一枚接一枚；最后一枚在 680ms 画完 |
| `RESULT_PAUSE_MS` | 700ms | 连成五子到说出谁赢了。这段时间状态条写「连成五子」，弹窗、工具栏的「复盘这一局」与提示面板都不动，到点一起变 |

认输、和棋、刷新恢复出来的终局没有五子可看，不等这 0.7 秒。「减少动态效果」只关动画：五个圈一起出现，结果照样晚 0.7 秒说——
那是留给人看清棋盘的时间，不是动画的时间。

胜利连线的画法：一段与线等长的虚线从「整段偏出去」滑到偏移 0，线长由 `Board` 按真实长度算好
写在 `--win-length` 上（不用 `<line>` 上的 `pathLength`，各家支持不齐）。
减少动态时动画被关掉，偏移量回到 0，连线完整显示。

**规则**：

1. 动效只标注「刚刚发生了什么」，不做入场装饰、不做循环播放。
   `motion-page-in` 不算例外：它回答的是「你点了导航，页面换了」，首屏（没人点过什么）不播。
   离场的影子有一条特别的写法：它**本身 `opacity: 0`**，只在动画期间显形——减少动态时动画被关掉，
   影子直接不出现，而不是一颗已经不在盘上的子原地多停一拍。
2. `prefers-reduced-motion: reduce` 时必须全部关闭。
3. **`animate-spin` 已纳入降级名单**（Phase 07 修）：`src/index.css` 的
   `@media (prefers-reduced-motion: reduce)` 把它与四个自定义动效一起关掉，
   「思考中」的转圈变成静态半环。
4. 150ms 级别的 `transition` 保留：那是最短的状态反馈，关掉会让悬停变成无反馈的跳变。
   **会让东西挪位置的过渡不在此列**：选中块的滑动与换主题的交叉淡化在减少动态下单独关掉
   （它们不在上面那份 `animation` 名单里，各有一条自己的规则）。
5. **手势回调里不做慢的同步操作（第四轮），也不赶在动画中间做（第九轮）。** 浏览器进程里第一次 `new AudioContext()` 是同步的，
   冷的时候要 200–1000ms；原先放在第一次 `pointerdown` 里，第一颗子就得等它。第四轮挪到「手抬起、这一帧画完」之后，
   子是马上画出来了，落下的那段动画却被卡住（热的时候也要 155ms 左右）。现在页面一闲下来就先建好（这时是挂起的），
   第一次手势只 `resume()`；手势来得比空闲还早时才照第四轮的办法补建，其间要响的声音记下来补播（`lib/sound.ts`）。
   `yarn bench:smooth` 量这一项。

### 1.5 声音（第九轮）

石子敲在木盘上的一声：四份波形现算（`lib/knock.ts`），轮着用，每一下都略有不同。不放录音文件，也不用电子音。

| 时刻 | 声音 |
| --- | --- |
| 落子 | 敲一下。黑子略低、白子略高，闭着眼也听得出是谁落的 |
| 连成五子 | 跟着五个圈轻敲五下，都比落子轻。赢了一下比一下高，输了一下比一下低；本地双人有人赢了按「赢」 |
| 认输、和棋 | 不响：没有五子可圈 |

- 声音跟在画面后面一点点（20ms）：先看见、再听见，才像是它发出来的。
- **迟到的不响**：要等音频就绪（或被系统打断之后恢复，比如 iPhone 切到后台再回来）的那一声，超过 250ms 就不响；
  页面上还没有过手势时（刷新时正好轮到 AI 走）一声也不出。都不攒着——攒到下一次手势一起响，听着像又落了一手。
- 只在对战页响。「落子音效」关着时连音频上下文都不建。

## Colors

### 2.1 令牌：名字不变，值在第二轮重推过

`src/index.css` 里有 **66 个 `--c-*` 声明：`:root` 33 个、`.dark` 33 个，名字一一对应**
（`grep -c "^\s*--c-" src/index.css` = 66）。这是第二轮的读数，之后各轮陆续有增补（棋盘材质、盘上标记、第七轮的纸与黑点盘，见 §2.4），
现在同一条命令是 113，且 `--c-stone-dot-black` 只有 `.dark` 里有，两边不再一一对应。第二轮之前是 58 个，且页面底、面板、棋盘同属一个
米色家族（`--c-bg #f6f4f0`、`--c-surface #fffefb`、棋盘 `#edd3a6`）——棋盘融在环境里。

**第二轮的改法**：令牌名与语义映射（§2.2）一个不动，**中性色全部换到冷的一侧**，
强调色与四个状态色只做了保住 4.5:1 所需的微调：

| 令牌 | 浅色 | 深色 | 说明 |
| --- | --- | --- | --- |
| `bg` | `#eef0eb` | `#0e1211` | 页面底 = 「桌面」。对战页中列、阅读页的底 |
| `surface` | `#fbfcfa` | `#151a18` | 面板、卡片、弹窗、**侧栏整栏** |
| `surface-2` | `#e5e9e2` | `#1d2421` | 槽、悬停底、输入框 |
| `raised`（新） | `#ffffff` | `#303a35` | 浮起的键与滑块：次级按钮、分段控件的选中项、状态药丸。**两套主题里都比 `surface-2` 亮** |
| `border` / `border-strong` | `#d8ddd4` / `#bbc3b8` | `#28312d` / `#3a4640` | |
| `fg` / `muted` / `faint` | `#161a17` / `#525c55` / `#5c665f` | `#e8ebe6` / `#98a39c` / `#8b9690` | |
| `accent` / `accent-soft` | `#1f6a5b` / `#d9eae3` | `#58b9a1` / `#15332c` | 松石绿 |
| `danger` / `good` / `warn` | `#ad3a26` / `#25743a` / `#855a0f` | `#e5775f` / `#63c27a` / `#dba843` | 各自的 `-soft` 见 `index.css` |
| `scrim`（新） | `rgb(22 26 23 / 0.28)` | `rgb(0 0 0 / 0.42)` | 弹窗遮罩。只压暗、不模糊（§7.3） |

棋盘的令牌（`board-a/b/edge`、`grid`、`star`、`coord`、`stone-*`、`focus-*`，以及新增的
`board-side`、`grain`）见 §7.5.3。

第七轮另有四个令牌（棋谱纸与深色黑点盘），值与登记的理由见 §2.4。

**`raised` 不许压 `faint`**：深色下 `faint` 压在 `raised` 上只有 3.85:1。它上面只放 `fg` /
`muted` / `accent`（三组都在守卫的配对表里；`muted` 深色下 4.52:1，贴线）。

**要改任何一个值**，先跑 `yarn test src/lib/contrast.test.tsx`：24 组令牌配对、焦点环、坐标字、
网格线、标记色差都在里面，两套主题各算一遍。改完重跑 `yarn ui:probe`——它量的是页面上真实出现的组合。

### 2.2 语义映射（写组件时按这张表选，不要按颜色名字选）

| 令牌 | 用在哪 | 不要用在 |
| --- | --- | --- |
| `bg` | 页面底色、`<body>` | 卡片 |
| `surface` | 面板、卡片、弹窗、棋盘容器 | 页面底 |
| `surface-2` | 面板内的次级块（分段控件的槽、统计格、表格斑马行）、悬停底色 | 大面积背景 |
| `border` | 面板与控件的默认描边 | 强调 |
| `border-strong` | 控件的 hover 描边、开关的关闭态 | 常态 |
| `fg` | 正文、值、强调文字 | 说明文字 |
| `muted` | 次要说明、面板标题、导航未选中 | 正文 |
| `faint` | 三级信息（时间、坐标说明、脚注） | 正文与按钮 |
| `accent` / `accent-soft` / `accent-fg` | 主操作、当前选中项、提示标记、胜利连线 | 装饰性高亮 |
| `danger` / `danger-soft` | 认输、错误、判错反馈、**紧急度徽标**的最高非胜级（「必须防守」） | 一般警示、**最后一手**（Phase 03 移出，见下） |
| `good` / `good-soft` | 做对、已完成、成功 | 主操作 |
| `warn` / `warn-soft` | 危险提示、贪心兜底的结论（一层都没搜完）、逐候选的「防守 X」标记 | 错误 |

**`accent` 不是「强调」的同义词**，它是「主要操作」与「当前所在位置」。用错地方会让重点失效。

**`danger` 与「防守」不是一回事，别把两者并成一条。** 上面 `warn` 行的「防守标记」
指的是 `HintPanel` 里**逐候选**的那个小标签（「防守 冲四」，压在候选点旁边，`warn`）。
`HintPanel` 的**紧急度徽标**是另一套东西，四级阶梯：

| 级别 | 令牌 | 例子 |
| --- | --- | --- |
| 必胜 | `accent` | 「必胜」 |
| 必须防守 | `danger` | 「必须防守」 |
| 危险 | `warn` | 「危险」 |
| 无紧急威胁（`normal`，第六轮前叫「一般」） | `faint` 字、**不带底色**（第七轮 F11；原先是 `surface-2` 底 + `muted` 字） | 「无紧急威胁」 |

徽章在 `HintPanel` 的标题行、「?」的左边（第七轮 F11，原先独占一行）。「无紧急威胁」是没事的那一档，所以退成弱色文字、不抢眼；
前三档仍是带底色的徽章。

「你下一手就输」用红色是它该有的语义；把它压成 `warn` 会和「危险」那级撞成同一个颜色，
白白丢掉一档信息。这一档**不占**下面那条「一屏最多一个 `danger` 按钮」的名额——
那条预算管的是按钮，徽标不算。这段是 Phase 03 第三轮评审补写的：
两位评审各自独立地把「必须防守」读成了 `warn` 那一行的「防守标记」，
说明这张表原先写得不够分开。

### 2.3 对比度要求

- 正文与控件文字：**≥ 4.5:1**（AA）
- 大字（≥24px 或 ≥18.66px 且 700）：≥ 3:1
- 非文字（图标、边框、焦点环、棋盘线条）：≥ 3:1（AA 1.4.11）
- **棋盘上的元素另算**：木纹是渐变的，通用对比度工具量不了，`lib/contrast.test.tsx` 里单独守着**三项**：
  - 焦点环：木纹两端与黑白棋子四种底色上，环或它的晕至少一个 ≥ 3:1；
  - 坐标字（`--c-coord`）：10–18px 的小字（**最小一档的行号是例外**，字号放宽到约 9px，见 §7.5.2；它的颜色判据不变），按文字算 **≥ 4.5:1**——两套主题 × 木纹渐变两端 × 无暗角 / 暗角最深（0.12）四处。
    颜色与不透明度从渲染出的 `Board` 上读。现值最不利处 **5.46:1**（浅色）、**4.65:1**（深色，第四轮换成灯下榧木之后；胡桃时是 5.18）；
    暗角最深处第二轮从 0.16 收到 0.12。
  - **网格线（第二轮补）**：`--c-grid` 按不透明度叠到木纹两端后 **≥ 3:1**。现值 3.78 / 3.36（浅色）、
    4.07 / 3.61（深色，灯下榧木配深色线；胡桃配浅色线时是 3.32 / 4.42，点选胡桃时仍是这组）。补它的起因：第二轮把深色棋盘换成中明度的胡桃木时，沿用深色线的方案
    在木纹暗端只有约 1.7:1（独立终审算出来的），于是深色主题改用浅色线，并把这条写成守卫。
    顺带量出改版前这条从没达标过：浅色约 2.9、深色约 2.3。
  - **黑子对盘面（第四轮补）**：两套主题「跟随主题」的盘面上，黑子（渐变暗端）对木纹两端 **≥ 3:1**。
    现值 12.88 / 10.32（浅色）、7.43 / 6.15（深色）。点选的胡桃做不到（3.25 / 2.23），不进这条守卫——
    这正是深色默认换掉它的原因。
  - **面板里的黑子小圆点（第六轮补，第七轮改）**：深色下黑点压在面板底上不到 3:1，形状几乎看不见（V6 评审 F10）。
    第六轮给它们加一道 1px 的 `--c-muted` 内描边，结果深色下黑点读起来是「空心圈」、白点是实心，与浅色主题正好相反（V7 评审 F5）。
    第七轮改成**实心的中灰盘**：`StoneDot` 与棋谱列表的黑点在深色下的底色是 `--c-stone-dot-black`（`#838685`），
    没有描边、没有渐变（`index.css` 的 `.dark .stone-dot-black` / `.dark .stone-dot-black-flat`；浅色下外观不变——
    `StoneDot` 仍是与棋盘棋子同源的渐变，棋谱里的 8px 点是纯黑）。两种主题下都是「黑实、白亮」。
    对各面板底、页面底、浮起的键与各色软底 **3.21–5.13:1**（最低是 `raised` 上的 3.21，最高是 `bg` 上的 5.13；
    `contrast.test.tsx`「面板里的黑子小圆点（深色实心盘）」守着，并守「规则里没有 inset 描边」「黑点比白点暗」）。
    底色与投影都写在样式表里、不写内联 `background` / `box-shadow`——内联的优先级更高，会把深色下的盘盖掉。
  - **棋谱纸（第七轮补）**：棋谱里的字压在纸上，连两层纤维线叠在一起的最浓处也 **≥ 4.5:1**（`fg` / `muted` / `faint` 三档，两套主题各算；
    纸面上最低的 `faint` 浅色 5.27:1、深色 5.56:1），并守「纸色的色度低于榧木盘面的三分之一」。见 §2.4。
  - 星位、棋子描边**没有**单测守卫。

### 2.4 第七轮登记的令牌与例外（所有者 D1「加纸质与棋罐」）

V7 评审 F16 的问题是「外壳是通用 SaaS 语汇」。所有者定的做法（`V7_BATTLE_RECRITIQUE.md` D1）：棋谱去条纹改成棋谱格并垫一层纸，
状态条两侧的黑白标识画成棋罐，终局结论浅底加标题字体，深色主题另配一套。它带进来四个令牌和三处与上文原则冲突的地方。

**令牌**（值在 `src/index.css`，`design.json` 的 `colorMeta` 与上面的 YAML 里有对应条目；`.dark` 的值在 YAML 里带 `-dark`）：

| 令牌 | 浅色 | 深色 | 说明 |
| --- | --- | --- | --- |
| `--c-paper` | `#f4f1e6` | `#1a1d19` | 棋谱区垫底的纸色，只给 `.move-paper`（`MoveList` 外框） |
| `--c-paper-rule` | `#d9d3c0` | `#2d3129` | 棋谱格线：列头下沿、行与行之间、手数列与黑白两格之间的 1px 线。另在 `@theme inline` 里登记了 Tailwind 的 `--color-paper-rule`，类名是 `border-paper-rule` |
| `--c-paper-fiber` | `rgb(110 90 50 / 0.045)` | `rgb(255 244 214 / 0.03)` | 纸上两层极淡的纤维线。**半透明、不是十六进制**，所以不进 YAML 与 `design.json`；只被 `.move-paper` 读 |
| `--c-stone-dot-black` | （不用，浅色仍是棋子渐变） | `#838685` | **只有 `.dark` 里有。** 深色下黑点的实心中灰盘（§2.3），对各面板底 3.21–5.13:1 |

`.move-paper`（`index.css`）：纯渐变，不加图片——一层每 5px 一条的竖向 1px 纤维线、一层每 7px 一条的横向 1px 纤维线，垫在 `--c-paper` 上。
格线由行下沿与手格左边的边框画，不在这个类里。

**三处例外，每处都有理由，也都有守卫：**

1. **浅色纸 `#f4f1e6` 是木头之外的暖色**，与「一暖众冷」（§1.3 第 2 条、§8.1 第一条「新增的中性色一律偏青」）冲突。
   所有者在 D1 里要的是一页棋谱纸，纸要有纸的颜色。克制的办法：色度压得很低——`contrast.test.tsx`「纸色克制」断言
   纸色的 Lab 色度低于榧木盘面 `--c-board-a` 的三分之一，木色仍是界面里最显眼的暖色。深色那张纸 `#1a1d19` 是偏青的灰绿，不冲突。
   文字压在纸上（含纤维线最浓处）≥ 4.5:1，同一个测试守着（§2.3）。
2. **棋谱现在是带边框的纸块**（`border border-paper-rule`、`rounded-md`、`overflow-hidden`），与「侧栏是一张纸，不是一摞卡片」（Overview 的 Key Characteristics、§5.2）冲突。
   D1 定的是「棋谱格加纸质底纹」，格要有外框才成形；格线分了行，原先的条纹行（`odd:bg-surface-2/60`）也就去掉了。
   棋谱是侧栏里唯一做成纸块的东西，其余面板仍只用细线分区、不成卡。
3. **棋罐与纸纹偏离「器物感只给棋盘」**（Overview 的 Key Characteristics）。棋罐（`StoneJar`）是内联 SVG 的两条 path 加一颗 `StoneDot`，纯装饰、`aria-hidden`，
   不加图片、不加依赖；尺寸压在原先那一行的高度之内（20px 高、18px 宽），状态条不因它变高（§4.3 第 4 条）。纸纹同样只是 CSS 渐变。
   两者都不带阴影，不算第三级阴影（§5.1）。

另有一处不是令牌、也不是风格冲突、而是**已知取舍**：终局弹窗里悔棋那句说明是 12px，见 §3.2。

## Typography

### 3.1 字族

```
--font-sans: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans SC', sans-serif
```

**只有一个字族（第二轮）。** 原先另有 `--font-mono` 专给数字与坐标用，棋谱、提示分数、各处计数
因此是代码等宽体，与中文混排像调试输出。现在数字与坐标用正文字族，再加 `tabular-nums`
（棋谱、计数、评分、深度、节点、耗时、棋盘坐标与标记）。**`font-mono` 不许回来**——
`AiPanel.test.tsx` 与 `review.test.tsx` 各有一条断言守着。

不引入网络字体：中文字库的体积与 CSP（`public/_headers`）都不划算；
`ui-rounded` 之类的系统族只有 Safari 认，做不成全平台一致的标识。

**标题字体（第三轮，所有者定：用思源宋体）。** 上面那条「只有一个字族」对正文仍然成立；
标题另有一族：

```
--font-title: 'Gomoku Lab Title', 'Source Han Serif SC', 'Noto Serif CJK SC', 'Noto Serif SC', 'Songti SC', <无衬线栈>
```

- `Gomoku Lab Title` 是**自托管的子集**：`src/assets/fonts/title-serif.woff2`，思源宋体 SemiBold 里
  标题实际用到的 243 个字，44 kB，`font-display: swap`。同源文件，`font-src 'self'` 不用动。
  它不是「网络字体」：不向第三方发请求，也不把整套中文字库带进来。
- **只给三处用**（工具类 `font-title`）：左上角字标、各页的一级标题、终局弹窗里的结论
  （第七轮起状态条里的终局药丸也是这一副声音，仍属「终局结论」，见 §7.7）。
  正文、面板标题、按钮、棋盘上的字一律不用——宋体小字在屏幕上发虚，它只适合做题目。
- **缺字守卫**：`src/lib/title-font.test.ts` 把所有会用这个字体显示的文字找出来
  （课名、题名、终局结论的措辞、写死的一级标题、`PageHeader` 的 `title`、带 `data-title-font` 的元素），
  逐字核对在不在子集里，并核对清单里的 sha256 就是仓库里那份文件。新增一节课、一道题、一个页面标题时
  它会红，按 `src/assets/fonts/subset.py` 开头的说明重裁。
- 后备顺序里**不列 SimSun**：Windows 的中易宋体在这个字号下靠合成加粗，比回到雅黑更难看。
- 授权：SIL OFL 1.1（`src/assets/fonts/OFL.txt`）。字源带保留字名 `Source`，所以子集文件在自己的
  name 表里改了名，不再自称 Source Han Serif。
- 字标容器定宽（`sm:w-24`）：字体后到，到之前这行字用后备字体显示，宽度差几个像素；不定宽的话
  字体一到导航会跟着挪。

### 3.2 字号等级（**唯一出处**）

现状实测是五种字号散落在各处（11 / 12 / 14 / 16 / 18），其中 12px 单页最多**渲染** 87 次；
11px 在**源码里出现 18 处** `text-[11px]`，**单页最多渲染 17 处**。
（这是 **Phase 00 的基线**，记的是当时的实测。收敛已完成：现在全仓 `text-[11px]` **0 处**，
11px 那档只剩 `text-micro`，仅 `AppHeader.tsx` 一处使用。）
**收敛成下面这几级，不再新增字号**（第二轮只加了「列表页标题」一级）。

| 级别 | 字号 / 行高 | 字重 | 类名 | 用途 |
| --- | --- | --- | --- | --- |
| 列表页标题 | 24 / 32 | 600 | `text-2xl` + `tracking-tight` | 教学 / 残局 / 复盘三个列表页的 `h1`（`PageHeader`；第二轮从 20 升上来——它是整页的题目） |
| 页面标题 | 20 / 28 | 600 | `text-xl` | 详情页工具栏里的 `h1`。每个页面**有且只有一个** `h1` |
| 浮层标题 | 18 / 26 | 600 | `text-lg` | `Modal` 标题 |
| 内容标题 | 16 / 24 | 600 | `text-base` | 面板内的大标题（讲解页的步骤标题、终局结论） |
| 区块标题 | 14 / 20 | 600 | `text-sm` + `text-muted` | `Panel` 的 `h2` |
| 强调正文 | 14 / 20 | 500 | `text-sm` | 按钮、值、状态条、开关标签 |
| 正文 | 14 / 22 | 400 | `text-body` | 段落（讲解正文、题目、说明） |
| 标签 / 辅助 / 数字 | 12 / 16 | 400–700 | `text-xs`（数字另加 `tabular-nums`） | 字段标签、辅助说明、徽标、坐标、计数、评分 |
| 微字 | 11 / 16 | 400 | `text-micro` | **全站只允许一处**：品牌副标题「五子棋实验室」 |

**字标专用的例外（第六轮登记）：15px。** 左上角「Gomoku Lab」字标（`AppHeader.tsx` 的 `BrandMark`，`text-[0.9375rem]` = 15px、600 字重、标题字体）
不在上表里：它与 36px 的标识图形并排、与 11px 的副标题上下叠成一块（`leading-tight`），是这一块标识里的视觉尺寸。
**只此一处**，不是第十级字号——别处要 15px 的地方一律在 14（`text-sm`）与 16（`text-base`）里选。
源码里没有记下 15 这个数当初是怎么定的，也没有为它做过测量；这里只登记「它存在、只用于字标」，不补写理由。

**只有两级需要自定义令牌**（`--text-body` / `--text-micro`，定义在 `src/index.css`）：
其余六级的字号与行高和 Tailwind 默认值逐位相同（`text-xl` 20/28、`text-lg` 18/28、
`text-base` 16/24、`text-sm` 14/20、`text-xs` 12/16），再起一套 `--text-page` 之类的
别名只是把同一组数字写两遍。缺的恰好是这两级：中文段落的行高要比 `text-sm` 的 1.25 宽，
而 11px 在 Tailwind 里没有对应档位。

**区块标题用 14px 而不是更小**：它要是比面板**里面**的正文（14px）还小，
容器的标签就弱于内容，层级是反的。现在两者同号，靠字重（600 vs 400）与颜色
（`text-muted` vs `text-fg`）区分。

**禁止 11px 出现在阅读性文本上。** 唯一的例外是品牌副标题——它是标识的一部分，
不是要读的句子。

**提示面板的阅读文字是 14px（第七轮 F7）**：空状态说明、候选行的坐标、「?」里的正文与置信提示用 `text-sm`；
12px（`text-xs`）只留给标签（进攻 / 防守标签、来源标签、紧急度徽章）。

**已知取舍（第七轮，所有者暂按 12px 发布）：终局弹窗里的悔棋说明。**
「想重下哪一步可以悔棋，再下完时棋谱库里这一局会换成新的结果。」（`ResultDialog`，`text-xs text-faint`）是一句要读的话，
按 §1.3 第 5 条「正文不小于 14px」本该是 14px，它却按附注写成了 12px。改成 14px 会让这句话从一行变两行以上、把弹窗撑高，
手机单栏里弹窗贴着视口下沿，可能盖住获胜的那几颗子（§7.3 终局弹窗的余量只有几像素）。所有者定：先按 12px 发布，记为已知取舍
（`KNOWN_ISSUES.md` L-16），不算新增字号档、也不算 11px 例外。

### 3.3 行高与行宽

- 中文段落的行高**不低于字号的 1.5 倍**（14px → 21px 以上；现值 22.75px ✓）。
- 单行中文长度控制在 **28–45 字**。超过就分段或收窄容器。
- 长文本容器加最大宽度（现有 `max-w-3xl` = 768px 是合适的，继续用）。

## Layout

### 4.1 间距

**基准 4px。** 只允许这几个值：

| 值 | Tailwind | 典型用途 |
| --- | --- | --- |
| 4 | `gap-1` `p-1` | 图标与紧邻文字、分段控件的槽 |
| 8 | `gap-2` `p-2` | 同组控件之间 |
| 12 | `gap-3` `p-3` | 面板内元素间距 |
| 16 | `gap-4` `p-4` | 面板内边距、栅格间距 |
| 24 | `gap-6` `p-6` | 区块之间、页面左右留白 |
| 32 | `gap-8` `p-8` | 页面上下留白（大屏） |

**明确禁止**：`p-3.5`(14) `px-2.5`(10) `gap-2.5`(10) `py-1.5`(6) `gap-1.5`(6) `py-0.5`(2)。
它们现在散落在 20 多处，是把 4px 栅格磨成「差一点点」的主要来源。
唯一豁免：`py-0.5`/`gap-0.5` 这类 **2px** 只允许出现在徽标内部。

### 4.2 断点

**对战页有四档，其余棋盘页三档**（没有棋盘的页面不进「手机横屏」那一档）：

| 条件 | 对战页 | 其余页面 |
| --- | --- | --- |
| 两栏条件未命中 | 单列堆叠：状态条 → 棋盘 → 工具栏 → 右栏各面板（**文档单滚动**） | 纵向堆叠，面板通栏 |
| 两栏条件未命中、横屏、宽 ≥560，而且这一页有棋盘（`phone-landscape`） | **棋盘固定在左**，顶栏 → 状态条 → 工具栏 → 各面板排在右列、随文档滚 | 同左（右列是顶栏 → 页面工具栏 → 侧栏内容） |
| 两栏条件命中 | **两栏**：棋盘 + 右栏；设置并进右栏（对战设置常驻、显示偏好折叠） | 两栏（棋盘 + 侧栏 `clamp(300px,24vw,380px)`） |
| 两栏条件命中**且** ≥1440 | **三栏**：左设置 `clamp(240px,18vw,300px)` / 中棋盘 / 右栏 `clamp(300px,24vw,380px)` | **仍两栏**，不跟着变三栏 |
| 两栏条件命中**且** ≥1920（`ultra-wide`） | **三栏收窄**：左 `minmax(280px,1fr)` / 中 `≤900px` / 右 `minmax(320px,1fr)`——棋盘被高度卡住时，把省下的宽度给侧栏 | **两栏加宽侧栏**：`clamp(380px,26vw,520px)` |

表头这一列原先是「宽度」，第三行原先是「同左」——两处都是错的：前两行的判据
在 Phase 05 已经不是宽度了；而 `PageShell` 的栅格只有「棋盘 + 侧栏」两栏一种，
**其余页面根本没有三栏**，「同左」会让读者以为有。

其余页面的侧栏原先是固定 344px，与 §4.3 第 2 条「侧栏用 `clamp()`」相抵触，按 §4.3 改成了
`clamp(300px,24vw,380px)`：式子与对战页三栏的右栏相同，下限 300 就是 §4.3 写的两栏右栏下限。
1024 → 300、1280 → 307，都比 344 窄，棋盘列只会变宽；1440 → 346，只多 2px，而那一档棋盘
被高度卡住；768–1023 横屏取下限 300，比原来多给棋盘 44px。≥1920 仍走 `ultra-wide` 那一档。

**「两栏条件」这一列在 Phase 05 统一过**，四个页面（对战页也在内）共用同一个
自定义变体（`index.css` 的 `wide-layout`），不再是单纯的宽度：

```
(min-width: 1024px) 或 (min-width: 768px 且 orientation: landscape 且 min-height: 500px)
```

两处都不是随手加的：

- **为什么要横屏那一支**：平板横屏（1024×768、1080×810）本来就该是两栏，
  而 768–1023 之间的**横屏窗口**会被 `lg:` 卡在纵向堆叠上——棋盘在上一屏、
  目标说明在下一屏，玩家得来回滚。
- **对战页原先不挂这个变体**（它自有一套 `lg:` 断点），Phase 05 验收时并了进来。
  不并的代价是实测出来的：共享的 `BoardStage` 已按 `wide-layout` 解除固定高度，
  而对战页的容器条件仍是 `lg:`——768–1023 横屏下前者命中、后者不命中，`h-auto` 的
  `container-type: size` 容器拿不到确定高度，**棋盘塌成 0×0**。把条件收回单列也不
  合规：那一档当时的固定高是 `min(100vw−0.5rem, 56dvh)` 减 `py-3` 的 24px——900×500 下
  即 `280 − 24 = 256px`，低于 §7.5.1 的 320px。`e2e/layout.spec.ts` 的
  「对战页 @{宽}×{高}（768–1023 横屏）：棋盘不塌」用四个角钉着这条带子
  （768×500 / 800×600 / 900×500 / 1023×800）。
- **为什么要有 `min-height`**：只写 `orientation: landscape` 的话，
  **横屏手机**（Pixel 7 横过来是 915×412）也会命中，而那时整屏只有 412px 高，
  棋盘会被压到 §7.5.1 的 320px 底线以下。500 的依据是「棋盘 320 + 顶栏 60 +
  工具栏 44 + 内外边距 ≈ 460，取 500 留余量」。

**竖屏 768×1024 保持不变**（仍是纵向堆叠）：那时纵向让棋盘吃到 **478px**（探针实测），
改双栏只剩约 408px——**缩棋盘换同屏不划算**，§4.3 第 1 条的让位顺序写得很清楚
（先缩面板 → 再折叠 → 最后才动棋盘）。

三条行为都有 e2e 守着（`e2e/layout.spec.ts`：横屏小平板两栏、横屏手机走下面「手机横屏」那一档、竖屏不两栏）。

> **1440 这个断点由 JS 判**（`lib/useMediaQuery.ts`），因为要决定的是
> 「设置面板渲染在哪一栏」而不只是样式——CSS 各写一份就意味着同一组表单控件
> 在 DOM 里有两份。**`ARCHITECTURE.md` 里「不许用 JS 判 matchMedia」那条针对的是
> 动效降级**，理由与例外见那一节；这边靠订阅 `change` 事件避开了它的第一条理由。
>
> **两个栅格模板必须互斥（三元择一）**，不能 `cx(base, wide && THREE)`：
> Tailwind 同名工具类之间没有优先级，两条同时挂上去时靠后的那条赢，
> 实测两栏排在后面——≥1440 会**静默**退回两栏。

### 4.3 四条硬规则

1. **棋盘优先让位顺序**：先缩面板 → 再折叠面板 → 最后才动棋盘。棋盘不得低于 320px。
2. **侧栏宽度用 `clamp()` 而不是固定 px。** 固定 268 / 344 是 F-UI-02 的成因：
   1024 时中列只剩 412px（棋盘 362px，视口的 35%）。
   Phase 02 实测：1024 下棋盘 **362 → 642**、1280 下 618 → 717，四档均无横向溢出。

   **两栏档的右栏下限 300px、三栏档的左栏下限 240px**——左栏取到 240 px 时内宽约 182px，
   一行最多放三个两字标签。所以左侧控件以「纵向列表」为默认，不要指望并排塞下五项
   （见 FINDINGS 的 F-UI-13）。
3. **面板内部的「标签 —— 值」行不跨整宽拉伸**（768 下标签与值被拉到 744px 的两端，
   视线要来回折返）。窄屏时给这类行设一个最大宽度，或改成上下排布。
4. **中列的纵向开销直接压棋盘**（棋盘在 ≥1440 是被高度卡住的）。Phase 02 实测：
   每多 15px 开销，1440×700 的 `boardRatioOfViewport` 就跌破 35%
   （实测值 36.7%，余量 1.7pp）。
   当前值：中列内边距 **4px×2**、状态条 **30px**（第七轮起横向间隙 `gap-x-1` = 4px，见 §7.7）、间隙 **4px×2**、工具栏 38px、
   棋盘容器内边距 8px×2（在 `BoardStage` 里）。
   两栏、三栏对战页的中列左右各留 16px。字号放大、控件折行时，棋盘舞台至少留出 320px 盘面、2px 边框和上下内边距；
   高度不够由中列独立纵向滚动，不把棋盘挤没（`e2e/battle-access.spec.ts`）。
   **这些数只能从代码里量**（`BattleScreen` 的中列 + `StatusPill` + `BoardStage`），
   改了就要重跑 `yarn ui:probe`——它会自己判 §8.3 那七条判据，不合格即退出码 1。

**手机横屏（第五轮加给对战页，第八轮改成棋盘页共用，所有者定）**：`phone-landscape`（`index.css`）——

```
横屏 且 560 ≤ 宽 < 768
横屏 且 768 ≤ 宽 < 1024 且 高 < 500
并且 :root:has([data-board-stage])（这一页有棋盘）
```

宽高条件是 `wide-layout` 在 560–1023 之间的补集，两边不重叠、中间也没有空档；宽不到 560 的横屏仍是单列。
宽 1024 以上的矮窗口（桌面浏览器拉扁）仍归 `wide-layout`；列表页与纯文字的讲解步骤没有棋盘，照旧是顶栏通栏的单列。

- **棋盘**：`BoardStage` 在这一档 `position: fixed`，离左沿 12px、上沿 4px（都在安全区以内），不带内边距。右列滚动时它不动。
  **祖先不能有 `transform`**，否则 `fixed` 会改按祖先定位。换页淡入只动透明度，不受影响；以后给正文加位移动画要避开这一档。
- **边长只有一个出处**：`--landscape-board`，棋盘和根容器的左内边距都用它。取两项里小的：
  视口高 − 上下安全区 − 8px；`max(322px, 可用宽 − 324px)`。也就是右列尽量留 300px，窗口再窄就让右列让（560 宽时剩 214px），棋盘不让。
  高度用 `svh`：手机浏览器的地址栏收放时，棋盘不跟着变大变小。
- **顶栏在右列最上面**，用窄屏那一套紧凑排法；右列放不下一行时先收品牌图形，再让导航另起一行（见 §4.4）。
  课程与残局的页面工具栏放不下时也换行，不截断课名、题名。
- **对战页的右列**是三行（`auto / 1fr / auto`），从顶栏底下到棋盘底边：状态条贴顶，操作栏与棋盘底边齐平，中间放
  **提示摘要**（求到提示后才有，`HintSummary`，「1 I8 成活三 · 2 F6 堵冲四 · 3 E5 堵冲四」——进攻写「成」、防守写「堵」，第七轮 F1）
  和 **AI 这一手的那一句**（第七轮 F6；`describeAiMove`，与 AI 面板默认层同一个函数，「这一手做成了活三，也占了你……」「AI 在 A14 连成五子。」）。
  那一句是 `text-sm text-muted`，只在这一档出：其他布局里 AI 面板就在旁边或下面。AI 正在想下一手时不出；
  **出错时照旧保留**，与 AI 面板一致（第八轮，所有者定，L-20）。没有摘要时这一块平时是 `hidden`，不在单列的纵向里多占一个 flex 项（会多出 4px 间隙）。
- 单列（手机竖屏、平板竖屏）里摘要排在工具栏正下方；`wide-layout`（两栏、三栏）里不显示摘要——右栏就在旁边。
- DOM 次序不变（顶栏 → 状态 → 棋盘 → 操作 → 面板），读屏与 Tab 次序照旧。

实测见 [V8_LANDSCAPE_BOARD](docs/ui-redesign/V8_LANDSCAPE_BOARD.md) 第七节；`e2e/refresh8.spec.ts` 守着六种棋盘页。

### 4.4 顶栏与页面外壳（Phase 01 落地）

```
桌面：[品牌 36×36 + 名称/副标题]  [导航]  ······  [状态条] [主题]
窄屏：[品牌标记] [导航 —— 等宽四列，吃满中间] [主题]
手机横屏的棋盘页（右列里）：同窄屏；内容区不到 20.5rem 时收起品牌标记
```

- 顶栏 `sticky top-0` + `min-h-15`（60px）：**高度不随页面跳**。
- **窄屏是一行（第二轮）**：字标在 `sm` 以下收起，品牌标记、导航、主题按钮同排，顶栏约 61px。
  原先导航独占第二行，顶栏 112px。字标用 `sr-only`（不是 `hidden`），读屏在窄屏上仍读得到应用名。
  **一行还是两行由容器查询决定**：顶栏挂 `@container`，内容区 ≥ 20.5rem（常规字号下的 360px 视口）
  才并成一行，否则导航 `order-last w-full` 另起一行、品牌与主题按钮留在第一行。
  用容器查询是因为要分辨的是「文字放大了」——媒体查询里的 rem 看不见页面把根字号放大，
  容器查询看得见：390px 的手机在 200% 文字下自动退回两行。只靠 `flex-wrap` 自己折行不行
  （四列是 `minmax(0,1fr)`、最小宽度为 0：要么永远不折，要么折下去之后主题按钮被挤到第三行）。
  **这套容器查询只在窄屏生效（类名都带 `max-sm:`），`sm` 起导航不依赖任何容器查询**（手机横屏的棋盘页除外：那一档棋盘边长只看视口，不受顶栏高矮影响）——
  Firefox 上量出来的：宽屏若也走「先两行、命中后并成一行」，顶栏变矮之后棋盘的 `100cqh`
  不跟着重算，棋盘比该有的小 44px（768×500 下 293px）。窄屏的棋盘高度是定死的，不受影响。
  `e2e/layout.spec.ts` 的「导航吃满品牌与主题按钮之间的宽度」「顶栏只有一行高」
  「文字放大到 200%：顶栏退回两行」守着。
- **顶栏不放进任何内层滚动容器**（与正文 `main` 平级）。命中 `wide-layout` 时根容器定高、
  滚的是内层容器，顶栏本来就停在上面；其余情况滚的是整个文档，顶栏靠上一条的
  `sticky top-0` 停在视口顶部——不吸顶会跟着滚走。
  键盘在格间移动时，按吸顶栏实际下沿（含提示条）补滚，避免焦点藏在顶栏背后。
- **顶栏全站只有一份（第五轮）**：由 `App.tsx` 渲染在页面切换之上，换页不重建。原先每个页面各带一份，
  换页时整条顶栏卸载重建——当前页的底块因此从不滑动（直接出现在新位置），冷启动恢复上次那一页时点导航还会丢点击（L-11）。
  `e2e/refresh5.spec.ts`「顶栏只建一次」量换页前后是不是同一个节点、途中经过了几个位置。
- 导航选中项用 **`bg-accent-soft text-accent`**（底色 + 文字色两层信号，
  不是只靠颜色）。**不用「浮起的白底」**：令牌层级在深色里是
  `surface`(深) → `surface-2`(浅)，同一套类名在浅色下是浮起、到深色就成了凹陷。
  `accent-soft` + `accent` 在两种主题里都是「往前一步」，而且这一对在
  对比度守卫的配对表里。**深色下底块再加一道 60% 强调色的内描边**（第五轮）：深色的 `accent-soft` 对顶栏只有 1.29:1，
  描边对顶栏 3.9:1，「选中」不再只靠文字颜色。
- 六个页面位置共用 `PageShell` 的两个模式（`reading` / `flush`），见 §4.2。

### 4.5 移动端

- **安全区已处理**（Phase 07）：`index.html` 的 `viewport-fit=cover` 现在配上
  根容器（`App.tsx`）的 `pt / pb / pl / pr` 四个方向 `env(safe-area-inset-*)`——
  顶栏不再被刘海压住，底部不再叠手势条。无刘海的设备上 `env()` 为 0。
- **`meta[name=theme-color]` 已随主题更新**（Phase 07）：`applyTheme()` 在切主题时
  同步为 `#0e1211`（深色）/ `#eef0eb`（浅色），与 `index.css` 的 `--c-bg` 同源。
- **触控目标 44px**（第四轮）：做法与量法见 §7.1。
- **对战页的设置有直达入口**（第三轮）：设置不在棋盘旁边的布局里（窄屏与两栏，它排在右栏最底下），
  操作栏「认输」左边有一颗键（与同排等高 36px，读屏名「跳到对局设置」），滚到设置并把焦点交过去。
  **窄屏（< 640）只有图标**（宽 46px）：这一排在 360 宽下已经排了四颗带字的键，再加两个字就要换行，而换行压的是棋盘；
  **≥ 640 时图标后面写「设置」两个字**（第六轮 F22：只有图标的键认不出是什么）。
  宽桌面的设置就在左栏，不出这颗键。DOM 次序没有变。
  **设置区露出过半时隐藏这颗键**（第七轮 F20）：`lib/useInView.ts` 用 `IntersectionObserver`（阈值 0.5）盯着设置区，
  视口里看得见一半以上就不再给跳转键——它要带你去的地方已经在眼前；滚走之后又出现。露出不到一半（例如只露一条边）不算看得见。
  环境没有 `IntersectionObserver`（jsdom、很老的浏览器）时当作看不见，键照出：多给总比少给安全。
- **「跳到棋盘」**（第七轮 F18，所有者定 D2）：对战页主区域里第一个 Tab 停靠点，平时看不见，获得焦点时落到页面左上角（`fixed top-16 left-3`），
  回车把焦点交给棋盘那个唯一的 `tabindex=0` 的格子。DOM 次序不变，它只是最前面多一个。
  **只在棋盘可落子时渲染**：终局、AI 思考中棋盘没有可聚焦的格子，链接点了什么也交不出去。
  **不用 `sr-only`**：那是 1×1 的框，探针的命中区判据（§8.3 第 5 条）会把它当成一颗太小的控件；平时用 `-translate-y-[300%]` 整个移到视口上方之外、保持完整尺寸。
  `href="#battle-board"` 只是个占位，点击会 `preventDefault`，不改地址。

## Elevation & Depth

### 5.1 阴影：两级，外加棋盘自己的影子

| 令牌 | 用在哪 |
| --- | --- |
| `--shadow-panel` | 卡片、浮起的键与滑块。**第二轮收成一道贴地的接触影**（`0 1px 2px`）：分层靠底色与细线，不靠阴影 |
| `--shadow-overlay` | 浮层（`Modal`）——它压在整页之上，需要把下面的内容推开 |
| `--shadow-board`（第二轮） | **只给棋盘**。它不是第三档「层级」，是器物本身：顶沿一线受光、底下 3px 的侧面（`--c-board-side`）、落在桌面上的影子。全是 `box-shadow`，不占布局 |

**界面的层级仍然只有两级，不再加第三级。** 次级表面（`surface-2` 上的块）靠底色区分，不加阴影。

> Phase 00 时这里写的是「只有一个阴影」。Phase 01 按任务书 §三 的「阴影层级」
> 补了第二级并改了这条——浮层与卡片用同一条阴影时，「这是个弹窗」这个信号就没了。

### 5.2 侧栏里不成卡（第二轮）

棋盘旁边那一栏（对战页左右两栏、课程 / 残局 / 回放 / 编辑器 / 分享预览的右栏）是**一张连续的纸**：
容器挂 `rail` 类、底色 `surface`；里面的 `Panel` 不再各自描边加阴影，只在节与节之间画一条细线，
标题栏与内容之间也不再有分隔线。单列堆叠时这张纸排在棋盘下面、铺到页面底。

实现是 `index.css` 的 `@custom-variant rail (&:where(.rail *))`，组件用 `rail:` 前缀改写自己——
「我在不在侧栏里」由位置决定，调用点不用传属性。**不在侧栏里的 `Panel` 仍是卡片**
（棋谱库的空状态与数据管理、分享预览的出错页）。

卡片留给真正离散的对象：一组课程、一类题目、一页棋谱。它们是「一组一张卡、一条一行」，
不是「一条一张卡」——行与行之间用细线，行内的焦点环往里收（`-outline-offset-2`），
否则会被卡片的 `overflow-hidden` 裁掉。

## Shapes

### 6.1 圆角：四种 + 全圆

| 档 | 值 | 类名 | 用在哪 |
| --- | --- | --- | --- |
| 内嵌 | 6 | `rounded-md` | 分段控件里的选项、列表里的徽标 |
| 控件 | 8 | `rounded-lg` | 按钮、开关槽、输入、导航项 |
| 容器 | 12 | `rounded-xl` | 面板、卡片、列表条目 |
| 浮层 | 16 | `rounded-2xl` | 弹窗 |

外加 `rounded-full`（药丸、圆点、开关的滑块）。

**棋盘外框用控件档的 8px**（第二轮，原 16px）：木板的角不该像药丸。

现状六种（6/8/10/12/16/full）里的 `rounded-[10px]`（品牌标记）已归并到 12（现在全仓 0 处）。

**裸 `rounded` 已清零**：Phase 07 收尾时 `HintPanel.tsx` 两处、`MoveList.tsx` 一处
（Tailwind 默认 4px，不在上面的档位里）统一归并到 `rounded-md`。
现在全仓只剩 `rounded-md` / `rounded-lg` / `rounded-xl` / `rounded-2xl` / `rounded-full` 五档。

## Components

### 7.1 按钮的四个等级

| 等级 | 视觉 | 用途 | 一屏数量 |
| --- | --- | --- | --- |
| `primary` | `bg-accent text-accent-fg` 无边框 | 当前唯一的下一步（求提示、下一节、再来一局、开始分析） | **≤ 1** |
| `secondary` | `bg-raised` + `border-border` + `shadow-panel`（第二轮，原 `bg-surface-2`） | 常规操作（悔棋、重新开始、上一步、看看棋盘） | 不限 |
| `ghost` | 透明 + `text-muted underline` → hover `bg-surface-2 text-fg` | 轻量内联操作（重试、知道了、收起） | 不限 |
| `danger` | `bg-danger-soft text-danger border-danger/30` | 破坏性操作（认输）。第四轮起带一道同色细边：浅底对周围只有 1.25:1（深色），没有边读起来像背景 | ≤ 1 |

**尺寸（第五轮重申）**：常规操作一律 `md`（36px，粗指针下点击区 44px）。`sm`（24px）**只给 `ghost` 的低权重文字按钮**
（重试、收起、「备份与导入」这类）。局面编辑器、数据管理、棋谱库原先有 19 处常规操作用了 `sm`，
连「保存局面」「导入文件」两颗主按钮也是 24px，第四轮的 44px 点击区也没覆盖到它们；第五轮全部改回 `md`。
`e2e/mobile.spec.ts`「二级页面的触控目标」守着。

**原生表单控件（第五轮）**：`<select>` 与文字 / 数字 `<input>` 一律用 `components/ui/field.ts` 的 `FIELD_CLASS`——
36px 高（粗指针下 44px）、`surface-2` 底、`border`、`text-sm`。原先局面编辑器一个面板里三种高度（26 / 36 / 38px），
全站 10 个原生控件各写各的。只是一组类名，不是组件：要的只是同一个外观，不需要多一层封装。

**切换型按钮的「选中」不借 `primary`（第二轮）。** 带 `aria-pressed` 的 `secondary` 按下去的那一颗
自动换成「当前选中项」的配色（`accent-soft` 底 + `accent` 字），**外加两个不靠颜色的信号**：
600 字重与实的 `accent` 描边——两种底色的亮度只差 1.2:1 上下，光凭底色分不出哪一颗按着。
局面编辑器原先用 `primary` 表示当前工具与下一手颜色，同屏三颗实心主色——
`primary` 是「下一步该做的事」，「现在选的是哪个」不是动作。

按下有 1px 的行程（`active:translate-y-px`，减少动态时只留亮度变化）。

`default` 保留为 `secondary` 的**别名**——它曾经是唯一的默认档，
现有调用方里还有人显式写着 `variant="default"`。改名不该让调用方跟着改。

**「一屏最多一个 `primary`」是 Phase 01 新增的规则，同阶段就修掉了它唯一的一处违反**：
`review-replay` 里 `回放` 面板的「← 回到棋谱列表」原先是 `primary`，
与 `引擎分析` 面板的「开始分析」同屏（该状态下右栏高 459 px，不滚动）。
「回到棋谱列表」是**导航**不是本页的主操作，已降为 `secondary`（第二轮再降为 `ghost` 文字入口）——
两个实心强调色按钮并排时，用户不知道该按哪个。

**「一屏一个 accent 动作」也管非按钮的东西**（Phase 04 补）：教学列表页里
「继续学习：<课名>」是那颗唯一的 `primary`，而**推荐的那张课程卡片只用
底色上一档（`bg-surface-2`）加权重**——不铺 accent、也不再放第二颗按钮。
理由是同一句话：两个指向同一节课的强调元素并排时，用户不知道该点哪个——
对读屏用户来说更是两个「继续学习」。

判断口径：`accent` 只给**当前唯一该做的那件事**；「这是哪一类/哪一条」用
底色档位或字形表达。**两条明确的例外**：

- **进度/状态条的填充**用 `accent`（它是数据可视化，表达「走到哪了」，不是可点的东西）；
- **次要的文字入口**用 `ghost` 档、颜色走 `text-muted`——不要为了「看起来像链接」
  手搓一个 `text-accent underline` 的裸 `<button>`，那既绕过了这一档，又漏掉 hover 反馈。

这一节自身也是被评审修过的：初稿写「卡片用 `border-strong` 加权重」，
与 §2.2 冲突（`border-strong` 只属于 hover 描边与开关关闭态，**常态不许用**）；
初稿还让顶部入口与卡片**同时**用 accent。两处都在两轴评审里被指出来。

**`ghost` 是新增的第四档**，用来收编原先散落的裸 `<button>`
（`AiPanel` 的重试 / 知道了、`HintPanel` 的收起）。它们此前**连 24×24 的命中区都没有**
（实测 `收起` 与 `重试` 是 24×16、`知道了` 是 36×16，低于 WCAG 2.5.8 的 24px 下限），
而这三处恰好长在「出错了要恢复」这条路径上。`ghost` 档自带内边距，
命中区撑到 32×24 以上，外观几乎不变。

**尺寸两档**：`md`（`min-h-9`，36px）与 `sm`（`min-h-6`，24px，给 `ghost` 用）。
两者都是 `min-h-*` 而不是固定高度——文案换行或放大字号时按钮跟着长高，而不是把内容裁掉。

**触屏上的点击区是 44px（第四轮）。** 两种做法，看控件周围有没有留白：

| 控件 | 做法 |
| --- | --- |
| `md` 按钮、顶栏导航项、主题键 | 外观不变（36px），用一条透明的 `::after` 多接 4px：`md` 按钮走 `Button.tsx` 的 `TOUCH_EXTEND_Y`（只扩上下），导航项与主题键在 `AppHeader.tsx` 里各写各的（导航项只扩上下；主题键是 36×36 的方键，四边都扩）。它们与棋盘共用一屏的高度，真的加高会压棋盘 |
| 分段选项、折叠面板的标题 | 真的加高到 44px（`pointer-coarse:min-h-11`）。前者上下相邻只隔 4px，后者被 `overflow-hidden` 的面板包着，透明扩展会互相盖住或被裁掉 |
| `sm` 按钮 | 不扩。它用在成排成列的密集处；24px 满足 WCAG 2.5.8 |

只在粗指针设备上生效（`pointer: coarse`）。`boundingBox()` 量不到伪元素，`e2e/mobile.spec.ts`「触控目标」
用 `elementFromPoint` 在目标上下沿之外取点来量：3px 处归它、6px 处不归它。
带边框的控件 `inset` 要写 5px——`inset` 从内边距盒算起，要多退掉那 1px 的边。

### 7.2 状态

| 状态 | 规则 |
| --- | --- |
| hover | 控件：`border-border-strong` 或 `brightness-110`；文本：`text-muted → text-fg` |
| active | 按下必须有反馈：实心档用 `active:brightness-95`，描边档用 `active:brightness-95`。四个等级都带上了（Phase 00 时这一态完全不存在）。 |
| disabled | `disabled:opacity-40 disabled:cursor-not-allowed`（保留） |
| focus-visible | 全局 `outline: 2px solid var(--c-accent); outline-offset: 2px`（保留）；棋盘自绘环**只在键盘聚焦时画**（第六轮，`Board` 里判 `:focus-visible`，并在 `pointerdown` / `keydown` 时更新；指针点进来不画，免得落子后的环与胜利环同形、被当成「赢了」） |
| 加载中 | 按钮文字不变，**禁用 + 文案明确**（现有「正在计算提示…」这类文本提示是对的，不要改成纯转圈） |
| 错误 | 必须带**下一步动作**（现有的「重试」就是对的），且错误消息不能与动作一起消失 |

**状态不能只靠颜色区分。** 对/错、警告/一般都必须同时有文字或图形差异（现状做到了，继续保持）。

### 7.3 分段控件、导航与弹窗遮罩（第二轮）

- **分段控件**：槽是 `surface-2`，选中项是槽里浮起的一枚 `raised` 滑块。原先选中项用 `surface`，
  深色主题里 `surface` 比槽还暗，「浮起」成了「凹陷」。回放的速度三选一是 `aria-pressed` 按钮，
  外观与它相同。
- **选中块是滑过去的（第四轮）**：分段控件的滑块、顶栏当前页的底块各是一枚绝对定位的装饰块
  （`index.css` 的「选中块」），按「第几列、第几行」用 `transform` 挪过去，200ms。
  各格等宽等高，所以不量 DOM。**选中的那一项自己仍然带底色**，只是晚 200ms 才显——
  那时滑块已经停在它下面。这样「这一项的字压在什么底色上」仍然能从它自己身上读出来：
  对比度守卫与探针都是这么取色的。顶栏导航因此在 `sm` 以上也是等宽栅格（列宽取最宽的那一项）。
- **顶栏导航没有底槽**：带槽的一排是分段控件的长相（一组互斥的设置），导航不是设置。
  选中项仍是 `bg-accent-soft text-accent`（§4.4）。
- **遮罩只压暗、不模糊**（`bg-scrim`，淡入 160ms）：终局弹窗特意停靠在棋盘旁边，为的是让人还
  看得清那五颗子；原先的 45% 黑 + `backdrop-blur` 把这层用意抵消了。
- **终局弹窗的遮罩在棋盘的位置留洞（第四轮，所有者定）**：`Modal` 的 `spotlight`。赢的那一刻棋盘是亮的。
  遮罩本体变成透明、照旧接住全部点击（洞里点不到棋盘）；压暗交给一层不接点击的兄弟节点——
  一块与棋盘同位置、同圆角的透明方块，外扩一圈足够大的阴影。位置跟着 `resize` 与 `scroll` 更新
  （弹窗开着时页面照样能滚）。不直接在遮罩上挖洞：弹窗是遮罩的子节点，会被一起裁掉。别的弹窗不留洞。
- **终局弹窗等五颗子圈完才出（第九轮）**：连成五子后 0.7 秒（§1.4）；认输、和棋、刷新恢复的终局马上出。
- **终局弹窗的题目是结论**：`Modal` 的 `quietTitle` 把「本局结束」退成 14px 的次要色小字，
  「你赢了」升到 18px。两处一增一减，弹窗矮 8px——单栏布局里它离最下面那颗获胜子只有几像素的余量。
- **终局弹窗的停靠位置（第七轮 F24）**：棋盘右边放得下它（宽 ≥ 280px）时，弹窗停靠在棋盘右侧，
  **底边与棋盘底边对齐**（`Modal` 的 `bottomGap`：底边 = min(棋盘底, 视口底 − 16)），落在右栏下半部，不压棋谱的前几行。
  原先竖直居中，1440×900 下压住了棋谱的第 3、4 行。对齐后顶边会出视口（或量不到弹窗高度）时退回竖直居中，仍在棋盘右侧；
  右边放不下的单栏仍贴视口下沿。弹窗自己的高度也由 `ResizeObserver` 盯着——存档结果那一行是后来才出现的，对齐放不放得下取决于它。
  `e2e/refresh7-visual.spec.ts` 在 1024×768、1280×800、1440×900、1920×1080 量弹窗与棋谱的前四行、整块棋谱不相交，底边与棋盘底边相差不超过 2px。
- **单列而屏幕又宽时，侧栏内容限宽**：`sm` 起横向内边距是 `max(0.75rem, calc(50% - 18rem))`，
  内容收成居中的 36rem 一列（768 竖屏不再把分段控件拉到 744px），两栏之后由 `wide-layout:px-4` 接管。

### 7.4 渐进披露

这是本规范里**唯一一条新增的交互模式**，用来解决最扎眼的一处信息过载。

- 默认界面上**不允许出现**：算法名称（Negamax / Alpha-Beta / Zobrist / VCF / VCT）、
  实现细节（Web Worker、置换表、杀手着法）、内部参数（预算毫秒数、候选宽度）。
- 这些内容收进：面板标题右侧的一个「?」按钮 → 展开为浮层或内联块；或折叠区（`<details>`）。
- 展开状态**不持久化**（每次进来都是收起的）。
- 判据：**1440×900 下，对战页右栏四块面板的总高度不得超过侧栏可视高度**
  （Phase 00 时超了，见 FINDINGS 的 F-UI-03；**现在 1440 已达标**——探针实测
  `aside` 不再有被藏起来的内容。**但 1024–1439 仍然超**：那是 F-UI-13 的代价，
  见 `PHASE_03.md` §17.4。所以这条判据要连着视口一起读）。

**一处显式豁免：复盘分析的出处行。**
`ReviewScreen` 的「中级 · 1000ms · 引擎 search-1」按本节本该收起来（它含档位与预算毫秒数），
但 `AGENTS.md` 明确要求「分析结论必须注明引擎、**预算**与局限」——
`1000ms` 是结论能不能被解读的前提，不是可以藏起来的技术细节。
**豁免的边界**：留在明面的只有「档位 · 预算 · 引擎版本」这一行；
`搜索深度` / `节点` / `可靠度` 那些逐条结论里的数字，随结论一起展示，也不进折叠区。
**该收的是「为什么用 Negamax」这类实现说明，不是「这份结论是怎么算出来的」。**

### 7.5 棋盘

棋盘是本产品的主要视觉资产，规则也最硬。

#### 7.5.1 尺寸

```
容器：container-type: size  —— 且必须有确定高度
棋盘：aspect-ratio: 1；width: min(100cqw, 100cqh)
```

**硬约束：不要把棋盘放进高度为 `auto` 的网格行或弹性行。**
`container-type: size` 会触发尺寸包含（size containment），容器高度由内容决定时
`100cqh` 会退化——这正是 F-UI-01 那起事故的机制（棋盘塌到 169px）。

**最小可用尺寸：320 CSS px 见方。** 按「1 单位 = 棋盘/16」算，那时一格 **20 px**、
交叉点命中区 20×20。任何布局都不得把棋盘压到这个值以下；
达不到就让侧栏让位（折叠、换行、降级为抽屉），再不够就让页面滚动。

**唯一的例外（第八轮写明）**：手机横屏的可用高（视口高减上下安全区）不到 330px 时，棋盘整块可见优先，
棋盘 = 可用高 − 10px。见 KNOWN_ISSUES M-3。

**最小支持视口宽：360 CSS px**（竖屏）。上面那条 320 在 360 宽及以上的竖屏视口必须成立，
`e2e/layout.spec.ts` 的「@360×800」钉着它。窄屏那档 `BoardStage` 的横向内边距只有 4px、
固定高 `min(100vw−0.5rem, max(56dvh, 322px + 1.5rem))`，360 宽时棋盘 328px（含边框）；
后一项是第八轮加的下限，窗口再矮（例如 400×600）棋盘也有 320。二级页面的两栏同样给棋盘列 `322px + 1rem` 的下限（对战页中列早已如此），高度不够时正文自己滚动。原先是 `px-3` +
`100vw−1.5rem`，对战页中列的 `px-3` 与它自己的 `px-3` 叠在一起，360 宽时只剩 312px。
窄于 360 不在支持范围内。

#### 7.5.2 棋盘上的文字

按**实际像素**定下限，不按 SVG 用户单位：

**换算基准写死在这里，别各算各的**：`Board.tsx` 的 `viewBox` 是
`MARGIN 1 + EXTENT 14 + MARGIN 1 = 16` 个用户单位，
所以 **1 用户单位 = 棋盘宽 / 16**。探针量的 `intersection-7-7`（正好一格）四次全部吻合：
340/16 = 21.25、478/16 = 29.88、362/16 = 22.63、778/16 = 48.63。

| 元素 | 用户单位 | 折算字号 | 判据 |
| --- | --- | --- | --- |
| 坐标标签 | 0.52 / 0.44 / 0.37 / 0.33 / 0.30 / 0.28（按棋盘尺寸分六档，见下） | 390（棋盘 340）→ **11.05 px**；1440（棋盘 729）→ **16.9 px** | ✔ 达标（10–18px，`e2e/board.spec.ts` 七档视口实测）；**最小一档（棋盘边长 <480）的行号例外**，见下面的「唯一的例外」 |
| 提示 / 判题标记的编号 | 0.5 | 390 → 10.63 px | ✔ 达标 |
| **回放的落子编号** | **0.51** | 390（棋盘 340）→ **10.84 px**；1440（棋盘 729）→ **23.23 px** | ✔ **达标**（F-UI-14 已解决；`review.spec.ts` 两档都实测） |

棋盘文字在**最小支持视口下不得小于 10px**。

**唯一的例外：最小一档（棋盘边长 <480）的行号**（第六轮 F16，所有者定）。两位数的行号夹在边线棋子与
棋盘边之间，那条缝在 360 宽只有约 11.4px，而 10px 的两位数宽约 12.5px——「不小于 10px」与
「不压棋子、不出棋盘」在这一档不能同时成立。这一档的行号改为 0.42 格、字距 −0.12em、往外挪 0.13 格（右侧 0.16 格）
（`.board-coord-row-left` / `-right`），360 宽约 8.6px、390 宽约 9.3px，下限放到 **8.5px**
（0.12.0 发布前从 0.44 格 / −0.1em 收紧：Linux 上数字字形更宽，原取值在 CI 的 Chrome / WebKit 上差零点几像素放不下）
（`e2e/refresh6.spec.ts` 量着，并量「不压棋子、不出棋盘」）。列标不受影响。
**≥480 的各档（第七轮 F4）**：行号字号仍按档位（见下），但两位数的行号落在 x = ±0.6 格，而边线棋子的外缘到棋盘边只有 0.56 格，
1440 宽的棋盘上 A / O 列有子时「15」「14」「13」「11」被棋子压住一截。这一档的行号字距收 −0.08em，再整串往外挪 0.12 格
（`.board-coord-row-left` 往左、`-right` 往右），落在「棋子外缘与棋盘边」那条缝的正中间。
`e2e/refresh7-visual.spec.ts` 在 1024×768、1440×900、1920×1080 量文字框与边线棋子、棋盘边的间距。
**Firefox 不判位置**：它在小字号 SVG 里排出的数字比 Chrome / WebKit 宽 35–45%，这一档的取值管不到（与 L-15 同因，`KNOWN_ISSUES.md`）。

**坐标字号分档（第二轮）。** SVG 里的字号是用户单位，会跟着棋盘一起放大：固定 0.52 格时
桌面档的坐标有 24px，是盘面上最响的东西，压过星位与棋子。现在由 `.board-coord`
（`index.css`）按 `BoardStage` 容器的尺寸分六档——边长 <480 用 0.52、≥480 用 0.44、
≥620 用 0.37、≥760 用 0.33、≥860 用 0.30、≥960 用 0.28——每档起点在 13–17px、终点不过 18px
（最后一档例外：1030px 以上的棋盘上会超过 18px，那时一格已有 64px）。
**宽高都要够才进下一档**：棋盘边长是两者里小的那个，只查宽度的话「很宽但很矮」的窗口会被
误判成大棋盘。属性上的 `fontSize={0.52}` 是没有样式表时的兜底，也是最小一档的值。
jsdom 不算容器查询，所以这条只有 e2e 守得住。

回放编号一度卡在 6.91px：它靠缩小半径换「棋子露在数字外面」，而字号**被绑在半径上**
（`radius × 1.25`），半径又被棋子半径 `STONE_RADIUS = 0.44` 卡住——两个目标看起来
只能二选一（放大棋盘，或把编号挪出棋盘）。解法是发现它们**本来不必同步**：
徽标的高度是 `2r`，装得下更大的字，于是 `BoardMark` 多了一个可选的 `fontSize`，
回放单独指定 0.51（按 10px 反推的 0.4706 再留 8% 余量），半径只提到棋子还露得出的
0.30。代价——三位数手数的 pill 会与邻格轻微重叠——记在 FINDINGS 的 F-UI-14 里。

**回放编号印在棋子上（第三轮）。** 上面那一段说的圆牌已经没有了：回放的手数用 `BoardMark` 的
`variant: 'ink'`，**没有底牌**，数字用所在棋子的反色直接印上去（黑子上 `stone-white-a`、
白子上 `stone-black-b`，对棋子渐变最不利的一端也有 7:1 以上）——印刷棋谱的画法。
圆牌压在棋子上要盖掉大半颗子的颜色，「这一手是黑是白」得从露出来的一圈边去认；
数字印上去以后棋子的颜色完整留着。

- 一、二位数字号 0.51（390 宽下 10.8px）；两位数用 `textLength` 压到估宽，只收字距。
- 三位数按这个字号估宽 0.95 格，比棋子直径 0.88 还宽：字号取 0.5（最小支持的 360 视口下 10.2px），
  整串横向压到 0.74 格——印刷棋谱里的三位数也是窄体。整串落在棋子的圆里，邻格之间不再相叠
  （F-UI-14 记的那个代价随之消失）。
  **压法**：先用 `textLength` + `lengthAdjust="spacing"` 钉在估宽上（各家小字号下自动加的字距不一样，
  这一步拉齐），再用 `transform` 横向缩。不用 `lengthAdjust="spacingAndGlyphs"`：Firefox 画得对，
  但它的 `getBBox()` / `getBoundingClientRect()` 报的仍是没压之前的宽度，守卫量不出来。
  **量法**：用字符位置（`getStartPositionOfChar` / `getEndPositionOfChar`），三个引擎报的数一致；
  `getBBox()` 在 Firefox 上对同一串字多报约 0.18 格。
- 当前手那颗子外面加一圈环，画法与胜利环相同（反色晕 + 强调色）；成五的子已经有胜利环，不叠第二圈。
- 印了数字的子不画「最后一手」的圆点——两样东西不能挤在同一个圆心。
- 提示的 1 / 2 / 3、判题的「对」「?」仍是圆牌（`variant` 缺省）：它们落在空点上（或要点明含义），需要底。
- **走错的那一手用红环（`variant: 'ring'`）**：没有底牌、没有字，只在那颗子外面画「反色晕（0.15）+ 色环（0.075）」，
  半径 0.49，与胜利环、当前手的环同一套画法，颜色按 `tone`（走错是 `--c-mark-bad`）。读屏不靠它，靠反馈条。

**练习页的判题反馈。** 判错不锁盘：错子留在盘上圈红，反馈条「还不对。」加理由，再点别处就换掉；键盘焦点留在棋盘上。
反馈条每走错一次换一条新的，理由一样也换：读屏只念变化，留着同一条的话第二次什么也听不到。
判题超时不落子，只留「?」。走成五子时由胜利环说话，不盖「对」牌；别的目标（堵住、做棋型）判对仍盖「对」。
连续冲四的题走对一手后反馈条说对方只能挡在哪，0.4 秒后对方落子。
按钮行「重来」「看演示 / 停止演示」「要提示」放不下就换行，「要提示」吃满余下的宽度；演示时反馈条的位置换成中性底色（`bg-surface-2`）的解说。

守卫：`contrast.test.tsx`「印在棋子上的数字」、`e2e/review.spec.ts`「三位数的回放编号」（三个引擎）、
探针判据 7（按所在棋子量，取全盘最差的一个）。

#### 7.5.3 视觉规则

> 标题原先是「全部保留现状」——那是 Phase 00 的立场（「它们是产品识别度的一部分」）。
> **Phase 03 按任务书改了三项**：最后一手（红环 → 反色点）、胜利环（单色 → 双色）、
> 标记底色（固定圆 → 随文字生长的 pill）。木纹、网格、星位、棋子**一个字没动**，
> 复核结论记在 `PHASE_03.md` §2.1–2.3。

> **第二轮改了质感，没改结构**：木色、顺纹、厚度、坐标字族与字号、棋子的投影与高光、
> 悬停预览、深色主题的木色与线色。最后一手、胜利环、标记的形状与判据原样保留。

- 木色：`--c-board-a` → `--c-board-b` 线性渐变。浅色 `#eccd98 → #dcb67c`（榧木）；
  **深色 `#b9975f → #ac8750`（灯下的榧木，第四轮，所有者定）**：暗房里一盏灯照着的那张盘。
  第二、三轮是胡桃木 `#7a5a3a → #5d4329` 配浅色线，线比木头亮，整张盘像线框图；木头够亮，
  线就可以是深色的，黑子对盘面也从 3.25 / 2.23:1 到了 7.43 / 6.15:1。暗端不能再暗——
  坐标是深色小字，压在暗端再叠暗角要 4.5:1，现值 4.65。更早是近黑的 `#3b3129 → #2a231d`。
- 顺纹：十三条横贯盘面的三次曲线（`Board.tsx` 的 `GRAIN`），`--c-grain`，线宽 0.04–0.11 格。
  **画成路径、不用滤镜**：矢量缩放不失真，也不会让截图对照因为噪声种子而每次不同。
- 暗角：径向渐变，最深处 0.12（坐标字的对比度守卫按这个值核算）。
- 厚度与落影：`BoardStage` 外框上的 `--shadow-board`（§5.1），圆角 8px。
- 网格：`--c-grid`，线宽 0.032 格；外框 0.06 格。两套主题「跟随主题」时都是深色线；
  只有点选的胡桃是浅色线（`rgb(255 234 200 / 0.66)`，像嵌在木头里的铜丝）——对比度守卫见 §2.3。
- 星位：`--c-star`，半径 0.09 格，五个（四角 + 天元）
- 坐标字：`--c-coord`，正文字族、500 字重、等宽数字，字号见 §7.5.2，不透明（不要再压 `opacity`）
- 棋子：半径 0.44 格。**黑子是哑光的石**（宽而暗的亮部，高光只有淡淡一抹），
  **白子是贝**（通体亮，右下收一点暖灰）。投影与高光都是「中心实、边缘化开」的径向渐变
  （**不用 `filter: drop-shadow`**）；第二轮之前两者是硬边的实心形状。
- 悬停预览：与真棋子同一套渐变，不透明度 0.45
- 最后一手：**与所在棋子反色的小点**（黑子上用 `--c-stone-white-a`，
  白子上用 `--c-stone-black-b`），半径 **0.13 格**，带一次 260ms 脉冲。
  **Phase 03 改掉了原先那圈 `--c-danger` 红环**——理由不是口味：
  `danger` 是「认输 / 错误 / 判错」的颜色，而最后一手只是正常的落子；
  更要紧的是量——环的着墨 `2π×0.47×0.075 ≈ 0.22` 格²（一颗棋子的 36%），
  却是整块棋盘上**唯一带色相**的东西，30 手的局面里眼睛第一眼落在它身上。
  点少 76% 着墨，且两色棋子上都清楚（对比度 ≥ 3:1，探针判据 7 守）。
  尺寸下限：**最小支持棋盘 320px 下直径 ≥ 5px**。
- 胜利连线：`--c-accent`，透明度 0.5，画在棋子**下面**；出现时从第一子画到第五子（§1.4）
- 胜利环：**双色**——反色晕（宽 0.15 格）+ 强调色环（窄 0.075 格）盖在上面，
  半径 0.49 格。与焦点环同一套 recipe，理由也一样：单色环总有一种棋子会糊掉
  （实测 `--c-accent` 压在黑子上只有 **1.25:1**，压在白子上 5.32:1）。
  判据是**两者之中至少有一个**对所在棋子达到 3:1，由探针判据 7 守。
- 标记：压在棋子之上、命中区之下；三种色调 `accent` / `good` / `bad`。
  **颜色按盘面走，不借页面的强调色（第五轮）**：`--c-mark-accent / good / bad / fg`，挂在棋盘 SVG 的 `.board-ink` 上，
  每种盘面一套——亮的盘面（榧木、灯下榧木、青石）配深色徽标、白字，胡桃配浅色徽标、深字。
  原先徽标就是页面的强调色与对错色，补测时量出浅色榧木上对错两色只有 2.8–3.0:1，灯下榧木上 1.7–2.3:1。
  判据：徽标按 0.92 的不透明度混过木色之后，对木纹两端 ≥ 3:1，里面的字 ≥ 4.5:1（`lib/contrast.test.tsx`「盘上标记的徽标」逐个盘面守）。
  文字是正文字族的 600 字重等宽数字（第二轮，原为等宽族 700）；外沿一圈 0.04 格、42% 黑的细线，
  把徽标从中明度的木色里勾出来（三种底色对胡桃木亮端只有 2.1–2.8:1）。
  **多位数字用 `textLength` 压到估宽**（只收字距、不压字形）：系统字体在很小的标称字号下会自动
  加大字距，各家加得不一样——三位数编号每侧比估宽多出 0.059 格（Chrome）/ 0.122 格（Firefox），
  后者超过了 0.12 格的内边距。`e2e/review.spec.ts`「三位数的回放编号」量真实渲染，三个引擎都跑。
  **形状是「贴着标签生长的实心徽标」**：一个字是圆（半径 `radius`），
  两个字以上就是同高、圆角等于半径的 pill。
  硬约束（探针与 e2e 都守）：**pill 半宽 < 1 格**——相邻交叉点在 1 格外，
  半宽不到一格就永远盖不到相邻棋子的**中心**，被压住的子至少还看得出黑白。
  按当前字号，3 个汉字 1.74 格（半宽 0.87，安全），4 个汉字 2.24（半宽 1.12，破线）。
- 标记外沿的暗线（第六轮登记）：`Board.tsx` 的 `MARK_OUTLINE`，`stroke: rgb(0 0 0 / 0.42)`、线宽 0.04 格，
  画在徽标底色之外，圆牌与 pill 都有。它是**固定的黑色 42%**，不跟盘面配色走、没有对应令牌。
  这个值是第二轮评审时从 `0.3` / `0.03` 加粗加深来的（当时徽标还是页面的强调色与对错色，对胡桃木亮端只有 2.1–2.8:1，
  暗线是让它「认得出」的手段）；**第五轮徽标改按盘面配色后，对木纹已经 ≥ 3:1，这一圈不再是认得出的前提**，
  只剩「再勾一道边」：胡桃上的浅色徽标、青石上的深色徽标，边缘更利落。42% 是目视定的，**不参与任何对比度守卫**；
  徽标里的字对徽标底色 ≥ 4.5:1 才是判据（`lib/contrast.test.tsx`「盘上标记的徽标」）。要改它，先在四种盘面、两套主题下目视对照，不要为了某个数字去动。

#### 7.5.4 棋盘材质（第三轮，所有者定）

设置里的「棋盘」可以选：跟随主题（默认：浅色榧木、深色是灯下榧木——一组更暗的榧木色，不单独列成材质）、榧木、胡桃、青石。
**材质只换棋盘那一组变量**（`--c-board-a/b/edge/side`、`--c-grid`、`--c-star`、`--c-grain`、`--c-coord`），
页面的深浅主题照旧；落在 `<html>` 的 `data-board` 上，「跟随主题」时不带这个属性。

| 材质 | 盘面 | 线与坐标 | 说明 |
| --- | --- | --- | --- |
| 榧木 `kaya` | `#eccd98 → #dcb67c` | 深色 | 与浅色主题的棋盘逐字相同 |
| 胡桃 `walnut` | `#7a5a3a → #5d4329` | 浅色 | 第二、三轮是深色主题的默认；第四轮起只在点选时出现。黑子对它 3.25 / 2.23:1 |
| 青石 `slate` | `#a9bab6 → #90a49f` | 深色 | 唯一的冷色。黑子对它 8–10:1，白子 2.2–2.8:1（比榧木上的 1.5:1 好认） |

「木色是界面里唯一的暖色」（§1.3）在选了青石时不成立——那是用户自己的选择，不是默认。

守卫（`contrast.test.tsx`「棋盘材质」与「棋盘上的坐标字与网格线」）：每种材质的网格线 ≥ 3:1、
坐标字 ≥ 4.5:1；榧木那一块与 :root 的同名变量逐字相同，深色「跟随主题」的那一块自己带齐八个变量；
两套主题的焦点环压在三种盘面上都至少有一个 ≥ 3:1（材质与主题会交叉：浅色页面上的胡桃盘、深色页面上的榧木盘）。

**盘上的标记跟盘面走，不跟页面主题走（第四轮）。** 强调色与对错色各有两套：浅色主题那套是深色压在亮底上，
深色主题那套是亮色压在暗底上。盘面与页面不同边时（深色页面上的灯下榧木、榧木、青石；浅色页面上的胡桃），
`.board-ink`（`Board` 与 `MiniBoard` 的根节点）把 `--c-accent` / `--c-accent-fg` / `--c-danger` / `--c-good`
换成另一边的那一套——否则亮色的徽标压在亮木头上只有 1.1–1.5:1。换过去的值与主题令牌逐字相同，由守卫核对。

**只存本机。** 这一项与「落子前确认」存在 `settingsStore`（与另外三项同一份 localStorage），
但不属于 `PreferencesSnapshot`——那个类型是备份格式的一部分。完整备份不带它们，
恢复备份也不动它们；设置面板里写着这句话。

#### 7.5.5 缩略盘（第三轮）

`components/board/MiniBoard.tsx`：列表里指代「这一盘棋」的小图（棋谱库每行的终局、残局列表每题的题面）。
与 `Board` 是两回事——没有木纹、坐标、命中区与动效，一颗子是一个平涂的圆。

- **按棋子取景**：正方形，包住所有棋子再各留一路，至少七路，不出棋盘。整张十五路画进 56px 一颗子不到 4px；
  按棋子取景能放大到 5–7px。贴边的棋形让它贴边，边线本身是信息。
- 成五的一线是垫在棋子**下面**的一条色带（比棋子宽一圈）。压在棋子上的细线试过：强调色压在黑子上 1.25:1，等于没画。
- 白子描边加重（`rgb(48 34 12 / 0.8)`）：这么小的尺寸下没有描边就是木板上的一个洞。
- 纯装饰，`aria-hidden`：旁边的文字已经说了是哪一局。棋谱库桌面 56px、手机 48px；残局列表一律 48px。
- 成本（`yarn bench:render`，生产构建）：50 局一批，点「复盘」到最后一行出现 67 ms（含读库），
  缩略盘共 3,775 个元素。

#### 7.5.6 命中

- 整格铺满的正方形，`strokeWidth={0}`（不置 0 会向外多出半格，点正中会落到右下格）
- `touch-action: none` 锁死棋盘，页面其余部分照常滚动

移动端的现实：390px 视口下一格只有 **21.25px**，225 个目标都是 21×21。
物理上不可能满足 44px 建议值（一格 = 棋盘/16，390px 满幅也只有约 24px）。所以**不靠放大命中区**，
靠的是放大到整格的命中区（四角与四边中点由 `tablet.spec.ts` 实测）。触屏没有鼠标悬停预览，
按住棋盘可以瞄准（§7.5.8），也可以在设置中打开「落子前确认」（默认关闭，见 §7.5.7）。

#### 7.5.7 落子前确认（第三轮，所有者定：加，默认关）

设置里的「落子前确认」打开后（`Board` 的 `confirmMove`）：

- 点一个空点（或在它上面按回车 / 空格）只把预览子**放**在那里；再点同一点才落子。
- 点别的空点是把预览挪过去；Esc 取消（没有预览时 Esc 不拦，仍是弹窗与浏览器的）。
- 盘面一变（对方落子、悔棋）预览作废；轮不到自己时不显示。编辑模式不受影响。
- 预览子比悬停预览实（0.72 对 0.45），外面一圈「反色晕 + 强调色」的环。
- 读屏：那一格的名字变成「H8 空位，已选，再按一次落子」，另有一个常驻的 `role="status"` 念「已选 H8，再按一次落子」
  （焦点没动，光改名字多半不会重念）。播报区只在开关打开时渲染。
  对战页因此在开关打开时有**两个**播报区（另一个是 `BoardAnnouncer`）。「对局界面只有一个 live region」
  那条约定（`e2e/a11y.spec.ts`）量的是默认状态；两者说话的时刻不重叠——这一个在「选了还没落」时说，
  落下去的那一刻它清空，由 `BoardAnnouncer` 接着报这一手。
- 轮不到自己、关掉开关、进编辑模式时，预览连状态一起清掉，不会在棋盘重新可落子时原地复活。
- 对战、教学练习、残局题通用。

它是给手机准备的：390 宽的棋盘一格约 22px（低于 24px 的命中下限，棋盘是那条判据的例外），
这一步把「点偏」从「下错一手」降成「预览放错了地方」。默认关，现有的一点即落不变。

#### 7.5.8 按住瞄准（第九轮，触屏）

手机上一格只有 20–24px，手指盖住就看不见自己点在哪。按住棋盘进入瞄准，先看清再松手（`components/board/TouchAim.tsx`）。

- **进入**：按住 200ms，期间离按下点不超过 10px。没到时间就抬起是轻点，行为不变；没到时间就滑走是滑动，什么也不落。只认触屏与手写笔的主指针；鼠标照旧是悬停预览；编辑模式与只读棋盘不启用。
- **瞄准中**：十字线（`--c-mark-accent`，线宽 0.09 格，画在棋子之上）穿过手指下最近的交叉点；空点上画一颗与「落子前确认」同款的预览子，有子的点只有十字线。
- **放大镜**：直径 136px，边框 2px 带阴影，看目标周围 3.6 格，目标恒在正中。中心在手指上方 112px；顶上放不下（离视口上沿不足 8px）时贴上沿、横移 112px 到手指左右较空的一侧；左右夹在视口内 8px。这样它既不被指肚压住，也不出视口。
- **松手**：空点落子；有子的点、棋盘外什么也不做，拖回棋盘可以接着瞄。开着「落子前确认」时只放预览，**永远不算第二次确认**——按住是为了看清位置，不能顺手替人确认。
  盘上原来已有一颗预览子的话，瞄准时先藏起来，取消了再露出来：同一时刻只有一颗「将要下在这里」的子。
- 已经被别处用掉的一下不瞄准：点棋盘收起「?」浮层时，按多久都只是收起浮层。
- 瞄着的时候盘面变了（另一只手点了悔棋、重开），瞄的是旧盘面，这一下作废，松手什么也不落。
- 瞄准结束后浏览器补发的 `click` 会被吞掉；长按菜单在手指按着时拦下，刚瞄完松手之后来的（Windows 触屏）也拦下。
- 出现时淡入（`motion-aim-in`），消失直接没有。

### 7.6 图标语言

现状混用两套：顶栏用内联 SVG（品牌、主题），其余用文字符号（`←` `→` `›` `✓` `·`）。

**定一条规则**：功能性图标用内联 SVG（`currentColor` + `aria-hidden`），
**方向性符号**（`←` `›`）可以用文字，但必须与文字按钮的标签在同一个可访问名里；
`✓` 这类状态符号要么统一成 SVG，要么明确它是「排版符号」并只出现在文本流里。
不要出现「同一个含义两种画法」。

**回放那一排（第九轮）**：一排里只有「播放」是实心三角（播放时是两根实心竖条）；「上一步 / 下一步」是单线尖角，
「开局 / 终局」是尖角加一竖。原先五颗都是实心三角，播放和下一步要停下来认。

### 7.7 对战页外壳（第七轮）

状态条与终局的几处外壳细节。令牌与例外的登记见 §2.4，这里只记做法。

- **棋罐**（F16，`StoneJar`）：状态条两侧各一只，罐身是内联 SVG 的两条 path（窄口、鼓肚、圆底，浅底 `fill-surface-2`、1px 的 `stroke-muted` 轮廓），罐盖上放一颗 10px 的 `StoneDot`。
  20px 高、18px 宽，`aria-hidden`——执黑还是执白由旁边的文字说（「你 · 黑」）。
- **行动方**（F16）：名字与难度变 `text-accent`，这一侧底下一道 2px 的 `border-accent`；非行动方是 `text-muted` 与**透明的**同宽细线，轮换时两侧占位一样、状态条不抖。
  不再铺 `bg-accent-soft` 的胶囊色块，也不用 `surface-2`（§2.2：它在两套主题里一张下沉一张浮起，表达不了「当前」）。高 = 罐 20 + `py-0.5` 4 + 细线 2 = 26px，不超过药丸的 30px。
- **状态条横向间隙 4px**（`gap-x-1`，原先 `gap-x-3` = 12px）：右端多了 28px 的「?」，360 宽、三位数手数时一行刚好放得下，
  间隙再宽就折成两行、状态条从 30px 变 62px。放得下时 `justify-between` 把富余的宽度分给间隙，所以宽屏的样子不变（`e2e/refresh7-layout.spec.ts` 量法）。
  320 宽加三位数手数仍会折行，登记为设计行为（`KNOWN_ISSUES.md` L-18）。
- **「?」规则与快捷键**（F8，D4，`RulesHelp`）：状态条最右端、「N 手」之后，用现成的 `InfoButton`（28px 圆键）。点开的浮层是 `bg-raised` 底、`text-muted` 字、`text-sm`、`border-border`、`shadow-panel` 的小卡片
  （`absolute top-full right-0 z-20`，宽 `min(20rem, 状态条宽)`），内容是规则一句、棋盘上的键位、一颗「去教学」（`secondary`）。
  以整条状态条定位，不跟着「?」折到下一行的左端。
  **绝对定位**：状态条的高度是棋盘尺寸预算的一部分，展开不能把它撑高。收起：点在外面（随后那一下 click 被捕获阶段吞掉，所以点在棋盘上收起它时不会同时落子，按久一点也不会进入瞄准；等不到 click 时 1 秒后自己撤掉）、
  焦点离开按钮与浮层、按 `Esc`（焦点还给「?」键）。
  触屏命中区：键本身 28px，用 `::after` 各向外扩 8px 到 44px（`inset` 写 9px，要多退掉 1px 的边框，同 §7.1）。
  **但它贴在吸顶顶栏的下沿**，上沿的那 8px 被顶栏盖住时，实际可点的高度约 40px——如实登记（`KNOWN_ISSUES.md` L-19）。
- **终局药丸**（F19）：`result` 色调不再是近黑实心（`bg-fg text-bg`，全页最重的一块），改成 `border-border bg-surface-2 font-title font-semibold text-fg`——
  浅底加标题字体，与终局弹窗里的结论同一副声音。标题字体比无衬线宽，所以 **< 640 时收到 `text-xs leading-5`**（12px，行高仍 20px、药丸高度不变），
  否则 360 宽的双人认输结论会把状态条挤成两行。
- **「本局」**（F15，`MatchIntro`）：空盘时右栏最上面的面板，14px：对手、执子、这一档难度的一句话（`DIFFICULTY_FEEL`，与设置同源、只读），
  首访时再加规则一句与「去教学」。落下第一手后消失。
- **终局后的复盘键**（F2，D5）：工具栏「求提示」那一格换成「复盘这一局」，同一个 `Button` 节点换用途；输给 AI 时 `primary`，其余 `secondary`；存档中禁用。窄屏（< 640）只写「复盘」，可访问名仍是完整的。
- **快捷键标注**（F9）：`aria-keyshortcuts="H U"` 在**棋盘的 `grid` 上**（只有对战页接了 `onShortcut`，才有）。「悔棋」「求提示」两颗键只有 `title`（「悔棋（棋盘上按 U）」「求提示（棋盘上按 H）」），
  **终局后没有**——棋盘不再接键。`aria-keyshortcuts` 说的是「焦点在这颗键上时按它」，而这两个键要焦点在棋盘上才生效，所以不挂在按钮上。

## Do's and Don'ts

### 8.1 Do

- **Do** 让木色保持为界面里唯一的暖色：新增的中性色一律偏青（参照 `bg` #eef0eb / `bg-dark` #0e1211），不要落进与棋盘同一个米色家族。
- **Do** 写组件时按 §2.2 的语义映射选令牌（`bg-surface`、`text-muted`），主题差异放在 `src/index.css` 的令牌里，不在组件里写 `dark:`。
- **Do** 改任何颜色令牌之前先跑 `src/lib/contrast.test.tsx`；令牌块里的颜色保持单行十六进制，守卫按行读它们。
- **Do** 保证一屏最多一颗 `primary` 按钮；「选中」用 `aria-pressed` 的选中态，不用 `primary`。
- **Do** 数字、坐标、手数用正文字族加 `tabular-nums`。
- **Do** 间距只取 4 / 8 / 12 / 16 / 24 / 32；圆角只取 6 / 8 / 12 / 16 与全圆。
- **Do** 新动效进 `prefers-reduced-motion` 的统一降级名单，并且只在回应用户操作或标出关键时刻时播。
- **Do** 改了棋盘、命中区或响应式布局，补一条 Playwright 用例并在真实浏览器里复核（棋盘 ≥ 320px 且为正方形）。

### 8.2 Don't

- **Don't** 让 `font-mono` 回来；数字与坐标不用代码等宽体。
- **Don't** 把 `font-title`（宋体）用到字标、一级标题、终局结论以外的地方；新增用它显示的文字要过缺字守卫（`src/lib/title-font.test.ts`）。
- **Don't** 在阅读性文字上用 11px；`text-micro` 全站只给品牌副标题。
- **Don't** 加第三级阴影，也不要玻璃拟态、纯黑高对比、装饰性渐变（木纹除外）或持续循环的动画。
- **Don't** 为了让面板更宽而缩小棋盘，也不要放大棋盘的命中区（§7.5.6）。
- **Don't** 用 `p-3.5`、`px-2.5`、`gap-1.5` 这类不在 4px 栅格上的值；2px 只许出现在徽标内部。
- **Don't** 让状态只靠颜色区分：对 / 错、选中 / 未选中都要同时有文字、字重、描边或图形差异。

### 8.3 自检清单（每个 Phase 收尾时跑）

```bash
yarn lint && yarn typecheck && yarn test && yarn build && yarn e2e && yarn e2e:prod
yarn ui:probe --out after-phaseNN     # 与 screenshots/before/ 逐张对照
```

`e2e/layout.spec.ts`（`playwright test e2e/layout.spec.ts --list` 当前 **75 条**，
循环里的每一档各算一条）把下面几条变成了可断言的：
棋盘 ≥320px 且是正方形（六档宽度、三个页面）、**宽度 ≥1024 且高度 ≥900** 时
棋盘 ≥620px（620 只在 `height: 900` 下断言；低高度窗口受高度约束，1024×768
实测 597px）、
页面标题不被压成竖排、滚动后顶栏不位移、顶栏高度跨页面不跳、
导航在 390 下右侧不留空档、文字放大到 200% 不横向溢出。

（`yarn ui:probe` 不带 `--out` 会被拒绝执行——它默认写 `before/`，
而那会把基线覆盖掉。真要重拍基线得显式加 `--force`。）

外加**七条量化判据**。**判据由探针自己判定并在不合格时退出码非 0**
（`bench/ui.probe.mjs` 的 `checkCriteria`）——此前它们只是「量得到」，
而一个永远不会红的判据等于没有判据（F-UI-01 就是这么活下来的）：

1. **`contrastViolations` 全为 0**。
2. **`board` 的宽高在任何状态、任何视口下都 ≥ 320px**
   （Phase 01 之前：教学 / 残局 / 复盘的棋盘长期是 169–409px，命中区最小 11×11）。
3. **`boardRatioOfViewport` 在任何 ≥1024 的视口下不低于 35%**。
4. **`document.horizontalOverflow` 全为 `false`**。
5. **`smallTargets` 里 `under24` 只允许剩下棋盘交叉点**（`rect[intersection-*]`），其余为 0。
   为什么给棋盘开这个口子：一格 = 棋盘/16，390 px 屏幕上即使满幅也只有约 24 px，
   **棋盘永远达不到 24 px 这条线**——而本规范又明令不许放大命中区（§7.5.6）。
   一条永远红的判据等于没有判据，还会训练人忽略红灯（F-UI-01 就是这么活下来的）。
   棋盘那条安全由判据 2 与 3 单独守。

**Phase 03 补的两条**（此前棋盘上有两样东西**完全没有守卫**——
探针的对比度循环对 SVG 直接 `continue`，理由是「底色是木纹渐变，量不了」；
跳过坐标标签是对的，但它把最后一手标记与标记文字也一起跳掉了）：

6. **`gridLine.devicePx ≥ 0.5`**。任务书 §二 点名「避免在高分辨率屏幕上出现明显的线条模糊」。
   「模糊」是主观的，「设备像素宽度」不是：描边是用户单位，1 单位 = 棋盘/16，
   再乘 DPR 才是真实设备像素。低于 0.5 会碎成不连续的灰点——那才叫明显模糊。
   **分数宽度引起的抗锯齿不判**，那是 SVG 的正常渲染。
7. **最后一手点对所在棋子 ≥ 3:1 且最小棋盘下直径 ≥ 5px；标记文字对标记底色 ≥ 4.5:1；
   胜利环的晕与主环**至少一个**对所在棋子 ≥ 3:1；终局时**没有一颗获胜子被弹窗盖住**。**
   这一条**只在量到元素时才判**，所以配了**两条**「全量不到就红」的自检：
   一条看**令牌**通路（`stones`），一条看**元素**通路（`lastMoveDot`）。
   两条都要有——只看令牌的话，元素选择器写错时它照样绿
   （第一版就是这样：令牌读成了 null，74 行全是空的，探针报的是「全部通过」）。

**三档标记的颜色差异用 ΔE 判，不用色相距离。** 初稿用色相距离，得出
「accent 与 good 只差 33.5°」——**那个结论是尺子选错导致的**：色相只是三轴里的一轴，
单独拎出来会漏掉明度与饱和度。换成 CIE76 的 ΔE 之后实测 28.6（浅）/ 27.4（深），
远在「明显可分」（>10）之上。**改的是尺子，不是颜色**——§2.1 的「令牌一个都不改」不必破例。

**棋子对木色的对比度只记录、不设阈值。** 不是偷懒：
黑子边缘 vs 深色木纹实测 **≈1.0:1**、白子高光 vs 浅色木纹 **≈1.45:1**，
而两者在截图里都清清楚楚——可辨性来自高光与明暗过渡表达的形状，不是边界的亮度差。
拿亮度当门禁会逼着人给棋子加白边，那是**为过判据而改设计**。
这一项改为「量测记录 + 逐格截图复核表」（见 `PHASE_03.md` §2.3）。

Phase 05 起再加一条：`reducedMotion.stillAnimating` 为空数组。
