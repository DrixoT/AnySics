export function isCanvasKeyEvent(event: KeyboardEvent) {
  const target = event.target;
  if (target instanceof HTMLElement) {
    if (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return false;
    if (target.closest('[role="dialog"], [role="menu"], [role="radiogroup"], [role="group"]')) return false;
  }
  return true;
}

export function handleCanvasKey(event: KeyboardEvent, action: (key: string) => void) {
  if (!isCanvasKeyEvent(event)) return;
  action(event.key);
}
