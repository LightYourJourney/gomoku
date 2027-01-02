import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { BLACK } from '../../core/types'
import { SettingsPanel, type SettingsPanelProps } from './SettingsPanel'

const noop = () => {}
const base: SettingsPanelProps = {
  mode: 'pve',
  humanColor: BLACK,
  difficulty: 'easy',
  theme: 'system',
  showCoords: true,
  soundEnabled: true,
  boardMaterial: 'auto',
  confirmMove: false,
  onModeChange: noop,
  onHumanColorChange: noop,
  onDifficultyChange: noop,
  onThemeChange: noop,
  onShowCoordsChange: noop,
  onSoundEnabledChange: noop,
  onBoardMaterialChange: noop,
  onConfirmMoveChange: noop,
}

/*
 * 偏好写入失败的提示原先是「显示与声音」折叠区里的一行 `role="status"`：默认折叠看不见，
 * 又让对战页多出一个 live region。现在由全站提示条（`AppHeader`）负责，断言也挪到了
 * `AppHeader.test.tsx`；这里只守住「面板自己不再说一遍、不再自带播报区」。
 */
describe('SettingsPanel —— 偏好写入失败不在面板里重复', () => {
  it('展开「显示与声音」后没有这条提示，也没有自己的播报区', async () => {
    render(<SettingsPanel {...base} />)
    await userEvent.click(screen.getByRole('button', { name: /显示与声音/ }))

    expect(screen.queryByText(/刷新后会恢复原样/)).toBeNull()
    expect(screen.queryByRole('status')).toBeNull()
  })
})

describe('SettingsPanel —— 棋盘材质与落子前确认', () => {
  it('「显示与声音」里有四种棋盘可选，选中的是当前值，点了就把值交出去', async () => {
    const picked: string[] = []
    render(
      <SettingsPanel {...base} boardMaterial="walnut" onBoardMaterialChange={(value) => picked.push(value)} />,
    )
    await userEvent.click(screen.getByRole('button', { name: /显示与声音/ }))

    const group = screen.getByRole('radiogroup', { name: '棋盘材质' })
    const names = [...group.querySelectorAll('[role="radio"]')].map((radio) => radio.textContent)
    expect(names).toEqual(['跟随主题', '榧木', '胡桃', '青石'])
    expect(screen.getByRole('radio', { name: '胡桃' })).toBeChecked()

    await userEvent.click(screen.getByRole('radio', { name: '青石' }))
    expect(picked).toEqual(['slate'])
  })

  it('「落子前确认」是一个开关，默认关；并写明这两项不随备份带走', async () => {
    const changes: boolean[] = []
    render(<SettingsPanel {...base} onConfirmMoveChange={(value) => changes.push(value)} />)
    await userEvent.click(screen.getByRole('button', { name: /显示与声音/ }))

    const toggle = screen.getByRole('switch', { name: /落子前确认/ })
    expect(toggle).not.toBeChecked()
    await userEvent.click(toggle)
    expect(changes).toEqual([true])
    expect(screen.getByText(/只存在这台设备上，不随备份带走/)).toBeInTheDocument()
  })
})

describe('SettingsPanel —— 难度说明（F13）', () => {
  const FEELS = [
    ['beginner', '只看一眼，能识破直接成五'],
    ['easy', '会做最基本的攻防'],
    ['medium', '开始找必胜路线'],
    ['hard', '明显会做棋，会防你的活三'],
    ['expert', '想得最久也最强'],
  ] as const

  it.each(FEELS)('难度 %s：分段控件下方写着「%s」，且只写当前这一档', (difficulty, feel) => {
    render(<SettingsPanel {...base} difficulty={difficulty} />)

    const note = screen.getByTestId('difficulty-feel')
    expect(note).toHaveTextContent(feel)
    for (const [, other] of FEELS) {
      if (other !== feel) expect(note).not.toHaveTextContent(other)
    }
    // 不写毫秒数
    expect(note.textContent).not.toMatch(/\d|毫秒|ms|秒/)
  })

  it('说明跟在难度分段控件后面，原来的「越高越强，也越慢」还在', () => {
    render(<SettingsPanel {...base} />)

    const group = screen.getByRole('radiogroup', { name: 'AI 难度' })
    const note = screen.getByTestId('difficulty-feel')
    expect(Boolean(group.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true)
    expect(note).toHaveClass('text-xs', 'text-muted')
    expect(screen.getByText('越高越强，也越慢')).toBeInTheDocument()
  })

  it('本地双人没有难度这一栏，也就没有说明', () => {
    render(<SettingsPanel {...base} mode="pvp" />)

    expect(screen.queryByTestId('difficulty-feel')).not.toBeInTheDocument()
  })
})

describe('SettingsPanel —— 落子音效的说明不讲实现（F10）', () => {
  it('说明是「落子声，连成五子时再轻敲五下」，不出现 WebAudio', async () => {
    render(<SettingsPanel {...base} />)
    await userEvent.click(screen.getByRole('button', { name: /显示与声音/ }))

    expect(screen.getByText('落子声，连成五子时再轻敲五下')).toBeInTheDocument()
    expect(screen.queryByText(/WebAudio|无需联网/)).not.toBeInTheDocument()
  })
})
