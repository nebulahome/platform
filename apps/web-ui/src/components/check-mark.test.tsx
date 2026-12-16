/**
 * The box of a checkbox: ticked, partly ticked, or empty - its tick and dash always there, drawn in
 * and out.
 */
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { CheckGlyph, CheckMark } from '@nebulahome/ui';

/**
 * Which of a box's marks are shown.
 *
 * @param box - The box.
 * @returns Whether its tick and its dash are shown.
 */
function shown(box: Element | null): { tick: boolean; dash: boolean } {
  const [tick, dash] = box?.querySelectorAll('svg') ?? [];

  return {
    tick: tick?.hasAttribute('data-shown') ?? false,
    dash: dash?.hasAttribute('data-shown') ?? false,
  };
}

describe('CheckMark', () => {
  it('shows the tick when ticked, the dash when partly ticked, and neither when empty', () => {
    const ticked = render(<CheckMark state />).container.firstElementChild;
    const mixed = render(<CheckMark state="mixed" />).container.firstElementChild;
    const empty = render(<CheckMark state={false} />).container.firstElementChild;

    expect(shown(ticked)).toEqual({ tick: true, dash: false });
    expect(ticked?.className).toContain('bg-primary');
    expect(shown(mixed)).toEqual({ tick: false, dash: true });
    expect(mixed?.className).toContain('bg-primary');
    expect(shown(empty)).toEqual({ tick: false, dash: false });
    expect(empty?.querySelectorAll('svg path')).toHaveLength(2);
    expect(empty?.className).toContain('border-border-strong');
    expect(ticked?.getAttribute('aria-hidden')).toBe('true');
  });

  it('paints the warning tone', () => {
    const box = render(<CheckMark state tone="warning" />).container.firstElementChild;

    expect(box?.className).toContain('bg-warning');
  });
});

describe('CheckGlyph', () => {
  it('says whether it is shown, and keeps its path when it is not', () => {
    const { container, rerender } = render(<CheckGlyph isShown />);

    expect(container.querySelector('svg')?.hasAttribute('data-shown')).toBe(true);

    rerender(<CheckGlyph isShown={false} />);

    expect(container.querySelector('svg')?.hasAttribute('data-shown')).toBe(false);
    expect(container.querySelector('svg path')?.getAttribute('d')).toBe('M3.5 8.5l3 3 6-6.5');
  });

  it('draws a dash at the size asked', () => {
    const { container } = render(<CheckGlyph shape="dash" size={14} />);

    expect(container.querySelector('svg')?.getAttribute('width')).toBe('14');
    expect(container.querySelector('svg path')?.getAttribute('d')).toBe('M4 8h8');
  });
});
