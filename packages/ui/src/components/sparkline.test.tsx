/**
 * The tile's chart: where the points go (flat, a peak, all zero, one bucket), that the curve never
 * leaves the band between zero and the peak, where the bubble opens at the edges, and the keys
 * that walk it.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import {
  SPARK_HEIGHT,
  Sparkline,
  StatTile,
  sparkLine,
  sparkPoints,
  tipPlace,
} from './sparkline.js';

/** Where zero is drawn. */
const BASE = SPARK_HEIGHT - 6;

/**
 * Every y a path visits, control points included.
 *
 * @param path - The path.
 * @returns The ys.
 */
function ys(path: string): number[] {
  return [...path.matchAll(/-?[\d.]+,(-?[\d.]+)/gu)].map((match) => Number(match[1]));
}

describe('the points', () => {
  it('stand at the middle of their columns, the highest 14px under the top', () => {
    const points = sparkPoints([0, 10, 5]);

    expect(points.map((point) => point.x)).toEqual([80, 240, 400]);
    expect(points[0]?.y).toBe(BASE);
    expect(points[1]?.y).toBe(14);
    expect(points[2]?.y).toBe(BASE - (BASE - 14) / 2);
  });

  it('lie on the floor when everything is zero', () => {
    expect(sparkPoints([0, 0, 0]).every((point) => point.y === BASE)).toBe(true);
  });

  it('make a line from edge to edge out of a single bucket', () => {
    const line = sparkLine(sparkPoints([7]));

    expect(line.startsWith('M0,14')).toBe(true);
    expect(line.endsWith('L480,14')).toBe(true);
  });
});

describe('the curve', () => {
  it('never goes under zero nor over the peak', () => {
    const values = [0, 0, 40, 0, 0, 3, 90, 2, 0, 60, 60, 0];
    const path = sparkLine(sparkPoints(values));

    for (const y of ys(path)) {
      expect(y).toBeGreaterThanOrEqual(14 - 0.05);
      expect(y).toBeLessThanOrEqual(BASE + 0.05);
    }
  });
});

describe('the bubble', () => {
  it('opens right of the first half of the columns and left of the second', () => {
    expect(tipPlace(0, 48, 30).side).toBe('right');
    expect(tipPlace(23, 48, 30).side).toBe('right');
    expect(tipPlace(24, 48, 30).side).toBe('left');
  });

  it('is kept inside the chart at the top and at the bottom', () => {
    expect(tipPlace(0, 48, 14).top).toBe(-10);
    expect(tipPlace(0, 48, BASE).top).toBe(SPARK_HEIGHT - 58 - 4);
  });
});

describe('the keys', () => {
  it('walk the buckets, jump to the ends and let go with Escape', () => {
    render(
      <Sparkline
        values={[1, 2, 3, 4]}
        tone="red"
        label="Connections"
        formatSpan={(index) => `bucket ${String(index)}`}
        formatValue={(value) => [String(value), 'connections']}
      />,
    );

    const chart = screen.getByRole('slider', { name: 'Connections' });

    fireEvent.keyDown(chart, { key: 'ArrowRight' });
    expect(chart.getAttribute('aria-valuetext')).toBe('bucket 3, 4 connections');
    fireEvent.keyDown(chart, { key: 'ArrowLeft' });
    expect(chart.getAttribute('aria-valuetext')).toBe('bucket 2, 3 connections');
    fireEvent.keyDown(chart, { key: 'Home' });
    expect(chart.getAttribute('aria-valuetext')).toBe('bucket 0, 1 connections');
    fireEvent.keyDown(chart, { key: 'End' });
    expect(chart.getAttribute('aria-valuenow')).toBe('4');
    fireEvent.keyDown(chart, { key: 'Escape' });
    expect(chart.getAttribute('aria-valuetext')).toBe('Connections');
  });

  it('has nothing to walk when nothing is measured', () => {
    render(
      <Sparkline
        values={[1, 2]}
        tone="red"
        label="Data"
        formatSpan={String}
        formatValue={(value) => [String(value), 'B']}
        isMeasured={false}
      />,
    );

    expect(screen.queryByRole('slider')).toBeNull();
  });
});

describe('StatTile as a filter', () => {
  it('is a pressed button when it is the filter in force, and says so', () => {
    const onSelect = vi.fn();
    render(
      <StatTile
        icon={null}
        tone="#ff8a4c"
        label="Stopped"
        value="367"
        line="54% more"
        chart={null}
        onSelect={onSelect}
        isSelected
      />,
    );
    const button = screen.getByRole('button', { pressed: true });

    fireEvent.click(button);

    expect(onSelect).toHaveBeenCalledOnce();
    expect(screen.getByText('Only this')).toBeTruthy();
  });

  it('is no button without onSelect', () => {
    render(
      <StatTile icon={null} tone="#7c86ff" label="Let in" value="1,712" line="" chart={null} />,
    );

    expect(screen.queryByRole('button')).toBeNull();
  });
});
