// A key pressed while focus sits on something other than a text field, such
// as the theme button right after a mouse pick, belongs to the passage. The
// typing surfaces use this to take the key, so the first letter after a
// header control is typed instead of lost.

/** Things that Space presses. Enter never counts as typing, so it needs no list. */
const PRESSABLE = 'button, a[href], summary, [role="button"], [role="link"], [role="checkbox"], [role="switch"], [role="radio"], [role="tab"], [role="option"], [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [role="treeitem"]';

/** True when this keydown should be handed to the typing surface. */
export function isStrayTypingKey(e: KeyboardEvent): boolean {
  if (e.defaultPrevented) return false;
  if (e.metaKey || e.ctrlKey || e.altKey) return false;
  // Mid-composition keys belong to the IME, wherever focus is. (Its
  // placeholder key, "Process", is not one character, so the next line
  // leaves it alone too.)
  if (e.isComposing) return false;
  if (e.key.length !== 1 && e.key !== 'Backspace') return false;
  // An open dialog owns the keyboard, and an open menu has its own keys.
  if (document.querySelector('[role="dialog"][aria-modal="true"]')) return false;
  // The theme menu is only in the page while it is open; focus can leave it
  // with Tab and it stays open, and a letter should not be typed behind it.
  if (document.querySelector('[role="menu"]')) return false;
  const el = document.activeElement as HTMLElement | null;
  if (!el) return true;
  if (el.closest('[role="menu"]')) return false;
  if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable) return false;
  // Space on a button presses it, as it would anywhere else.
  if (e.key === ' ' && el.matches(PRESSABLE)) return false;
  return true;
}
