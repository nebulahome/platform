import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { PickFacet, type PickFacetProps } from './pick-facet.js';

const OPTIONS = [
  { value: 'US', label: 'United States', count: '2,538' },
  { value: 'IT', label: 'Italy', count: '1,402' },
  { value: 'DE', label: 'Germany', count: '536' },
];

/**
 * The facet with test defaults.
 *
 * @param props - What differs.
 * @returns The element.
 */
function facet(props: Partial<PickFacetProps>) {
  return (
    <PickFacet
      title="Country"
      options={OPTIONS}
      chosen={[]}
      onToggle={vi.fn()}
      isOpen={false}
      onOpenChange={vi.fn()}
      searchPlaceholder="Find a country"
      manyLabel={(count) => `${String(count)} countries`}
      totalLabel={(count) => `${String(count)} countries · the ticked ones on top`}
      {...props}
    />
  );
}

describe('PickFacet', () => {
  it('says Any closed with nothing ticked, the name with one, a number with several', () => {
    const { rerender } = render(facet({}));
    expect(screen.getByText('Any')).toBeTruthy();

    rerender(facet({ chosen: ['IT'] }));
    expect(screen.getByText('Italy')).toBeTruthy();

    rerender(facet({ chosen: ['IT', 'DE'] }));
    expect(screen.getByText('2 countries')).toBeTruthy();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('opens and folds from its line', () => {
    const onOpenChange = vi.fn();
    render(facet({ onOpenChange }));

    fireEvent.click(screen.getByRole('button', { expanded: false }));

    expect(onOpenChange).toHaveBeenCalledWith(true);
  });

  it('lists the ticked ones first and narrows by the search', () => {
    render(facet({ isOpen: true, chosen: ['DE'] }));
    const names = (): string[] =>
      screen.getAllByRole('checkbox').map((box) => box.closest('label')?.textContent ?? '');

    expect(names()[0]).toContain('Germany');

    fireEvent.change(screen.getByPlaceholderText('Find a country'), { target: { value: 'ita' } });
    expect(names()).toHaveLength(1);
    expect(screen.getByText('1 of 3 match “ita”')).toBeTruthy();
  });

  it('ticks a choice', () => {
    const onToggle = vi.fn();
    render(facet({ isOpen: true, onToggle }));

    fireEvent.click(screen.getByRole('checkbox', { name: /Italy/ }));

    expect(onToggle).toHaveBeenCalledWith('IT', true);
  });
});
