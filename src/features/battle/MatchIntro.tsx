import { DIFFICULTY_FEEL, DIFFICULTY_LABELS } from '../../ai/difficulty'
import type { Difficulty } from '../../ai/types'
import { Button } from '../../components/ui/Button'
import { Panel } from '../../components/ui/Panel'
import { BLACK, type GameMode, type Player } from '../../core/types'
import { RULE_SENTENCE } from './battleCopy'

export interface MatchIntroProps {
  readonly mode: GameMode
  readonly humanColor: Player
  readonly difficulty: Difficulty
  /** 传了就在下面放首访引导（规则一句加「去教学」）；是不是第一次由调用方判。 */
  readonly onOpenLearn?: () => void
}

/**
 * 空盘时右栏上方的「本局」（第七轮 F15 / D4）：对手、执子、难度一句话，只读——
 * 改它们在设置里。1440 空盘时右栏原先约 700px 空着，而开局前恰好是玩家最想知道「这一局是怎么设的」的时候。
 * 首访引导（原先在提示面板的空状态里）也搬到这里：它说的是规则，不是提示。
 */
export function MatchIntro({ mode, humanColor, difficulty, onOpenLearn }: MatchIntroProps) {
  const pve = mode === 'pve'
  return (
    // 外面包一层只为挂 testid：面板自己不收 `data-*`；面板在它里面仍是自己父级的第一个子节点（`first:` 判据照旧）
    <div data-testid="match-intro">
      <Panel title="本局" bodyClassName="space-y-2 text-sm">
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
          <dt className="text-muted">对手</dt>
          <dd data-testid="match-intro-opponent" className="text-fg">
            {pve ? `AI · ${DIFFICULTY_LABELS[difficulty]}` : '本地双人'}
          </dd>
          {pve && (
            <>
              <dt className="text-muted">执子</dt>
              <dd data-testid="match-intro-color" className="text-fg">
                {humanColor === BLACK ? '你执黑先行' : '你执白后行'}
              </dd>
            </>
          )}
        </dl>
        {pve && (
          <p data-testid="match-intro-feel" className="text-sm text-muted">
            {DIFFICULTY_FEEL[difficulty]}
          </p>
        )}
        {onOpenLearn !== undefined && (
          <div className="space-y-2 border-t border-border pt-2 text-muted">
            <p className="text-sm">{RULE_SENTENCE}</p>
            <Button variant="secondary" onClick={onOpenLearn}>
              去教学
            </Button>
          </div>
        )}
      </Panel>
    </div>
  )
}
