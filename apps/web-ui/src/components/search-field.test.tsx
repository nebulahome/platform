/**
 * The search box's looks: the page's pill, the dialog's 44 px box, and the box stuck to a body.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { SearchField } from '@nebulahome/ui';

describe('SearchField', () => {
  it('draws a 44 px box across its parent', () => {
    render(<SearchField look="box" value="" onChange={vi.fn()} placeholder="Search rooms" />);

    expect(screen.getByRole('searchbox').className).toContain('h-11');
    expect(screen.getByRole('searchbox').className).toContain('rounded-tile');
  });

  it('keeps the pill by default', () => {
    render(<SearchField value="" onChange={vi.fn()} placeholder="Search" />);

    expect(screen.getByRole('searchbox').className).toContain('rounded-pill');
  });

  it('sticks to the top of the body when asked', () => {
    const { container } = render(
      <SearchField look="box" isSticky value="" onChange={vi.fn()} placeholder="Search" />,
    );

    expect(container.firstElementChild?.className).toContain('sticky');
  });

  it('takes the first focus of the dialog it is in, and of one already open', () => {
    render(<SearchField isAutoFocused value="" onChange={vi.fn()} placeholder="Search" />);

    // The attribute is what a dialog looks for as it opens; React writes none for `autoFocus`.
    expect(screen.getByRole('searchbox').hasAttribute('autofocus')).toBe(true);
    expect(document.activeElement).toBe(screen.getByRole('searchbox'));
  });
});
