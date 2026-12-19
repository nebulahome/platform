/**
 * The automations an empty house is offered to start from: lights at sunset, the heating off
 * while a window is open, goodnight. Each opens the editor with its name, icon, description and
 * blocks already there, unsaved, to be pointed at the house's own entities.
 */
import { parseEntityId, type AutomationDefinition } from '@nebulahome/contracts';

import { defineMessage, type Message } from '@/i18n/messages';

/** Which starter. */
export type StarterKey = 'sunset' | 'window' | 'goodnight';

/** One starter. */
export type Starter = {
  readonly key: StarterKey;
  readonly name: Message;
  readonly description: Message;

  /** A catalogue icon id, and the glyph its tile shows. */
  readonly icon: 'sun' | 'thermometer' | 'moon';
  readonly definition: AutomationDefinition;
};

/**
 * A Set entity block sending one command.
 *
 * @param entityId - The entity.
 * @param capability - The capability.
 * @param params - The command body.
 * @returns The block.
 */
function command(
  entityId: string,
  capability: string,
  params: Readonly<Record<string, unknown>>,
): AutomationDefinition['then'][number] {
  return {
    type: 'command',
    target: { kind: 'entity', entityId: parseEntityId(entityId) },
    onFailure: 'partial',
    commands: [{ capability, params }],
  };
}

/** The three starters, in the order the empty house shows them. */
export const STARTERS: readonly Starter[] = [
  {
    key: 'sunset',
    name: defineMessage('automationList.starters.sunset', 'Lights on at sunset'),
    description: defineMessage(
      'automationList.starters.sunsetNote',
      'The floor lamp and the hallway light come on at sunset.',
    ),
    icon: 'sun',
    definition: {
      triggers: [{ type: 'sun', event: 'sunset', offsetMinutes: 0 }],
      if: [],
      then: [
        command('light.floor_lamp', 'on_off', { command: 'turn_on' }),
        command('light.hallway', 'level', { command: 'set_level', level: 40 }),
      ],
    },
  },
  {
    key: 'window',
    name: defineMessage('automationList.starters.window', 'Window open, heating off'),
    description: defineMessage(
      'automationList.starters.windowNote',
      'The heating stops while the living room window is open.',
    ),
    icon: 'thermometer',
    definition: {
      triggers: [
        {
          type: 'entity',
          target: { kind: 'entity', entityId: parseEntityId('binary_sensor.living_room_window') },
          change: { kind: 'state', to: 'open' },
          forMs: 60_000,
        },
      ],
      if: [],
      then: [
        command('climate.living_room', 'thermostat', { command: 'set_mode', mode: 'off' }),
        {
          type: 'wait_for',
          conditions: [
            {
              type: 'entity',
              target: {
                kind: 'entity',
                entityId: parseEntityId('binary_sensor.living_room_window'),
              },
              members: 'all',
              match: { kind: 'state', states: ['closed'] },
            },
          ],
          timeoutMs: 7_200_000,
        },
        command('climate.living_room', 'thermostat', { command: 'set_mode', mode: 'heat' }),
      ],
    },
  },
  {
    key: 'goodnight',
    name: defineMessage('automationList.starters.goodnight', 'Goodnight'),
    description: defineMessage(
      'automationList.starters.goodnightNote',
      'Everything off at 23:30, a dim light on the stairs.',
    ),
    icon: 'moon',
    definition: {
      triggers: [{ type: 'time', at: { kind: 'clock', time: '23:30' } }],
      if: [],
      then: [
        { type: 'scene', sceneKey: 'all_off' },
        command('light.stairs', 'level', { command: 'set_level', level: 10 }),
        { type: 'wait_duration', durationMs: 120_000 },
        command('light.stairs', 'on_off', { command: 'turn_off' }),
      ],
    },
  },
];
