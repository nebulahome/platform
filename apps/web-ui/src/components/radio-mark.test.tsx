/**
 * The picture of a radio: its dot is always there, grown when chosen and shrunk to nothing when not.
 */
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { RadioMark } from '@nebulahome/ui';

describe('RadioMark', () => {
  it('grows its dot when chosen and keeps it, shrunk, when not', () => {
    const { container, rerender } = render(<RadioMark isChosen />);
    /**
     * The mark's dot.
     *
     * @returns The dot.
     */
    const dot = (): Element | null | undefined => container.firstElementChild?.firstElementChild;

    expect(dot()?.className).toContain('scale-100');
    expect(container.firstElementChild?.className).toContain('border-primary');

    rerender(<RadioMark isChosen={false} />);

    expect(dot()?.className).toContain('scale-0');
    expect(container.firstElementChild?.className).toContain('border-foreground-subtle');
  });
});
