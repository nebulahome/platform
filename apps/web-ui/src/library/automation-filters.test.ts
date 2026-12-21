/**
 * Whether an automation belongs under a filter.
 */
import { describe, expect, it } from 'vitest';

import { entityIdSchema, type AutomationView } from '@nebulahome/contracts';

import {
  AUTOMATION_FILTER_CODEC,
  automationChoices,
  automationFacetCount,
  countAutomationStandings,
  matchesAutomationFilter,
  OPEN_AUTOMATION_FILTER,
  sortAutomations,
  triggerTypesOf,
} from './automation-filters';

/**
 * An entity address, as the type system insists on having one.
 *
 * @param value - The address.
 * @returns The same address, as an address.
 */
const entity = (value: string) => entityIdSchema.parse(value);

/** A rule that says something. */
const AUTOMATION: AutomationView = {
  id: '00000000-0000-4000-8000-000000000001',
  key: 'evening_lights',
  name: 'Evening lights',
  description: 'Hallway at dusk',
  definition: {
    triggers: [{ type: 'sun', event: 'sunset', offsetMinutes: -15 }],
    if: [
      {
        type: 'entity',
        target: { kind: 'entity', entityId: entity('person.mattia') },
        members: 'all',
        match: { kind: 'state', states: ['home'] },
      },
    ],
    then: [
      {
        type: 'command',
        target: { kind: 'entity', entityId: entity('light.hallway_ceiling') },
        onFailure: 'partial',
        commands: [{ capability: 'on_off', params: {} }],
      },
    ],
  },
  mode: 'single',
  maxRuntimeMs: 300_000,
  isEnabled: true,
  lastTriggeredAt: null,
  lastRun: null,
  icon: null,
  recentRuns: [],
  missing: { entities: [], areas: [], tags: [] },
};

describe('matchesAutomationFilter', () => {
  it('admits everything under the open filter', () => {
    expect(matchesAutomationFilter(AUTOMATION, OPEN_AUTOMATION_FILTER)).toBe(true);
  });

  it('matches the name, the key and the description', () => {
    expect(
      matchesAutomationFilter(AUTOMATION, { ...OPEN_AUTOMATION_FILTER, search: 'evening' }),
    ).toBe(true);
    expect(
      matchesAutomationFilter(AUTOMATION, { ...OPEN_AUTOMATION_FILTER, search: 'evening_lights' }),
    ).toBe(true);
    expect(
      matchesAutomationFilter(AUTOMATION, { ...OPEN_AUTOMATION_FILTER, search: 'hallway at' }),
    ).toBe(true);
    expect(
      matchesAutomationFilter(AUTOMATION, { ...OPEN_AUTOMATION_FILTER, search: 'porch' }),
    ).toBe(false);
  });

  it('narrows by standing and by mode', () => {
    expect(
      matchesAutomationFilter(AUTOMATION, { ...OPEN_AUTOMATION_FILTER, statuses: ['off'] }),
    ).toBe(false);
    expect(
      matchesAutomationFilter(AUTOMATION, { ...OPEN_AUTOMATION_FILTER, statuses: ['enabled'] }),
    ).toBe(true);
    expect(
      matchesAutomationFilter(
        { ...AUTOMATION, isEnabled: false },
        { ...OPEN_AUTOMATION_FILTER, statuses: ['off'] },
      ),
    ).toBe(true);
    expect(
      matchesAutomationFilter(AUTOMATION, { ...OPEN_AUTOMATION_FILTER, mode: 'restart' }),
    ).toBe(false);
    expect(matchesAutomationFilter(AUTOMATION, { ...OPEN_AUTOMATION_FILTER, mode: 'single' })).toBe(
      true,
    );
  });

  it('narrows by a trigger kind present in the definition, read as a save would lift it', () => {
    // Stored as a solar time, which is a Sun trigger now.
    expect(
      matchesAutomationFilter(AUTOMATION, { ...OPEN_AUTOMATION_FILTER, triggerType: 'sun' }),
    ).toBe(true);
    expect(
      matchesAutomationFilter(AUTOMATION, { ...OPEN_AUTOMATION_FILTER, triggerType: 'time' }),
    ).toBe(false);
    expect(
      matchesAutomationFilter(AUTOMATION, { ...OPEN_AUTOMATION_FILTER, triggerType: 'entity' }),
    ).toBe(false);
  });

  it('reads trigger kinds from a definition', () => {
    const treeShaped: AutomationView = {
      ...AUTOMATION,
      definition: {
        triggers: [
          {
            type: 'entity',
            target: { kind: 'entity', entityId: entity('binary_sensor.hallway_motion') },
            change: { kind: 'state', to: 'on' },
          },
          { type: 'manual' },
        ],
        then: [{ type: 'stop' }],
      },
    };

    expect(
      matchesAutomationFilter(treeShaped, { ...OPEN_AUTOMATION_FILTER, triggerType: 'manual' }),
    ).toBe(true);
    expect(
      matchesAutomationFilter(treeShaped, { ...OPEN_AUTOMATION_FILTER, triggerType: 'entity' }),
    ).toBe(true);
    expect(
      matchesAutomationFilter(treeShaped, { ...OPEN_AUTOMATION_FILTER, triggerType: 'event' }),
    ).toBe(false);
  });
});

describe('the standings', () => {
  /**
   * The automation with a run on record.
   *
   * @param result - How the run ended.
   * @returns The automation.
   */
  const ran = (result: 'success' | 'failed' | 'timeout'): AutomationView => ({
    ...AUTOMATION,
    lastTriggeredAt: new Date('2026-11-20T18:00:00Z'),
    lastRun: {
      id: '00000000-0000-4000-8000-0000000000a1',
      time: new Date('2026-11-20T18:00:00Z'),
      finishedAt: new Date('2026-11-20T18:00:01Z'),
      result,
    },
  });

  it('reads Never run from the run on record, not from when it last fired', () => {
    const fired = { ...AUTOMATION, lastTriggeredAt: new Date('2026-11-20T18:00:00Z') };
    const never = { ...OPEN_AUTOMATION_FILTER, statuses: ['never' as const] };

    expect(matchesAutomationFilter(fired, never)).toBe(true);
    expect(matchesAutomationFilter(ran('success'), never)).toBe(false);
  });

  it('counts a failed or timed-out last run as failed', () => {
    const failed = { ...OPEN_AUTOMATION_FILTER, statuses: ['failed' as const] };

    expect(matchesAutomationFilter(ran('failed'), failed)).toBe(true);
    expect(matchesAutomationFilter(ran('timeout'), failed)).toBe(true);
    expect(matchesAutomationFilter(ran('success'), failed)).toBe(false);
    expect(matchesAutomationFilter(AUTOMATION, failed)).toBe(false);
  });

  it('lets through a rule standing any of the ticked ways', () => {
    const offOrFailed = {
      ...OPEN_AUTOMATION_FILTER,
      statuses: ['off' as const, 'failed' as const],
    };

    expect(matchesAutomationFilter(ran('failed'), offOrFailed)).toBe(true);
    expect(matchesAutomationFilter(AUTOMATION, offOrFailed)).toBe(false);
  });

  it('counts each standing, a rule in more than one', () => {
    expect(
      countAutomationStandings([AUTOMATION, ran('timeout'), { ...AUTOMATION, isEnabled: false }]),
    ).toEqual({ enabled: 2, off: 1, paused: 0, never: 2, failed: 1 });
  });

  it('matches and counts automations paused because their creator was deactivated', () => {
    const pausedRule = {
      ...AUTOMATION,
      isEnabled: false,
      pausedReason: 'creator_deactivated' as const,
    };

    expect(
      matchesAutomationFilter(pausedRule, {
        ...OPEN_AUTOMATION_FILTER,
        statuses: ['paused' as const],
      }),
    ).toBe(true);
    expect(countAutomationStandings([AUTOMATION, pausedRule]).paused).toBe(1);
  });
});

describe('Missing', () => {
  it('shows only the rules naming an entity, area, or tag the house does not have', () => {
    const missing = { ...OPEN_AUTOMATION_FILTER, isMissing: true };

    expect(matchesAutomationFilter(AUTOMATION, missing)).toBe(false);
    expect(
      matchesAutomationFilter(
        { ...AUTOMATION, missing: { entities: [entity('light.porch')], areas: [], tags: [] } },
        missing,
      ),
    ).toBe(true);
    expect(
      matchesAutomationFilter(
        { ...AUTOMATION, missing: { entities: [], areas: ['gone_room'], tags: [] } },
        missing,
      ),
    ).toBe(true);
  });
});

describe('sortAutomations', () => {
  /**
   * A run on record, at an hour of the day.
   *
   * @param hour - The hour.
   * @returns The run.
   */
  const ranAt = (hour: number): AutomationView['lastRun'] => ({
    id: '00000000-0000-4000-8000-0000000000aa',
    time: new Date(`2026-11-24T${String(hour).padStart(2, '0')}:00:00.000Z`),
    finishedAt: null,
    result: 'success',
  });
  const porch: AutomationView = {
    ...AUTOMATION,
    name: 'Porch',
    mode: 'restart',
    isEnabled: false,
    lastRun: ranAt(8),
  };
  const attic: AutomationView = {
    ...AUTOMATION,
    name: 'Attic',
    mode: 'queued',
    lastRun: ranAt(20),
  };
  const bath: AutomationView = { ...AUTOMATION, name: 'Bath', mode: 'queued' };
  const all = [porch, attic, bath];

  /**
   * The names, in the order a sort gives.
   *
   * @param sorted - The sorted automations.
   * @returns Their names.
   */
  const names = (sorted: readonly AutomationView[]) => sorted.map((each) => each.name);

  it('sorts by name either way', () => {
    expect(names(sortAutomations(all, 'name', 'asc'))).toEqual(['Attic', 'Bath', 'Porch']);
    expect(names(sortAutomations(all, 'name', 'desc'))).toEqual(['Porch', 'Bath', 'Attic']);
  });

  it('sorts by the mode as it reads, ties by name', () => {
    expect(names(sortAutomations(all, 'mode', 'asc'))).toEqual(['Attic', 'Bath', 'Porch']);
    expect(names(sortAutomations(all, 'mode', 'desc'))).toEqual(['Porch', 'Attic', 'Bath']);
  });

  it('puts the latest run first, and one that never ran last either way', () => {
    expect(names(sortAutomations(all, 'run', 'asc'))).toEqual(['Attic', 'Porch', 'Bath']);
    expect(names(sortAutomations(all, 'run', 'desc'))).toEqual(['Porch', 'Attic', 'Bath']);
  });

  it('puts the ones on first, ties by name', () => {
    expect(names(sortAutomations(all, 'enabled', 'asc'))).toEqual(['Attic', 'Bath', 'Porch']);
    expect(names(sortAutomations(all, 'enabled', 'desc'))).toEqual(['Porch', 'Attic', 'Bath']);
  });
});

describe('automationChoices', () => {
  it('offers only the modes and trigger kinds in use, in the schema order', () => {
    const manual: AutomationView = {
      ...AUTOMATION,
      mode: 'queued',
      definition: { triggers: [{ type: 'manual' }], then: [{ type: 'stop' }] },
    };

    expect(automationChoices([manual, AUTOMATION])).toEqual({
      modes: ['single', 'queued'],
      triggers: ['sun', 'manual'],
    });
  });
});

describe('AUTOMATION_FILTER_CODEC', () => {
  it('keeps every facet in the address and reads it back', () => {
    const filter = {
      search: 'porch',
      statuses: ['enabled' as const, 'failed' as const],
      mode: 'queued' as const,
      triggerType: 'calendar' as const,
      isMissing: true,
    };
    const params = new URLSearchParams(AUTOMATION_FILTER_CODEC.write(filter));

    expect(params.get('status')).toBe('enabled,failed');
    expect(AUTOMATION_FILTER_CODEC.read(params)).toEqual(filter);
    expect(automationFacetCount(filter)).toBe(4);
  });

  it('writes nothing for the open filter and reads an old or unknown value as any', () => {
    expect(AUTOMATION_FILTER_CODEC.write(OPEN_AUTOMATION_FILTER)).toEqual({});
    expect(
      AUTOMATION_FILTER_CODEC.read(new URLSearchParams('status=any&mode=any&trigger=nonsense')),
    ).toEqual(OPEN_AUTOMATION_FILTER);
  });
});

describe('triggerTypesOf', () => {
  it('returns nothing for a document it cannot read', () => {
    expect(triggerTypesOf({ nonsense: true })).toEqual([]);
    expect(triggerTypesOf(null)).toEqual([]);
  });
});
