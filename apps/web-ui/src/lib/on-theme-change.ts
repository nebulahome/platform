/**
 * Hearing of a change of theme, for what is drawn by hand: a canvas keeps the colours it was
 * painted with until somebody paints it again.
 *
 * The theme is the interface's choice (`data-theme`), or the system's for who made none.
 */

/**
 * Calls back whenever the theme on screen may have changed.
 *
 * @param onChange - Called after the change: the stylesheet already says the new colours.
 * @returns A function that stops it.
 */
export function onThemeChange(onChange: () => void): () => void {
  const chosen = new MutationObserver(onChange);
  const system = globalThis.matchMedia('(prefers-color-scheme: light)');

  chosen.observe(document.documentElement, { attributeFilter: ['data-theme'] });
  system.addEventListener('change', onChange);

  return () => {
    chosen.disconnect();
    system.removeEventListener('change', onChange);
  };
}
