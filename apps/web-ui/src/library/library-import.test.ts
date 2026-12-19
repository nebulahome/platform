import { describe, expect, it } from 'vitest';

import type { ImportedAutomation } from '@/library/ha-import';
import { missingOfAutomations, renameReferences } from '@/library/library-import';

const SAMPLE: ImportedAutomation = {
  key: 'evening',
  name: 'Evening',
  description: '',
  mode: 'single',
  maxRuntimeMs: 60_000,
  isEnabled: true,
  definition: {
    triggers: [
      {
        type: 'entity',
        target: { kind: 'area', areaKey: 'old_kitchen', domain: 'binary_sensor', exclude: [] },
        change: { kind: 'state', to: 'on' },
      },
    ],
    if: [
      {
        type: 'entity',
        target: { kind: 'tag', tagKey: 'old_night', domain: 'light', exclude: [] },
        members: 'all',
        match: { kind: 'state', states: ['on'] },
      },
    ],
    then: [
      {
        type: 'command',
        target: {
          kind: 'entities',
          entityIds: ['light.gone_a', 'light.kept'],
          domain: 'light',
        },
        onFailure: 'partial',
        commands: [{ capability: 'level', params: { command: 'set_level', level: 50 } }],
      },
      {
        type: 'command',
        target: { kind: 'area', areaKey: 'old_kitchen', domain: 'light', exclude: [] },
        onFailure: 'partial',
        commands: [{ capability: 'on_off', params: { command: 'turn_off' } }],
      },
    ],
  },
};

describe('missingOfAutomations', () => {
  it('gathers missing entities with command capabilities alongside missing areas and tags', () => {
    const missing = missingOfAutomations([SAMPLE], {
      entity: (id) => id === 'light.kept',
      area: () => false,
      tag: () => false,
    });

    expect(missing).toEqual({
      entities: [{ entityId: 'light.gone_a', uses: 1, capabilities: ['level'] }],
      areas: [{ key: 'old_kitchen', uses: 2 }],
      tags: [{ key: 'old_night', uses: 1 }],
    });
  });
});

describe('renameReferences', () => {
  it('renames entities, areas, and tags across an automation definition', () => {
    const [renamed] = renameReferences([SAMPLE], {
      entities: new Map([['light.gone_a', 'light.hall']]),
      areas: new Map([['old_kitchen', 'kitchen']]),
      tags: new Map([['old_night', 'night']]),
    });

    const json = JSON.stringify(renamed?.definition);
    expect(json).toContain('light.hall');
    expect(json).not.toContain('light.gone_a');
    expect(json).toContain('"areaKey":"kitchen"');
    expect(json).not.toContain('old_kitchen');
    expect(json).toContain('"tagKey":"night"');
    expect(json).not.toContain('old_night');
  });
});
