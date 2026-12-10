import { useLearnStore } from '../../store/learnStore'

export const PREFS_FAILED_TEXT = '设置没能保存到浏览器（存储已满或被禁用），本次照常生效，刷新后会恢复原样。'
export const SESSION_SAVE_FAILED_TEXT = '当前对局没能自动保存（浏览器存储不可用或已满），刷新后会丢失。'
export const sessionRestoreFailedText = (reason: string): string => `上次对局没能恢复：${reason}`

/**
 * 学习进度保存失败的提示此刻该不该显示。
 *
 * 失败之后的那次写（点「重试」或下一次进度变更）进行中是 `retrying`：提示要留着，
 * 写成功（`idle`）才收。按状态直接卸载的话，点「重试」的那一刻焦点掉到 body，
 * 再失败时 alert 重新插入、同一句再念一遍（2026-12-01 审查）。
 * 「之前失败过」由 store 记（`retrying`），不记在组件里：提示条当时随页面重建（第五轮起顶栏只建一份，这条仍然成立——
 * 组件的生命周期不归它管），新页挂载时
 * 状态若已是写入中，组件自己的记忆是空的，提示条就闪掉了（2026-12-01 第六次审查）。
 */
export function useProgressFailedNotice(): boolean {
  return useLearnStore((state) => state.persistState === 'failed' || state.persistState === 'retrying')
}
