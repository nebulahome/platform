/**
 * The icon well's variants: a tag colour wins over the tone, and the solid, dashed and round looks.
 */
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { IconWell } from '@nebulahome/ui';

describe('IconWell', () => {
  it('draws a tag colour in place of the tone', () => {
    const well = render(
      <IconWell tone="primary" tagColor="teal">
        T
      </IconWell>,
    ).container.firstElementChild;

    expect(well?.className).toContain('bg-tag-teal/13');
    expect(well?.className).toContain('text-tag-teal');
    expect(well?.className).not.toContain('text-primary');
  });

  it('draws solid, dashed and round wells', () => {
    const solid = render(<IconWell tone="solid">S</IconWell>).container.firstElementChild;
    const dashed = render(<IconWell look="dashed">D</IconWell>).container.firstElementChild;
    const round = render(
      <IconWell size={28} shape="round">
        R
      </IconWell>,
    ).container.firstElementChild;

    expect(solid?.className).toContain('bg-primary');
    expect(dashed?.className).toContain('border-dashed');
    expect(dashed?.className).toContain('bg-transparent');
    expect(dashed?.className).toContain('text-foreground-muted');
    expect(round?.className).toContain('rounded-full');
    expect(round?.className).not.toContain('rounded-chip');
  });
});
