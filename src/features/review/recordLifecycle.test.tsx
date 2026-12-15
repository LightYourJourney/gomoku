import 'fake-indexeddb/auto'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { __setGameRecordsIndexedDbFactory, indexedDbGameRecords } from '../../persist/gameRecords'
import { useNavigationStore } from '../../store/navigationStore'
import { appEngine, useGameStore } from '../../store/useGameStore'
import { BattleScreen } from '../battle/BattleScreen'
import { ReviewScreen } from './ReviewScreen'

const nav = useNavigationStore.getState()
const review = () => <ReviewScreen storage={indexedDbGameRecords} engine={appEngine} />

beforeEach(() => {
  indexedDB = new IDBFactory()
  __setGameRecordsIndexedDbFactory(null)
  nav.navigate({ page: 'battle' }, { replace: true })
  useGameStore.getState().newGame({ mode: 'pvp' })
})

afterEach(() => {
  vi.restoreAllMocks()
})

// 本地双人下一手后认输。模拟临时断库时，界面仍握着兜底号，列表补写后得到正式库号。
async function finish(offline: boolean) {
  const down = offline ? vi.spyOn(indexedDB, 'open').mockImplementation(() => {
    throw new Error('暂时无法打开棋谱库')
  }) : null
  useGameStore.getState().playHuman({ x: 7, y: 7 })
  useGameStore.getState().resign()
  await vi.waitFor(async () => expect((await indexedDbGameRecords.list()).records).toHaveLength(1))
  down?.mockRestore()
  return (await indexedDbGameRecords.list()).records[0]!
}

it('补写后再从终局进入复盘：用正式编号替换旧地址，后退不绕回临时号', async () => {
  const record = await finish(true)
  const view = render(<BattleScreen />)
  const dialog = within(screen.getByRole('dialog', { name: '本局结束' }))
  fireEvent.click(dialog.getByRole('button', { name: '复盘这一局' }))
  const length = window.history.length

  view.rerender(review())
  expect(await screen.findByTestId('move-counter')).toHaveTextContent('0 / 1')
  expect(window.location.pathname).toBe(`/review/${record.seq}`)
  expect(window.history.length).toBe(length)
})

it.each([false, true])('删除终局棋谱后，回到对战不再提供失效的复盘入口（曾降级：%s）', async (offline) => {
  await finish(offline)
  nav.navigate({ page: 'review', sub: null })
  const view = render(review())
  fireEvent.click(await screen.findByRole('button', { name: /^删除棋谱：/ }))
  fireEvent.click(screen.getByRole('button', { name: /^确认删除棋谱：/ }))
  await screen.findByText('还没有保存的对局')

  view.unmount()
  nav.enterPage('battle')
  render(<BattleScreen />)
  const dialog = within(screen.getByRole('dialog', { name: '本局结束' }))
  expect(dialog.queryByRole('button', { name: '复盘这一局' })).not.toBeInTheDocument()
  fireEvent.click(dialog.getByRole('button', { name: '看看棋盘' }))
  expect(screen.queryByRole('button', { name: '复盘这一局' })).not.toBeInTheDocument()
})
