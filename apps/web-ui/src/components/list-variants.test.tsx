/**
 * The variants a dialog's list asks of the kit's rows and of its no-match message: a compact row
 * that lights under the pointer, and a sentence and buttons of the page's own.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { Button, ListRow, NoMatches } from '@nebulahome/ui';

describe('ListRow', () => {
  it('draws a line above each row by default, and a lit row without one', () => {
    const { container, rerender } = render(<ListRow title="Lamp" />);

    expect((container.firstElementChild as HTMLElement).className).toContain('border-t');

    rerender(<ListRow title="Lamp" look="lit" />);

    const row = container.firstElementChild as HTMLElement;

    expect(row.className).toContain('row-lit');
    expect(row.className).not.toContain('border-t');
  });
});

describe('NoMatches', () => {
  it('says its own sentence, names its clear button, and sets an action beside it', () => {
    const onClear = vi.fn();

    render(
      <NoMatches
        query="xyz"
        message="No tag matches “xyz”."
        clearLabel="Clear search"
        onClear={onClear}
        action={<Button>New tag</Button>}
      />,
    );

    expect(screen.getByText('No tag matches “xyz”.')).toBeTruthy();
    expect(screen.queryByText('Nothing matches “xyz”.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(onClear).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'New tag' })).toBeTruthy();
  });

  it('keeps its own words when given none', () => {
    render(<NoMatches query="xyz" onClear={vi.fn()} />);

    expect(screen.getByText('Nothing matches “xyz”.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Clear search and filters' })).toBeTruthy();
  });
});
