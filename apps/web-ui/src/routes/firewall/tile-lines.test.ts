/**
 * The firewall tiles' words: the line under each number in every case of the plan's table, and a
 * bucket's time in each of the four periods.
 */
import { describe, expect, it } from 'vitest';

import { bucketSpan, tileLine } from './tile-lines';

describe('the line under a tile', () => {
  it('compares with the period before, rounded', () => {
    expect(tileLine(106, 100)).toEqual({ kind: 'change', percent: 6, isMore: true });
    expect(tileLine(75, 100)).toEqual({ kind: 'change', percent: 25, isMore: false });
  });

  it('says "the same" when the change rounds to nothing', () => {
    expect(tileLine(1002, 1000)).toEqual({ kind: 'same' });
  });

  it('has its own sentence when nothing happened, whatever happened before', () => {
    expect(tileLine(0, 40)).toEqual({ kind: 'zero' });
    expect(tileLine(0, 0)).toEqual({ kind: 'zero' });
  });

  it('says there is nothing to compare with when the period before was empty', () => {
    expect(tileLine(12, 0)).toEqual({ kind: 'noBefore' });
  });

  it('says the data is not measured, before anything else', () => {
    expect(tileLine(0, 0, false)).toEqual({ kind: 'notMeasured' });
    expect(tileLine(5, 3, false)).toEqual({ kind: 'notMeasured' });
  });
});

describe("a bucket's time", () => {
  const at = new Date(2026, 10, 29, 20, 30);

  it('is two clock times for an hour and a day', () => {
    expect(bucketSpan(at, 1800, '24h', false, 'now')).toBe('20:30 – 21:00');
    expect(bucketSpan(at, 120, '1h', false, 'now')).toBe('20:30 – 20:32');
  });

  it('ends with the word for now while it is under way', () => {
    expect(bucketSpan(at, 1800, '24h', true, 'now')).toBe('20:30 – now');
  });

  it('carries the day for a week, and calls midnight 24:00', () => {
    const evening = new Date(2026, 10, 29, 18, 0);
    const span = bucketSpan(evening, 6 * 3600, '7d', false, 'now');

    expect(span).toMatch(/29/u);
    expect(span.endsWith('18:00 – 24:00')).toBe(true);
  });

  it('is the date alone for a month', () => {
    const day = new Date(2026, 10, 29);

    expect(bucketSpan(day, 86_400, '30d', false, 'now')).toMatch(/29/u);
    expect(bucketSpan(day, 86_400, '30d', false, 'now')).not.toMatch(/:/u);
    expect(bucketSpan(day, 86_400, '30d', true, 'now').endsWith('– now')).toBe(true);
  });
});
