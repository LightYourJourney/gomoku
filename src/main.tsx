import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import { AppErrorBoundary } from './components/AppErrorBoundary.tsx'
import './index.css'
import { appEngine, bootstrapStore } from './store/useGameStore'
import { shareTokenFromHash } from './sharing/token'
import { preloadPage, schedulePagePrefetch } from './features/shell/pages'
import { useNavigationStore } from './store/navigationStore'

// 先把上次的对局接回来，再挂载界面，避免刷新时闪一下空盘。
const shared = shareTokenFromHash(window.location.hash) !== null
bootstrapStore({ resumeAi: !shared })

const container = document.getElementById('root')
if (container === null) throw new Error('找不到 #root 挂载点')

// 分块快到就直接渲染；慢时先挂顶栏和 Suspense 占位，不让整屏一直空着。
const firstPage = shared ? 'share' : useNavigationStore.getState().route.page
const ready = preloadPage(firstPage)
let timer: number
const showShell = new Promise<void>((resolve) => {
  timer = window.setTimeout(resolve, 120)
})
void Promise.race([ready, showShell]).then(() => {
  window.clearTimeout(timer)
  createRoot(container).render(
    <StrictMode>
      <AppErrorBoundary>
        <App />
      </AppErrorBoundary>
    </StrictMode>,
  )
  // 慢路径上等目标分块的请求结束，别跟它抢带宽。
  if (firstPage !== 'share') void ready.then(() => schedulePagePrefetch(firstPage))
  // 落子 Worker 按需创建；挂载之后先建好，第一手不必等它下载、启动（见 ai/lanes.ts 的 warmUp）。
  appEngine.warmUp()
})
