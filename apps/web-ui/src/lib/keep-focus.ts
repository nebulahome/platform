/**
 * Gives the focus a place when what had it goes away - a block removed, a dialog closed - so the
 * keys go on from there and not from the top of the page.
 *
 * @param next - Finds what takes it, once the page is drawn again; nothing when there is none.
 */
export function keepFocus(next: () => HTMLElement | null | undefined): void {
  requestAnimationFrame(() => {
    // Somebody already looking elsewhere stays there.
    if (document.activeElement === null || document.activeElement === document.body) {
      next()?.focus();
    }
  });
}
