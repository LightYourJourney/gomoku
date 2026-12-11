import { useState, type RefObject } from 'react'
import type { RecordSaveState } from '../../lib/record-save'
import { Button } from '../ui/Button'
import { Modal } from '../ui/Modal'
import { StoneDot } from './StoneDot'
import type { GameStatusDescriptor } from './StatusPill'

export interface ResultDialogProps {
  open: boolean
  status: GameStatusDescriptor
  moves: number
  /** 这一局的棋谱入库进度。界面如实显示，失败也如实说。 */
  saveState: RecordSaveState
  onRestart: () => void
  onClose: () => void
  /** 关闭后焦点去哪里。见 `Modal` 的同名 prop。 */
  focusAfterClose?: RefObject<HTMLElement | null>
  /** 棋盘。两栏布局下弹窗停靠在它右侧（见 `Modal` 的 `beside`）。 */
  beside?: () => Element | null
}

const SAVE_LABELS: Record<Exclude<RecordSaveState, 'idle'>, string> = {
  saving: '正在存入棋谱库…',
  saved: '这局已存入棋谱库',
  // 说清寿命：只在本次会话的内存里，刷新就没了。「已存入本次会话」七个字是探针
  // （bench/ui.probe.mjs）等状态用的，必须原样保留。
  // 必须**一行放得下**：终局弹窗的高度直接决定它遮住几颗获胜子（§8.3 第 7 条）——上一版 27 字
  // 的长文案折成两行，在 1280 / 1440 / 1920 下遮住一颗。14 字 + 前面的「共 N 手。」在
  // 最窄的 320 视口（内容宽 246px）也只占一行；`e2e/battle.spec.ts` 六档视口量着它。
  session: '已存入本次会话，刷新后会丢失',
  failed: '没能保存这局',
  // 恢复的对局不会自动入库；查过库之后才敢这么说。
  absent: '这局不在棋谱库（恢复的对局不会自动入库）',
}

/**
 * 存档结果的**播报**措辞。刻意不与上面那几句逐字相同：两处都在弹窗里，同一串文字出现两次，
 * 按文字找元素的测试与探针（`getByText(/这局已存入棋谱库/)`）就会找到两个。意思不变。
 */
const SAVE_ANNOUNCEMENTS: Record<Exclude<RecordSaveState, 'idle' | 'saving'>, string> = {
  saved: '存档结果：已存进棋谱库',
  session: '存档结果：只存进了本次会话，刷新后会丢失',
  failed: '存档结果：这一局没有存上',
  absent: '存档结果：这一局不在棋谱库',
}

export function ResultDialog({
  open,
  status,
  moves,
  saveState,
  onRestart,
  onClose,
  focusAfterClose,
  beside,
}: ResultDialogProps) {
  /*
   * 打开那一刻的存档状态。弹窗正文不是 live region：打开时读屏念的是那一刻的描述，
   * 之后「正在存入…」落定成「已存入本次会话，刷新后会丢失」或「没能保存」时什么也不念
   * （2026-12-01 审查，所有者裁定修）。下面的常驻 status 节点只念**打开之后**变过的结果；
   * 打开那一刻已经落定的，描述里已经有了，不再念一遍。恢复出的终局通常以 `idle` 打开、
   * 「这局在不在库里」的查询随后才落定成 `absent`——那属于打开之后变的，会念。
   * 节点放在页脚而不是正文里：对话框的 `aria-describedby` 指向正文，放在正文里描述会把
   * 同一件事说两遍（2026-12-01 第六次审查）。
   */
  const [opened, setOpened] = useState({ open, saveState })
  if (opened.open !== open) setOpened({ open, saveState })
  const announcement =
    open && saveState !== opened.saveState && saveState !== 'idle' && saveState !== 'saving'
      ? SAVE_ANNOUNCEMENTS[saveState]
      : ''
  return (
    <Modal
      open={open}
      title="本局结束"
      onClose={onClose}
      focusAfterClose={focusAfterClose}
      /*
        * 贴下沿，不居中：居中时它正好压在棋盘中线上，
        * 五颗获胜子里有两颗被盖住。贴下之后棋盘上半部分整个露出来，
        * 「五连」这件事在终局那一刻就看得见了，不必先点「看看棋盘」。
        * 两栏布局下停靠在棋盘右侧（`beside`），一颗子都不盖。
      */
      placement="bottom"
      // 谁赢了才是这块弹窗的题目：「本局结束」退成一行小字，结论升到 18px。
      // 两处一增一减，弹窗反而矮了 8px——单栏布局里它离最下面那颗获胜子只有几个像素的余量。
      quietTitle
      beside={beside}
      // 赢的那一刻棋盘是亮的：遮罩在棋盘的位置留洞（所有者定，见 V4 方案第四节）
      spotlight
      footer={
        <>
          {/* 次要在前、主操作在后：视觉上是「左次右主」，Tab 顺序也是从左到右 */}
          <Button block onClick={onClose}>
            看看棋盘
          </Button>
          <Button variant="primary" block onClick={onRestart}>
            再来一局
          </Button>
          {/* 弹窗开着时对战页因此有两个 status（棋盘播报区 + 这里）：所有者裁定放宽「只有一个」，只限弹窗开着时。 */}
          <p role="status" className="sr-only">
            {announcement}
          </p>
        </>
      }
    >
      <div className="flex items-center gap-3">
        {status.player !== null && <StoneDot player={status.player} size={22} />}
        <span className="font-title text-lg font-semibold text-fg">{status.label}</span>
      </div>
      <p className="mt-1 text-xs text-faint">
        共 {moves} 手。
        {saveState !== 'idle' && <> {SAVE_LABELS[saveState]}</>}
      </p>
    </Modal>
  )
}
