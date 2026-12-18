import { describe, expect, it } from 'vitest';

import { sunDayOf, sunHourToday } from '@/routes/library/automation-tree/panel/now/use-house-now';

/** Milan, on a winter afternoon. */
const MILAN = { latitude: 45.46, longitude: 9.19 };
const NOW = new Date('2026-12-18T13:00:00Z');

describe('the sun today, on the house clock', () => {
  it('finds sunset, before and with an offset', () => {
    const sunset = sunHourToday({ event: 'sunset' }, MILAN, NOW, 'Europe/Rome');
    const before = sunHourToday({ event: 'sunset', offsetMinutes: -15 }, MILAN, NOW, 'Europe/Rome');

    expect(sunset).toBeCloseTo(16 + 41 / 60, 1);
    expect(before).toBeCloseTo((sunset ?? 0) - 0.25, 2);
  });

  it('gives the day its rise, set and peak', () => {
    const day = sunDayOf(MILAN, NOW, 'Europe/Rome');

    expect(day?.rise).toBeGreaterThan(7.5);
    expect(day?.set).toBeLessThan(17);
    expect(day?.peak).toBeGreaterThan(15);
  });
});
