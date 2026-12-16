/**
 * The box of a checkbox: ticked, partly ticked, or empty.
 */
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { CheckMark } from '@nebulahome/ui';

describe('CheckMark', () => {
  it('draws a tick when ticked, a dash when partly ticked, and nothing when empty', () => {
    const ticked = render(<CheckMark state />).container.firstElementChild;
    const mixed = render(<CheckMark state="mixed" />).container.firstElementChild;
    const empty = render(<CheckMark state={false} />).container.firstElementChild;

    expect(ticked?.querySelector('svg')).not.toBeNull();
    expect(ticked?.className).toContain('bg-primary');
    expect(mixed?.querySelector('svg')).not.toBeNull();
    expect(mixed?.className).toContain('bg-primary');
    expect(empty?.querySelector('svg')).toBeNull();
    expect(empty?.className).toContain('border-border-strong');
    expect(ticked?.getAttribute('aria-hidden')).toBe('true');
  });

  it('paints the warning tone', () => {
    const box = render(<CheckMark state tone="warning" />).container.firstElementChild;

    expect(box?.className).toContain('bg-warning');
  });
});
