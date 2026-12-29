import { Suspense, useEffect, useRef, useState } from 'react'
import { BattleScreen } from './features/battle/BattleScreen'
import { LearnScreen, PuzzleScreen, ReviewScreen, SharePreview } from './features/shell/pages'
import { PageBoundary, PageLoading } from './features/shell/PageBoundary'
import { AppHeader } from './features/shell/AppHeader'
import { NoticeAnnouncer } from './features/shell/NoticeAnnouncer'
import { indexedDbPositions } from './persist/positions'
import { appEngine, appGameRecords, resumeAfterSharePreview, useGameStore } from './store/useGameStore'
import { useLearnStore } from './store/learnStore'
import { useNavigationStore } from './store/navigationStore'
import { useBoardMaterialEffect, useThemeEffect } from './store/settingsStore'
import { useFlushOnHide } from './lib/useFlushOnHide'
import { shouldResumeAiAfterHashChange } from './features/sharing/hash'
import { shareTokenFromHash } from './sharing/token'

function currentShareToken(): string | null {
  return shareTokenFromHash(window.location.hash)
}

/** 四个模块页与分享预览共用同一套根容器：安全区、滚动模式只在这里改。手机横屏时左侧留给固定的棋盘（见 `BoardStage`）。 */
const ROOT_CLASS =
  'flex min-h-dvh flex-col bg-bg pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] pt-[env(safe-area-inset-top)] text-fg wide-layout:h-dvh wide-layout:overflow-hidden phone-landscape:pl-[calc(env(safe-area-inset-left)+var(--landscape-board)+24px)]'

export default function App() {
  useThemeEffect()
  useBoardMaterialEffect()
  const [shareToken, setShareToken] = useState<string | null>(currentShareToken)

  useEffect(() => {
    const handleHashChange = () => {
      const next = currentShareToken()
      if (shouldResumeAiAfterHashChange(shareToken, next)) resumeAfterSharePreview()
      else if (next !== null) useGameStore.getState().suspendAi()
      setShareToken(next)
    }
    // 两个事件都听：hash 变了却不来 hashchange 的情形是有的（WebKit 的同文档跳转若在它等导航策略时
    // 被 replaceState 换过路径，只派发 popstate）。同一次跳转两个都来时第二次是空操作。
    const events = ['hashchange', 'popstate'] as const
    for (const type of events) window.addEventListener(type, handleHashChange)
    return () => {
      for (const type of events) window.removeEventListener(type, handleHashChange)
    }
  }, [shareToken])

  function exitShare(): void {
    window.history.replaceState(
      null,
      '',
      `${window.location.pathname}${window.location.search}`,
    )
    setShareToken(null)
    resumeAfterSharePreview()
  }

  const view = useNavigationStore((state) => state.route.page)
  const bootstrap = useLearnStore((state) => state.bootstrap)
  const flush = useLearnStore((state) => state.flush)

  const learnBootstrapped = useRef(false)
  useEffect(() => {
    // 分享预览不应打开/升级本地数据库；离开分享页后再载入学习进度。
    if (shareToken !== null || learnBootstrapped.current) return
    learnBootstrapped.current = true
    bootstrap()
  }, [bootstrap, shareToken])

  // 切后台 / 关页面前把学习进度尽力冲出去（不是落盘保证，见 hook 注释）
  useFlushOnHide(flush)

  if (shareToken !== null) {
    return (
      <div
        className={ROOT_CLASS}
      >
        <NoticeAnnouncer />
        {/* 分享预览里不给主导航：点了只改地址，预览还在，等于一颗点了没反应的按钮。 */}
        <AppHeader showNav={false} />
        <PageBoundary>
          <Suspense fallback={<PageLoading />}>
            <SharePreview
              key={shareToken}
              token={shareToken}
              games={appGameRecords}
              positions={indexedDbPositions}
              now={Date.now}
              onExit={exitShare}
            />
          </Suspense>
        </PageBoundary>
      </div>
    )
  }

  return (
    <div
      /*
        根容器的滚动模式跟 `wide-layout` 走——**四个页面同一个条件**。

        这里曾经按页面分叉（对战页 `lg:`、其余 `wide-layout:`）。那条分叉让 768–1023
        横屏的对战页停在单列上，而 `BoardStage` 的高度解除条件早已统一成
        `wide-layout`——两边不一致时，`h-auto` 的 `container-type: size` 容器拿不到
        确定高度，**棋盘整块消失**（实测 0×0；`e2e/layout.spec.ts` 的
        「对战页在 768–1023 横屏」钉着它）。

        当时单列本身也给不出合规棋盘：那一档的固定高是 `min(100vw−0.5rem, 56dvh)`
        减掉 `py-3` 的 24px——900×500 下即 `280 − 24 = 256px`，低于
        `DESIGN.md` §7.5.1 的 320px。所以不是把条件收回去，而是让对战页
        和另外三页一样，够宽就两栏、就 `h-dvh`、就各自滚。
      */
      /*
       * 安全区内边距（F-UI-18）。`index.html` 开了 `viewport-fit=cover`，
       * 横屏刘海与底部手势条会压住内容；没有 `env()` 时页面直接铺到屏幕边缘。
       * **四个方向都加**（顶栏也会被刘海压住）——无刘海的设备上 `env()` 等于 0，
       * 没有任何影响。
       * 背景色由根容器自己铺（padding 在背景之内），刘海区仍是主题底色。
       */
      className={ROOT_CLASS}
    >
      {/* 全站失败提示的读屏播报住在页面之外：播报区若跟着页面重建，每换一页就再念一遍。 */}
      <NoticeAnnouncer />
      {/*
        顶栏只在这里建一份，住在页面切换之上，换页不重建。两个后果都是要的：
        导航里当前页的底块是同一个 DOM 节点，换页时才滑得过去（过去每页各带一份，
        底块直接出现在新位置）；冷启动恢复「上次那一页」时按钮也不会在手指按下与抬起之间被换掉，
        点击不再丢（KNOWN_ISSUES L-11）。
        它与页面区域是根容器的两个兄弟：宽屏下根容器是 `h-dvh` 的列，顶栏 `shrink-0`，
        页面区域 `flex-1 min-h-0`，高度就是「视口减去顶栏」；窄屏整页滚、顶栏 `sticky` 吸顶，都与从前一样。
      */}
      <AppHeader />
      {/* 以页面为 key：一页的分块没下来，换一页就重置，不连累别的页面。 */}
      <PageBoundary key={view}>
        <Suspense fallback={<PageLoading />}>
          {view === 'battle' && <BattleScreen />}
          {view === 'learn' && <LearnScreen />}
          {view === 'puzzles' && <PuzzleScreen />}
          {view === 'review' && (
            <ReviewScreen
              storage={appGameRecords}
              engine={appEngine}
              onRestoreSession={(session) => useGameStore.getState().restore(session)}
              onStartBranch={(input) => useGameStore.getState().startBranch(input)}
              hasGameInProgress={() => {
                const { game } = useGameStore.getState()
                return game.status === 'playing' && game.moves.length > 0
              }}
            />
          )}
        </Suspense>
      </PageBoundary>
    </div>
  )
}
