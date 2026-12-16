/**
 * The icon chosen from a name: the first rule wins, a name no rule knows falls back, a pick
 * freezes it, and editing starts frozen.
 */
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { suggestIconByName, useIconFollowsName, type IconRule } from '@/lib/icon-from-name';

/** Two rules that both know "kitchen garden": the first is the one used. */
const RULES: readonly IconRule[] = [
  [/kitchen|cucina/u, 'cooking-pot'],
  [/garden|giardino/u, 'trees'],
  [/bed/u, 'bed'],
];

describe('suggestIconByName', () => {
  it('takes the first rule the folded name matches', () => {
    expect(suggestIconByName('Kitchen garden', RULES, 'house')).toBe('cooking-pot');
    expect(suggestIconByName('GIARDINO', RULES, 'house')).toBe('trees');
  });

  it('folds accents before testing', () => {
    expect(suggestIconByName('Bèd', RULES, 'house')).toBe('bed');
  });

  it('falls back for a name no rule knows', () => {
    expect(suggestIconByName('Attic', RULES, 'house')).toBe('house');
  });
});

describe('useIconFollowsName', () => {
  it('follows the name of something new until an icon is picked', () => {
    const { result } = renderHook(() =>
      useIconFollowsName({ rules: RULES, fallback: 'house', initialIcon: null, isNew: true }),
    );

    expect(result.current.icon).toBe('house');
    expect(result.current.isAuto).toBe(true);

    act(() => {
      result.current.onNameChange('Kitchen');
    });

    expect(result.current.icon).toBe('cooking-pot');

    act(() => {
      result.current.onPick('sofa');
    });
    act(() => {
      result.current.onNameChange('Bedroom');
    });

    expect(result.current.icon).toBe('sofa');
    expect(result.current.isAuto).toBe(false);
  });

  it('keeps the icon of something being edited', () => {
    const { result } = renderHook(() =>
      useIconFollowsName({ rules: RULES, fallback: 'house', initialIcon: 'sofa', isNew: false }),
    );

    act(() => {
      result.current.onNameChange('Kitchen');
    });

    expect(result.current.icon).toBe('sofa');
    expect(result.current.isAuto).toBe(false);
  });
});
