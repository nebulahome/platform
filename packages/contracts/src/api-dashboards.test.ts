import { describe, expect, it } from 'vitest';

import {
  DASHBOARD_CARDS_MAXIMUM,
  DASHBOARD_LAYOUT_VERSION,
  dashboardActivityCardSchema,
  dashboardCreateSchema,
  dashboardDocumentSchema,
  dashboardFileName,
  dashboardLayoutSchema,
  dashboardListCardSchema,
  dashboardRoomCardSchema,
  dashboardTogetherCardSchema,
  dashboardUpdateSchema,
  TOGETHER_DOMAINS,
  toDashboardDocument,
} from './api-dashboards.js';

/**
 * A light card, for tests that vary where it sits.
 *
 * @param id - Its identifier.
 * @param x - Its column.
 * @param y - Its row.
 * @param w - How many columns it spans.
 * @param h - How many rows it spans.
 * @returns The card.
 */
function light(id: string, x: number, y: number, w = 1, h = 2): Record<string, unknown> {
  return {
    id,
    type: 'entity',
    x,
    y,
    w,
    h,
    entityId: 'light.kitchen_ceiling',
    title: null,
    icon: null,
    range: null,
  };
}

/**
 * A container holding the given cards.
 *
 * @param cards - What it holds.
 * @param w - How many columns it spans.
 * @param h - How many rows it spans, heading included.
 * @returns The card.
 */
function box(cards: Record<string, unknown>[], w = 4, h = 3): Record<string, unknown> {
  return {
    id: 'container01',
    type: 'container',
    x: 0,
    y: 0,
    w,
    h,
    title: 'Ground floor',
    icon: 'house',
    cards,
  };
}

/**
 * The messages a layout is refused with.
 *
 * @param layout - The candidate document.
 * @returns Every issue's message, or an empty list when it is accepted.
 */
function problems(layout: unknown): string[] {
  const result = dashboardLayoutSchema.safeParse(layout);

  return result.success ? [] : result.error.issues.map((issue) => issue.message);
}

describe('dashboardLayoutSchema', () => {
  it('accepts cards side by side and a container holding its own', () => {
    const layout = {
      cards: [
        light('lightaaaa', 0, 0),
        light('lightbbbb', 1, 0, 2, 2),
        {
          id: 'clock0001',
          type: 'clock',
          x: 3,
          y: 0,
          w: 1,
          h: 1,
          showSeconds: false,
          showDate: true,
        },
        { ...box([light('lightcccc', 0, 0), light('lightdddd', 1, 0)]), y: 2 },
      ],
    };

    expect(problems(layout)).toEqual([]);
  });

  it('accepts an energy card with only a grid meter, and fills in the sign switches', () => {
    const energy = {
      id: 'energy0001',
      type: 'energy',
      x: 0,
      y: 0,
      w: 2,
      h: 3,
      title: null,
      solarPower: null,
      batteryPower: null,
      batteryLevel: null,
      gridPower: 'sensor.grid_power',
      homePower: null,
    };
    const parsed = dashboardLayoutSchema.parse({ cards: [energy] });

    expect(parsed.cards[0]).toMatchObject({
      type: 'energy',
      isGridImportPositive: true,
      isBatteryDischargePositive: true,
    });
  });

  it('refuses a card that runs past the fourth column', () => {
    expect(problems({ cards: [light('lightaaaa', 3, 0, 2, 2)] })).toEqual([
      'Card lightaaaa runs past the 4 columns it sits in',
    ]);
  });

  it('refuses two cards on the same cell', () => {
    expect(problems({ cards: [light('lightaaaa', 0, 0), light('lightbbbb', 0, 1)] })).toEqual([
      'Cards lightaaaa and lightbbbb cover the same cells',
    ]);
  });

  it('measures a container by its own width, not the page', () => {
    // Two columns wide, so a card at its second column already fills it.
    const layout = { cards: [box([light('lightaaaa', 1, 0, 2, 2)], 2)] };

    expect(problems(layout)).toEqual(['Card lightaaaa runs past the 2 columns it sits in']);
  });

  it('refuses a container shorter than what it holds, heading row included', () => {
    const layout = { cards: [box([light('lightaaaa', 0, 0, 1, 2)], 4, 2)] };

    expect(problems(layout)).toEqual(['Container container01 is shorter than the cards it holds']);
  });

  it('refuses a container inside a container', () => {
    const layout = { cards: [box([{ ...box([]), id: 'container02' }], 4, 4)] };

    expect(problems(layout).length).toBeGreaterThan(0);
  });

  it('refuses the same id twice, even across a container', () => {
    const layout = {
      cards: [light('lightaaaa', 0, 0), { ...box([light('lightaaaa', 0, 0)]), y: 2 }],
    };

    expect(problems(layout)).toEqual(['Card id lightaaaa is used twice']);
  });

  it('counts the cards inside containers towards the limit', () => {
    const inside = [...Array.from({ length: DASHBOARD_CARDS_MAXIMUM }).keys()].map((index) =>
      light(`card${String(index).padStart(4, '0')}`, index % 4, Math.floor(index / 4) * 2),
    );
    const layout = { cards: [box(inside, 4, 101)] };

    expect(problems(layout)).toContain('A dashboard holds at most 200 cards');
  });

  it('refuses an entity card without a well-formed address', () => {
    expect(
      problems({ cards: [{ ...light('lightaaaa', 0, 0), entityId: 'Kitchen' }] }),
    ).toHaveLength(1);
  });
});

describe('dashboardCreateSchema', () => {
  it('needs only a name', () => {
    expect(dashboardCreateSchema.parse({ name: '  Home ' })).toEqual({ name: 'Home' });
  });

  it('refuses a blank name', () => {
    expect(dashboardCreateSchema.safeParse({ name: '   ' }).success).toBe(false);
  });

  it('takes the people to show it to, each once', () => {
    const person = '018f1c2e-4a5b-7c8d-9e0f-1a2b3c4d5e70';

    expect(dashboardCreateSchema.parse({ name: 'Home', userIds: [person] }).userIds).toEqual([
      person,
    ]);
    expect(
      dashboardCreateSchema.safeParse({ name: 'Home', userIds: [person, person] }).success,
    ).toBe(false);
  });
});

describe('dashboardUpdateSchema', () => {
  it('refuses a change that changes nothing', () => {
    expect(dashboardUpdateSchema.safeParse({}).success).toBe(false);
  });

  it('takes a whole layout', () => {
    const body = dashboardUpdateSchema.parse({ layout: { cards: [light('lightaaaa', 0, 0)] } });

    expect(body.layout?.cards).toHaveLength(1);
  });

  it('takes an empty assignment, which shows it to nobody', () => {
    expect(dashboardUpdateSchema.parse({ userIds: [] })).toEqual({ userIds: [] });
  });
});

describe('target-based dashboard cards', () => {
  const base = { x: 0, y: 0, w: 2, h: 2 };

  it('uses climate instead of thermostat in TOGETHER_DOMAINS', () => {
    expect(TOGETHER_DOMAINS).toEqual(['light', 'switch', 'cover', 'lock', 'climate']);
  });

  it('validates together cards with group targets and allowed domains only', () => {
    expect(
      dashboardTogetherCardSchema.safeParse({
        ...base,
        id: 'together1',
        type: 'together',
        target: { kind: 'area', areaKey: 'kitchen', domain: 'climate', exclude: [] },
        title: null,
        icon: null,
      }).success,
    ).toBe(true);

    expect(
      dashboardTogetherCardSchema.safeParse({
        ...base,
        id: 'together1',
        type: 'together',
        target: { kind: 'entity', entityId: 'light.kitchen' },
        title: null,
        icon: null,
      }).success,
    ).toBe(false);

    expect(
      dashboardTogetherCardSchema.safeParse({
        ...base,
        id: 'together1',
        type: 'together',
        target: { kind: 'area', areaKey: 'kitchen', domain: 'sensor', exclude: [] },
        title: null,
        icon: null,
      }).success,
    ).toBe(false);
  });

  it('validates activity and list card targets and their entity caps', () => {
    const ids = (count: number) =>
      Array.from({ length: count }, (unused, index) => `light.l${String(index)}`);

    expect(
      dashboardActivityCardSchema.safeParse({
        ...base,
        id: 'activity1',
        type: 'activity',
        target: { kind: 'entities', entityIds: ids(32) },
        title: null,
      }).success,
    ).toBe(true);
    expect(
      dashboardActivityCardSchema.safeParse({
        ...base,
        id: 'activity1',
        type: 'activity',
        target: { kind: 'entities', entityIds: ids(33) },
        title: null,
      }).success,
    ).toBe(false);

    expect(
      dashboardListCardSchema.safeParse({
        ...base,
        id: 'list00001',
        type: 'list',
        target: null,
        title: null,
        icon: null,
      }).success,
    ).toBe(true);
    expect(
      dashboardListCardSchema.safeParse({
        ...base,
        id: 'list00001',
        type: 'list',
        target: { kind: 'entities', entityIds: ids(12) },
        title: null,
        icon: null,
      }).success,
    ).toBe(true);
    expect(
      dashboardListCardSchema.safeParse({
        ...base,
        id: 'list00001',
        type: 'list',
        target: { kind: 'entities', entityIds: ids(13) },
        title: null,
        icon: null,
      }).success,
    ).toBe(false);

    expect(
      dashboardRoomCardSchema.safeParse({
        ...base,
        id: 'room00001',
        type: 'room',
        areaKey: '   ',
        title: null,
        icon: null,
      }).success,
    ).toBe(false);
  });
});

describe('the dashboard file', () => {
  const dashboard = {
    id: '018f1c2e-4a5b-7c8d-9e0f-1a2b3c4d5e6f',
    name: 'Home',
    icon: 'house',
    layout: { cards: [] },
    layoutVersion: DASHBOARD_LAYOUT_VERSION,
    userIds: ['018f1c2e-4a5b-7c8d-9e0f-1a2b3c4d5e70'],
    createdAt: new Date('2026-09-24T08:00:00.000Z'),
    updatedAt: new Date('2026-09-24T09:00:00.000Z'),
  };

  it('keeps only what means the same in another house', () => {
    const document = toDashboardDocument(dashboard);

    expect(document).toEqual({
      format: 'nebula-home/dashboard',
      version: 2,
      name: 'Home',
      icon: 'house',
      layout: { cards: [] },
    });
    expect(dashboardDocumentSchema.parse(JSON.parse(JSON.stringify(document)))).toEqual(document);
  });

  it('refuses version 1 dashboard files', () => {
    const result = dashboardDocumentSchema.safeParse({
      ...toDashboardDocument(dashboard),
      version: 1,
    });

    expect(result.success).toBe(false);
  });

  it('refuses JSON that is not a dashboard file', () => {
    const result = dashboardDocumentSchema.safeParse({
      ...toDashboardDocument(dashboard),
      format: 'scene',
    });

    expect(result.success).toBe(false);
  });

  it('names a file from a newer platform as such', () => {
    const result = dashboardDocumentSchema.safeParse({
      ...toDashboardDocument(dashboard),
      version: 7,
    });

    expect(result.success ? [] : result.error.issues.map((issue) => issue.message)).toEqual([
      'Made by a newer NebulaHome (format 7): update to import it',
    ]);
  });

  it('is named after the dashboard, accents folded', () => {
    expect(dashboardFileName('Soggiorno è  Cucina!')).toBe('soggiorno-e-cucina.dashboard.json');
    expect(dashboardFileName('★★★')).toBe('dashboard.dashboard.json');
  });
});
