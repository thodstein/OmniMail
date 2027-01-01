/**
 * Keyboard accessibility helpers for modal dialogs.
 * Pure index math is exported separately so it can be unit-tested without a DOM.
 */

export function cycleFocusIndex(currentIndex: number, total: number, backwards: boolean): number {
  if (total <= 0) return -1;
  if (currentIndex < 0) return backwards ? total - 1 : 0;
  const delta = backwards ? -1 : 1;
  return (currentIndex + delta + total) % total;
}

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
  '[contenteditable="true"]',
].join(',');

export function isElementVisible(el: HTMLElement): boolean {
  if (el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true') return false;
  if (el.closest('[hidden], [aria-hidden="true"]')) return false;
  const style = typeof window !== 'undefined' ? window.getComputedStyle(el) : null;
  if (style && (style.display === 'none' || style.visibility === 'hidden')) return false;
  return true;
}

export function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const candidates = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  return candidates.filter((el) => !el.hasAttribute('disabled') && isElementVisible(el));
}

const MODAL_SELECTOR = '[role="dialog"], [aria-modal="true"], .fixed.inset-0';

export function findTopModal(root: ParentNode = document): HTMLElement | null {
  const candidates = Array.from(root.querySelectorAll<HTMLElement>(MODAL_SELECTOR));
  for (let i = candidates.length - 1; i >= 0; i--) {
    const el = candidates[i];
    if (isElementVisible(el)) return el;
  }
  return null;
}

/**
 * Installs a document-level Tab focus trap for the topmost modal overlay.
 * Works even for legacy modals that do not implement their own focus handling.
 */
export function installGlobalFocusTrap(doc: Document = document): () => void {
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Tab') return;
    const modal = findTopModal(doc);
    if (!modal) return;
    const focusables = getFocusableElements(modal);
    if (focusables.length === 0) {
      event.preventDefault();
      modal.setAttribute('tabindex', '-1');
      modal.focus();
      return;
    }
    const active = doc.activeElement instanceof HTMLElement ? doc.activeElement : null;
    const currentIndex = active ? focusables.indexOf(active) : -1;
    const inside = currentIndex >= 0;
    if (!inside) {
      event.preventDefault();
      const target = focusables[0];
      target.focus();
      return;
    }
    const nextIndex = cycleFocusIndex(currentIndex, focusables.length, event.shiftKey);
    if (nextIndex !== currentIndex) {
      event.preventDefault();
      focusables[nextIndex].focus();
    }
  };

  doc.addEventListener('keydown', onKeyDown, true);
  return () => doc.removeEventListener('keydown', onKeyDown, true);
}
