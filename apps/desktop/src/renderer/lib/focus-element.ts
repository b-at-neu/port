// Module-level so its identity is stable and React calls it only on attach.
export function focusElement(el: HTMLElement | null): void {
  el?.focus()
}
