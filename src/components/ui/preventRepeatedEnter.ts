import type { KeyboardEvent } from 'react'

/** 长按回车只作一次点击，焦点交接后也一样；松手再按仍能操作。 */
export function preventRepeatedEnter(event: KeyboardEvent<HTMLButtonElement>): void {
  if (event.key === 'Enter' && event.repeat) event.preventDefault()
}
