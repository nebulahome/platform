import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ListRow } from './list-row.js';

describe('ListRow', () => {
  it('as a card is one button, its large well and its words inside', () => {
    const onPress = vi.fn();

    render(
      <ListRow
        look="card"
        icon={<svg />}
        title="New house"
        subtitle="Start from scratch"
        hasChevron
        wrap={(className, parts) => (
          <button type="button" className={className} onClick={onPress}>
            {parts}
          </button>
        )}
      />,
    );

    const button = screen.getByRole('button', { name: /New house.*Start from scratch/u });

    fireEvent.click(button);

    expect(onPress).toHaveBeenCalledTimes(1);
    expect(button.className).toContain('rounded-dialog');
    expect(button.querySelector('.size-12')).not.toBeNull();
  });

  it('as it was elsewhere: a small well, no card', () => {
    const { container } = render(<ListRow icon={<svg />} title="Hall" />);

    expect(container.querySelector('.size-9')).not.toBeNull();
    expect(container.querySelector('.rounded-dialog')).toBeNull();
  });
});
