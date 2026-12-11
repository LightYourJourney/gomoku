import type { ReactNode } from 'react'
import { AVAILABLE_DIFFICULTIES, DIFFICULTY_LABELS } from '../../ai/difficulty'
import type { Difficulty } from '../../ai/types'
import { BLACK, WHITE, type GameMode, type Player } from '../../core/types'
import { BOARD_MATERIAL_LABELS, BOARD_MATERIALS, type BoardMaterial } from '../../lib/board-material'
import { THEME_LABELS, THEME_PREFERENCES, type ThemePreference } from '../../lib/theme'
import { Panel } from '../ui/Panel'
import { Segmented } from '../ui/Segmented'
import { Switch } from '../ui/Switch'

export interface SettingsPanelProps {
  mode: GameMode
  humanColor: Player
  difficulty: Difficulty
  theme: ThemePreference
  showCoords: boolean
  soundEnabled: boolean
  boardMaterial: BoardMaterial
  confirmMove: boolean
  onModeChange: (mode: GameMode) => void
  onHumanColorChange: (color: Player) => void
  onDifficultyChange: (difficulty: Difficulty) => void
  onThemeChange: (theme: ThemePreference) => void
  onShowCoordsChange: (value: boolean) => void
  onSoundEnabledChange: (value: boolean) => void
  onBoardMaterialChange: (material: BoardMaterial) => void
  onConfirmMoveChange: (value: boolean) => void
  /**
   * 变更前的拦截钩子（防误触确认）。返回 `false` = 这次不算数：不换选中、
   * 也不搬焦点；**打开确认弹窗的副作用由它自己完成**（`onChange` 不会被调用）。
   *
   * **只给模式与执子**——`setMode` / `setHumanColor` 会重建棋局（`newGame`），
   * 而 `setDifficulty` 只改一个字段、不重开（仓库既定语义，任务书点名不许改）。
   */
  beforeModeChange?: (mode: GameMode) => boolean
  beforeHumanColorChange?: (color: Player) => boolean
  /** 整块面板的锚点。传了就能被 `focus()` 接住（操作栏的「跳到对局设置」滚到这里）。 */
  anchorId?: string
}

/**
 * 每一档「大致感觉」，取自 `docs/USAGE.md`「五个难度是真的不一样」表的同名一列。
 * 不写时间预算毫秒数：那是内部参数（`DESIGN.md` §7.4），玩家要的是「这一档是什么脾气」。
 */
const DIFFICULTY_FEEL: Record<Difficulty, string> = {
  beginner: '只看一眼，能识破直接成五',
  easy: '会做最基本的攻防',
  medium: '开始找必胜路线',
  hard: '明显会做棋，会防你的活三',
  expert: '想得最久也最强',
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-medium text-muted">{label}</span>
        {hint !== undefined && <span className="text-xs text-faint">{hint}</span>}
      </div>
      {children}
    </div>
  )
}

export function SettingsPanel(props: SettingsPanelProps) {
  const {
    mode,
    humanColor,
    difficulty,
    theme,
    showCoords,
    soundEnabled,
    boardMaterial,
    confirmMove,
    onModeChange,
    onHumanColorChange,
    onDifficultyChange,
    onThemeChange,
    onShowCoordsChange,
    onSoundEnabledChange,
    onBoardMaterialChange,
    onConfirmMoveChange,
    beforeModeChange,
    beforeHumanColorChange,
    anchorId,
  } = props

  return (
    // 侧栏里它可能排在别的面板后面（窄档并进右栏底部）：那时自己上面也要有一条分节线，
    // 否则「棋谱」与「对局设置」之间是全栏唯一没有线的地方。
    <div
      id={anchorId}
      // 锚点要接得住焦点：键盘与读屏用户跟着「跳到对局设置」一起到，下一次 Tab 就是「模式」
      tabIndex={anchorId === undefined ? undefined : -1}
      className="scroll-mt-20 space-y-3 outline-none rail:border-t rail:border-border rail:pt-1 first:rail:border-t-0 first:rail:pt-0"
    >
      {/*
        这一组**默认展开**：模式 / 执子 / 难度是「需要经常调整的基础对战设置」
        （任务书 §六 对左栏的定位），把它们折起来等于给高频操作加一次点击。
        要折的是下面那组显示偏好。
      */}
      <Panel title="对局设置" collapsible defaultOpen bodyClassName="space-y-4">
        <Field label="模式">
          <Segmented
            label="对战模式"
            value={mode}
            onChange={onModeChange}
            beforeChange={beforeModeChange}
            options={[
              { value: 'pve', label: '人机对战' },
              { value: 'pvp', label: '本地双人' },
            ]}
          />
        </Field>

        {mode === 'pve' && (
          <>
            <Field label="执子" hint="切换会开新局">
              <Segmented
                label="玩家执子"
                value={humanColor === BLACK ? '1' : '2'}
                onChange={(value) => onHumanColorChange(value === '1' ? BLACK : WHITE)}
                beforeChange={(value) =>
                  beforeHumanColorChange?.(value === '1' ? BLACK : WHITE) ?? true
                }
                options={[
                  { value: '1', label: '执黑先行' },
                  { value: '2', label: '执白后行' },
                ]}
              />
            </Field>

            <Field label="AI 难度" hint="越高越强，也越慢">
              {/*
                纵向单选列表，不是 5 列（F-UI-13）。算过：左栏内宽 206px，
                五列每列只剩 36.4px，而一个两字标签加内边距正好 36px——
                卡在临界值上，字号或文案一变就压盖。三列则是「第一行三项、
                第二行两项后面空一格」，五个同级选项看起来不像一组。
              */}
              <Segmented
                label="AI 难度"
                columns={1}
                value={difficulty}
                onChange={onDifficultyChange}
                options={AVAILABLE_DIFFICULTIES.map((value) => ({
                  value,
                  label: DIFFICULTY_LABELS[value],
                }))}
              />
              <p data-testid="difficulty-feel" className="text-xs text-muted">
                {DIFFICULTY_FEEL[difficulty]}
              </p>
            </Field>
          </>
        )}
      </Panel>

      <Panel title="显示与声音" collapsible padding="tight" bodyClassName="space-y-1">
        <Field label="主题">
          <Segmented
            label="主题"
            value={theme}
            onChange={onThemeChange}
            options={THEME_PREFERENCES.map((value) => ({
              value,
              label: THEME_LABELS[value],
            }))}
          />
        </Field>
        {/*
          棋盘材质与页面主题是两回事：这里只换棋盘那块木头（或石头），页面的深浅照旧。
          四项排成两行两列——侧栏内宽 206px，四列一行每列只有 50px，「跟随主题」四个字放不下。
        */}
        <div className="pt-3">
          <Field label="棋盘">
            <Segmented
              label="棋盘材质"
              columns={2}
              value={boardMaterial}
              onChange={onBoardMaterialChange}
              options={BOARD_MATERIALS.map((value) => ({
                value,
                label: BOARD_MATERIAL_LABELS[value],
              }))}
            />
          </Field>
        </div>
        <div className="pt-2">
          <Switch
            label="显示坐标"
            description="棋盘四周标注 A–O / 1–15"
            checked={showCoords}
            onChange={onShowCoordsChange}
          />
          <Switch
            label="落子音效"
            description="使用 WebAudio 实时合成，无需联网"
            checked={soundEnabled}
            onChange={onSoundEnabledChange}
          />
          <Switch
            label="落子前确认"
            description="第一下只点出预览，再点同一处才落子；手机上防点偏"
            checked={confirmMove}
            onChange={onConfirmMoveChange}
          />
        </div>
        {/* 这两项不在备份文件里（见 `settingsStore` 的 `LocalPreferences`），得让人知道换设备带不走 */}
        <p className="pt-2 text-xs text-faint">「棋盘」与「落子前确认」只存在这台设备上，不随备份带走。</p>
      </Panel>
    </div>
  )
}
