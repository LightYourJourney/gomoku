import type { CSSProperties, ReactNode } from 'react'
import { ProgressPersistBanner } from '../../components/ProgressPersistBanner'
import { preventRepeatedEnter } from '../../components/ui/preventRepeatedEnter'
import { useFocusHandoff } from '../../components/ui/useFocusHandoff'
import { cx } from '../../lib/cx'
import { THEME_LABELS, THEME_PREFERENCES } from '../../lib/theme'
import type { Page } from '../../lib/routes'
import { useLearnStore } from '../../store/learnStore'
import { useNavigationStore } from '../../store/navigationStore'
import { useSettingsStore } from '../../store/settingsStore'
import { useGameStore } from '../../store/useGameStore'
import {
  PREFS_FAILED_TEXT,
  SESSION_SAVE_FAILED_TEXT,
  sessionRestoreFailedText,
  useProgressFailedNotice,
} from './notices'

/**
 * 品牌标记。
 *
 * 画成内联 SVG，不是几个 `<div>`：**用 div 时那五颗子会溢出底板**——
 * 32px 的底板里塞了 47px 宽的一排圆点，第 4、5 颗压到了「Gomoku Lab」上面
 * （Phase 01 实测：底板 `x=24..56`，圆点一直排到 `x=71`）。
 * SVG 有坐标系，尺寸只有一个来源，不可能再画出去。
 *
 * 五颗子是黑白黑白黑的排列——「连成五个」就是这项运动的胜负判据。
 *
 * 配色**写死，不跟随主题**。它不是界面的一部分，是标识：自带底板、自定对比度，
 * 深浅两套下必须是同一个东西。用主题令牌的后果放大实测过——那时暗色的木纹令牌是近黑的
 * `#3b3129`，黑子 `#0b0b0d` 压上去直接消失，整个标记只剩两枚白子悬在空处
 * （深色主题的棋盘换过两次木色，但标识不随主题翻转这一条不变）。
 * 取值就是浅色主题的木纹与棋子色：与棋盘同一套观感，只是不随主题翻转。
 * 与 `AppErrorBoundary` 写死颜色是同一种取舍——**自己画底，就不能再继承**。
 */
const BRAND = {
  woodA: '#eccd98',
  woodB: '#dcb67c',
  grid: 'rgb(72 47 18 / 0.45)',
  black: '#0b0b0d',
  white: '#ffffff',
} as const

/** `withNav`：顶栏里有主导航。手机横屏右列太窄时只有这种情况收起图形（分享预览没有导航，图形留着）。 */
function BrandMark({ withNav }: { readonly withNav: boolean }) {
  const stones = [
    { x: 4, dark: true },
    { x: 9, dark: true },
    { x: 14, dark: false },
    { x: 19, dark: false },
    { x: 24, dark: true },
  ] as const

  return (
    // 手机横屏时外层不成盒：图形收起后不在顶栏里白占一个 `gap-x-3`
    <div className="flex items-center gap-3 phone-landscape:contents">
      <div
        aria-hidden="true"
        className={cx(
          'grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-xl shadow-sm',
          withNav && 'phone-landscape:@max-[20.5rem]:hidden',
        )}
        style={{ background: `linear-gradient(135deg, ${BRAND.woodA}, ${BRAND.woodB})` }}
      >
        <svg viewBox="0 0 28 28" className="h-7 w-7">
          <g stroke={BRAND.grid} strokeWidth="0.6">
            <line x1="4" y1="4" x2="24" y2="4" />
            <line x1="4" y1="24" x2="24" y2="24" />
            <line x1="4" y1="4" x2="4" y2="24" />
            <line x1="24" y1="4" x2="24" y2="24" />
          </g>
          {stones.map((stone) => (
            <circle
              key={stone.x}
              cx={stone.x}
              cy="14"
              r="2.2"
              fill={stone.dark ? BRAND.black : BRAND.white}
              // 白子压在木色上会糊掉，给它一圈极淡的描边
              stroke={stone.dark ? 'none' : 'rgb(0 0 0 / 0.22)'}
              strokeWidth="0.5"
            />
          ))}
        </svg>
      </div>
      {/*
        窄屏只留标记，字标收起来（`sm` 起再出现）：字标占着第一行时，四项导航只能另起一行，
        顶栏因此有 112px 高。收起字标后品牌、导航、主题按钮排进一行，把 52px 还给内容。
        用 `sr-only` 而不是 `hidden`：标记本身是 `aria-hidden` 的装饰，字标再整个拿掉的话，
        读屏用户在窄屏上就听不到这是哪个应用了。
        手机横屏（顶栏在棋盘右边那一列）同样只给读屏。
      */}
      {/*
        `sm:w-24`：字标定宽（宋体下这行字 90px 上下，系统字体下略窄）。标题字体是后到的（`font-display: swap`），它到之前这行字用的是系统字体，
        宽度差几个像素——不定宽的话，字体一到，右边的四项导航会跟着挪一下。
      */}
      <div className="sr-only leading-tight sm:not-sr-only sm:w-24 phone-landscape:sr-only">
        <div data-title-font className="font-title text-[0.9375rem] font-semibold whitespace-nowrap text-fg">
          Gomoku Lab
        </div>
        {/* 全站唯一的 11px —— 它是标识的一部分，不是要读的句子 */}
        <div className="text-micro text-faint">五子棋实验室</div>
      </div>
    </div>
  )
}

function ThemeToggle() {
  const theme = useSettingsStore((state) => state.theme)
  const setTheme = useSettingsStore((state) => state.setTheme)
  // 写 localStorage 失败（配额满、存储被禁用）：这颗按钮在每一页都能点，失败也得在这里说出来。
  const saveFailed = useSettingsStore((state) => state.persistFailed)

  const index = THEME_PREFERENCES.indexOf(theme)
  const next = THEME_PREFERENCES[(index + 1) % THEME_PREFERENCES.length]
  const failNote = saveFailed ? '。设置没能保存到浏览器，刷新后会恢复原样' : ''
  // 图标画的是**当前**偏好（浅色＝太阳、深色＝月亮、跟随系统＝半圆），名字再把当前与下一个都说出来：
  // 只有一个固定图标时看不出现在是哪一种，点一下才知道（F21）
  const label = `主题：当前${THEME_LABELS[theme]}，点按切换到${THEME_LABELS[next]}${failNote}`

  return (
    <button
      type="button"
      onClick={() => setTheme(next)}
      // 按住回车只切一档：原生按钮每个重复的 keydown 都再点一次，整页会按键盘重复速率在深浅之间闪
      onKeyDown={preventRepeatedEnter}
      title={label}
      aria-label={label}
      className="relative grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-border bg-raised text-muted shadow-panel transition pointer-coarse:after:absolute pointer-coarse:after:-inset-[5px] pointer-coarse:after:content-[''] hover:border-border-strong hover:text-fg active:brightness-95"
    >
      <svg
        viewBox="0 0 24 24"
        className="h-4 w-4"
        aria-hidden="true"
        data-theme-icon={theme === 'dark' ? 'moon' : theme === 'light' ? 'sun' : 'half'}
      >
        {theme === 'dark' ? (
          <path
            d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
        ) : theme === 'light' ? (
          <>
            <circle cx="12" cy="12" r="4.2" fill="none" stroke="currentColor" strokeWidth="1.8" />
            <path
              d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </>
        ) : (
          <>
            <circle cx="12" cy="12" r="7" fill="none" stroke="currentColor" strokeWidth="1.8" />
            <path d="M12 5v14" stroke="currentColor" strokeWidth="1.8" />
            <path d="M12 5a7 7 0 0 1 0 14Z" fill="currentColor" />
          </>
        )}
      </svg>
    </button>
  )
}

const NAV_LABELS: Record<Page, string> = {
  battle: '对战',
  learn: '教学',
  puzzles: '残局',
  review: '复盘',
}

const NAV_ORDER: readonly Page[] = ['battle', 'learn', 'puzzles', 'review']

/**
 * 顶层导航。四个页面共用同一个顶栏，切换时只换中间那块内容。
 *
 * 选中项用 `text-accent` 而不只是加一点底色：规范里 `accent` 的语义就是
 * 「主要操作与**当前所在位置**」，而「我在哪一页」值得用最强的那个信号。
 * 底色仍然留着——只改文字色的话，深浅两套主题里的对比强度不一样。
 */
function AppNav() {
  const view = useNavigationStore((state) => state.route.page)
  const enterPage = useNavigationStore((state) => state.enterPage)

  return (
    <nav
      aria-label="主导航"
      // 窄屏铺成等宽四列、占满这一行剩下的宽度；sm 以上收成贴着文字的一排。
      // 两档都是等宽栅格（sm 以上列宽取最宽的那一项，四项都是两个字，与贴着文字排一样宽）：
      // 当前页的底块靠「第几列」定位，各列必须等宽。
      // 没有底槽：带槽的一排是「分段控件」的长相（一组互斥的设置），导航不是设置。
      className="relative grid grid-cols-4 gap-1 sm:w-max phone-landscape:w-auto"
      style={{ '--thumb-cols': NAV_ORDER.length, '--thumb-col': NAV_ORDER.indexOf(view) } as CSSProperties}
    >
      {/*
        当前页的底块，换页时滑过去。当前页由 `aria-current` 表达，底块与文字变色是给眼睛看的。样式见 `index.css` 的「选中块」。
        深色下加一道 60% 强调色的内描边（第五轮，补完第四轮的 D2）：深色的浅底对顶栏只有 1.29:1，
        选中靠的只剩文字颜色；描边对顶栏 3.9:1（`lib/contrast.test.tsx`「深色下选中的导航项」守着）。
        **描边两处都要有**：底块上那道只在滑动途中看得见——停下来之后选中的按钮自己带不透明的底色，
        整块盖在底块上面（见 `index.css`「选中块」）；所以选中的按钮自己也带一道，跟底色一样晚一个滑动时长才显。
      */}
      {NAV_ORDER.includes(view) && (
        <span
          aria-hidden="true"
          data-testid="nav-thumb"
          className="slide-thumb rounded-md bg-accent-soft dark:ring-1 dark:ring-accent/60 dark:ring-inset"
        />
      )}
      {NAV_ORDER.map((entry) => (
        <button
          key={entry}
          type="button"
          onClick={() => enterPage(entry)}
          aria-current={view === entry ? 'page' : undefined}
          className={cx(
            // 窄屏左右内边距收到 8px：360 宽时每列只有 55px，两个字加 12px 的内边距放不下
            'slide-option min-h-8 rounded-md px-2 py-2 text-sm font-medium whitespace-nowrap sm:px-3 phone-landscape:px-1',
            // 触屏点击区上下各扩 4px（36 → 44px），落在顶栏自己的 12px 内边距里（`slide-option` 已经是 relative）
            "pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-1 pointer-coarse:after:content-['']",
            /*
             * 选中项用**强调色的浅底**，不是「浮起的白底」。
             *
             * 白底那版在浅色下没问题，到深色就反了：令牌的层级在深色里是
             * `surface`(深) → `surface-2`(浅)，于是「浮起」变成「凹陷」。
             * `accent-soft` + `accent` 两套主题里都是「往前一步」，
             * 而且这一对颜色在 `lib/contrast.test.tsx` 的配对表里，
             * 两套主题的对比度都是守着的。
             */
            view === entry
              ? 'bg-accent-soft text-accent dark:ring-1 dark:ring-accent/60 dark:ring-inset'
              : 'text-muted hover:bg-surface-2 hover:text-fg active:brightness-95',
          )}
        >
          {NAV_LABELS[entry]}
        </button>
      ))}
    </nav>
  )
}

export interface AppHeaderProps {
  /** 右侧额外内容，例如对战页的局面状态。 */
  readonly children?: ReactNode
  /** 分享预览等独立页面隐藏四个模块导航；品牌与主题切换保留。 */
  readonly showNav?: boolean
}

/**
 * 两条全站提示共用的外观：圆角底色条，放在顶栏里。窄屏上下留白，宽屏去掉上下留白——
 * 顶栏那一行的内容高只有 36px，两行 12px 字（32px）刚好放下。
 * `ProgressPersistBanner`（在 `components/`，不能反向 import 本文件）手写了同一串，改这里要一起改。
 */
const NOTICE_CLASS = 'rounded-lg bg-danger-soft px-3 py-2 text-xs text-danger wide-layout:py-0'
/** 对局存档的两条沿用原先的警示色（它们说的是「这一局」，不是全站设置坏了）。 */
const SESSION_NOTICE_CLASS = 'rounded-lg bg-warn-soft px-3 py-2 text-xs text-warn wide-layout:py-0'

/**
 * 对局存档的一条提示（上次对局没能恢复 / 当前对局没能自动保存）。原先在对战页棋盘列里、自带
 * `role="alert"`：每回一次对战页重念一遍，768×500 这类两栏窗口里还把棋盘挤到 301（§7.5.1 要求 ≥320）。
 * 所有者裁定 30：挪进顶栏的提示区，读屏播报交给 `NoticeAnnouncer`（2026-12-01 第六次审查）。
 */
function SessionNoticeBar({ testId, text, clamp }: { readonly testId: string; readonly text: string; readonly clamp: boolean }) {
  return (
    <p
      data-testid={testId}
      title={clamp ? text : undefined}
      className={cx(SESSION_NOTICE_CLASS, clamp ? 'wide-layout:line-clamp-1' : 'wide-layout:line-clamp-2')}
    >
      {text}
    </p>
  )
}

/**
 * 偏好写入失败的全站提示条（用户裁定）。顶栏是每一页共用的那一份，所以它长在顶栏里（见 `HeaderNotices`），
 * 哪一页点的主题按钮都看得见；写入恢复（`persistFailed` 变回 false）就消失。
 *
 * 它只管**看得见**：读屏播报由 `App` 里的 `NoticeAnnouncer` 负责（只在失败时渲染 `role="status"`）。
 * 顶栏原先随每页重建，这一条若自带 live region，换一页就把同一句再念一遍（2026-12-01 审查）；
 * 现在顶栏只建一份，但播报仍统一交给 `NoticeAnnouncer`，这里不自带。
 * 部分读屏可能不播报 live region 第一次出现；所以主题按钮的可访问名里**保留**同一句失败说明，
 * 按下按钮的键盘 / 读屏用户在原地就能听到。
 */
function PrefsSaveFailedBar({ clamp }: { readonly clamp: boolean }) {
  const failed = useSettingsStore((state) => state.persistFailed)
  if (!failed) return null
  return (
    <p
      data-testid="prefs-save-failed"
      // 两条同时出现时宽屏只留一行，被截掉的部分靠悬停看全文（DOM 里文字始终是全文）
      title={clamp ? PREFS_FAILED_TEXT : undefined}
      className={cx(NOTICE_CLASS, clamp ? 'wide-layout:line-clamp-1' : 'wide-layout:line-clamp-2')}
    >
      {PREFS_FAILED_TEXT}
    </p>
  )
}

/**
 * 全站提示条的容器：偏好写入失败、学习进度保存失败、对局存档的两条都住在这里，而且**住在 `<header>` 里**。
 *
 * - **窄屏**：`order-last w-full`，在顶栏里另起一整行（导航之下），随顶栏一起吸顶——
 *   与此前「顶栏下方的一条」同样占文档流、同样看得见。
 * - **宽屏（`wide-layout`）**：落进顶栏那一行的空闲处（品牌 / 导航之后、主题按钮之前），
 *   最多两行字，**不增加顶栏高度**。两栏且高度刚过 500 的窗口（768×500 / 900×500）里，
 *   33px 的提示条挤进文档流会把棋盘从 329 压到 296，违反 `DESIGN.md` §7.5.1 的 320。
 *
 * 为什么不是「悬在顶栏下沿盖住内容」：试过。教学 / 残局页顶栏下面就是页面工具栏，
 * 「上一步 / 下一步」在右侧，被提示条（尤其是它的「重试」）盖住后实测点不到——
 * 而存储坏掉时提示条会一直在，那两颗按钮就一直点不到。落在顶栏空闲处则谁也不盖。
 *
 * 多条同时出现时各只留一行（`clamp`），否则顶栏会被撑高、棋盘又被压。只是 localStorage 坏了时
 * 偏好与对局存档两条同时出现，顶栏不变高；localStorage 与 IndexedDB 同时坏掉时再加上学习进度那条
 * （带「重试」），三条叠起来宽屏顶栏 69 → 91px、768×500 棋盘 329 → 307（`KNOWN_ISSUES.md` L-7 登记）。
 * 没有提示时整个容器不渲染：空的 flex 项在换行布局里也会多占一行 `gap-y`。
 */
function HeaderNotices() {
  const handoff = useFocusHandoff()
  const prefsFailed = useSettingsStore((state) => state.persistFailed)
  const persistState = useLearnStore((state) => state.persistState)
  const retryPersist = useLearnStore((state) => state.retryPersist)
  // 失败之后的那次写（重试）进行中提示条留着，写成功才收（见 `useProgressFailedNotice`）。
  const progressFailed = useProgressFailedNotice()
  const sessionError = useGameStore((state) => state.sessionError)
  const sessionSaveFailed = useGameStore((state) => state.sessionSaveFailed)
  const count = [prefsFailed, progressFailed, sessionError !== null, sessionSaveFailed].filter(Boolean).length
  if (count === 0) return null
  const clamp = count > 1
  return (
    <div
      data-testid="header-notices"
      className="order-last flex w-full flex-col gap-1 wide-layout:order-none wide-layout:w-auto wide-layout:min-w-0 wide-layout:flex-1"
    >
      <PrefsSaveFailedBar clamp={clamp} />
      <ProgressPersistBanner
        failed={progressFailed}
        retrying={persistState === 'retrying'}
        onRetry={(source) => {
          // 重试成功提示条就卸载：焦点交给正文 <main>，与换页时同一个落点（PageShell / BattleScreen）。
          if (source !== undefined) handoff(source, () => document.querySelector<HTMLElement>('main'))
          retryPersist()
        }}
        clamp={clamp}
      />
      {sessionError !== null && (
        <SessionNoticeBar testId="session-restore-error" text={sessionRestoreFailedText(sessionError)} clamp={clamp} />
      )}
      {sessionSaveFailed && <SessionNoticeBar testId="session-save-error" text={SESSION_SAVE_FAILED_TEXT} clamp={clamp} />}
    </div>
  )
}

/**
 * 应用顶栏。由 `App` 渲染一份，放在页面切换之上、换页不重建
 * （导航里当前页的底块因此是同一个节点，才滑得动；曾经每个页面各带一份，整条被换掉）。
 *
 * `sticky` 是为了**统一的滚动策略**：此前教学 / 残局的列表页把顶栏放在滚动容器
 * **里面**，一滚导航就没了；复盘页放在外面，永远都在。同一件事两种行为，
 * 用户在页面之间切换时会以为界面坏了。`min-h` 则保证换行与否都不跳高度。
 */
export function AppHeader({ children, showNav = true }: AppHeaderProps) {
  return (
    /*
     * 顶栏与失败提示条**共用一个 sticky 容器**。提示条原先只是 sticky 顶栏之后的
     * 静态兄弟节点：页面滚下去后它跟着内容走（390×844 实测 barTop=-391），
     * 用户在滚动后点主题按钮看不到任何反馈。容器吸顶，两者一起停在视口顶部。
     *
     * 容器高度只能由内容决定：窄屏顶栏会换行，`min-h-15` 不是固定高度，
     * 写死任何 px 都会在某一档把提示条裁掉。
     * 学习进度的提示条原先由 `App` 渲染在各页面之前、同样是静态节点，窄屏一滚就走了
     * （390×844 滚动 500 后 top=-500），现在也住在这里。
     * 宽屏下提示落进顶栏那一行的空闲处、不增加顶栏高度（见 `HeaderNotices`）。
     */
    <div data-sticky-header="" className="sticky top-0 z-20 shrink-0">
      {/* `@container`：导航的排法要按这条顶栏的宽度（rem）来定，见下面导航那一段 */}
      <header className="@container flex min-h-15 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-surface px-4 py-3 lg:px-6">
        <BrandMark withNav={showNav} />
        {/*
          导航紧跟在品牌后面。窄屏有两种排法，由**顶栏按当前字号算有多宽**决定（容器查询，单位是 rem）：

          - 够宽（内容区 ≥ 20.5rem，即常规字号下的 360px 视口）：与品牌标记、主题按钮**同一行**，
            吃掉中间剩下的宽度；
          - 不够宽：`order-last w-full`，另起一行铺满——品牌与主题按钮留在第一行。

          用容器查询而不是媒体查询，是因为要分辨的是「文字放大了」：媒体查询里的 rem 按浏览器
          默认字号算，页面把根字号放大到 200% 它看不见；容器查询里的 rem 按真实的根字号算，
          390px 的手机在 200% 文字下只有 11rem 多，自动退回两行。
          只靠 `flex-wrap` 自己折行不行：四列是 `minmax(0,1fr)`，最小宽度是 0，要么永远不折
          （标签叠在一起），要么折下去之后主题按钮被挤到第三行（两轮评审各指出一半）。

          **这几条全部只在窄屏生效（都带 max-sm 前缀），sm 起导航不依赖任何容器查询**，就是贴着文字的一排。
          两个原因：其一，生成的 CSS 里断点规则排在容器规则前面，「容器查询里拉伸、再用 sm 关掉」关不掉；
          其二是 Firefox 上量出来的——宽屏若也走「先两行、容器查询命中后并成一行」，顶栏变矮之后
          棋盘的 `100cqh` 不跟着重算，棋盘比该有的小 44px（768×500 下 293px，低于 320 的底线；
          `e2e:browsers:full` 的六条布局用例当场红）。窄屏的棋盘高度是定死的，不受顶栏影响。

          手机横屏（`phone-landscape`）时顶栏只有右列那么宽，不论视口是否过了 sm 都用窄屏的排法：默认导航另起一行，
          内容区够 15rem 就同一行。这一档棋盘固定在左、边长只看视口，顶栏高矮不影响它。
        */}
        {showNav && (
          <div className="max-sm:order-last max-sm:w-full max-sm:@min-[20.5rem]:order-none max-sm:@min-[20.5rem]:w-auto max-sm:@min-[20.5rem]:grow sm:ml-1 phone-landscape:order-last phone-landscape:ml-0 phone-landscape:w-full phone-landscape:@min-[15rem]:order-none phone-landscape:@min-[15rem]:w-auto phone-landscape:@min-[15rem]:grow">
            <AppNav />
          </div>
        )}
        <HeaderNotices />
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {children}
          <ThemeToggle />
        </div>
      </header>
    </div>
  )
}
