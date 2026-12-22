import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Menu } from './menu.js';

/**
 * Opens a menu under a button 100 px wide, 200 px from the left of the window.
 *
 * @param align - Where the list goes.
 * @returns The list.
 */
function open(align: 'start' | 'center'): HTMLElement {
  render(
    <Menu
      align={align}
      items={[{ label: 'Italiano', onSelect: () => undefined }]}
      trigger={({ buttonRef, toggle }) => (
        <button ref={buttonRef} type="button" onClick={toggle}>
          English
        </button>
      )}
    />,
  );

  const button = screen.getByRole('button', { name: 'English' });

  button.getBoundingClientRect = (): DOMRect => new DOMRect(200, 40, 100, 36);
  fireEvent.click(button);

  return screen.getByRole('menu');
}

describe('Menu', () => {
  it('hangs from the middle of its button when centred', () => {
    const list = open('center');

    expect(list.className).toContain('-translate-x-1/2');
    // 250 is the middle; jsdom draws nothing, so the list has no width to keep in the window.
    expect(Number.parseFloat(list.style.left)).toBeGreaterThanOrEqual(250);
  });

  it('hangs from its left edge otherwise', () => {
    const list = open('start');

    expect(list.className).not.toContain('-translate-x-1/2');
  });
});
