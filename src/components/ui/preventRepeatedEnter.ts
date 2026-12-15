import type { KeyboardEvent } from 'react'

/** 首次点「删除」后焦点会落在「确认删除」上。拦住长按回车产生的后续原生点击，松手再按仍能确认。 */
export function preventRepeatedEnter(event: KeyboardEvent<HTMLButtonElement>): void {
  if (event.key === 'Enter' && event.repeat) event.preventDefault()
}
