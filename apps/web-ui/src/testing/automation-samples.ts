/**
 * "Every block": a sample automation that holds one block of each kind, so every panel of the tree
 * editor can be tried in the gallery. Ported from the mockup's sample of the same name, in the
 * contract's shape. Gallery data only: it is never shipped.
 *
 * The entities it names are built the way the entity lab builds them, from the contracts: every
 * capability their domain may have, each with sample params, so a Set entity block shows every
 * card such a device could offer. Its Set entity commands come from the cards' own defaults.
 */
import {
  DOMAIN_CAPABILITIES,
  entityIdSchema,
  type AutomationDefinition,
  type CapabilityName,
  type CommandStep,
  type EntityDomain,
  type EntityView,
  type JsonValue,
} from '@nebulahome/contracts';

import {
  cardNew,
  type CardContext,
  type CardKey,
} from '@/routes/library/automation-tree/panel/set-entity/cards';
import { buildRow, initialRows, withCapability, type LabRow } from '@/testing/entity-lab/lab-model';
import { sampleValue } from '@/testing/entity-lab/sample';
import { capabilityFields, type SchemaField } from '@/testing/entity-lab/schema-fields';

/** The house's time zone in the samples. */
export const SAMPLE_TIME_ZONE = 'Europe/Rome';

/** The calendar the calendar trigger watches. */
export const SAMPLE_CALENDAR_ID = '00000000-0000-4000-8000-0000000000ca';

/** The webhook the webhook trigger answers. */
const SAMPLE_HOOK_ID = '3f9c2e17b4d44e0f9c8a6b5d2e1f0a97';

/** The weekdays and the weekend, as the contract names them. */
const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'] as const;
const WEEKEND = ['saturday', 'sunday'] as const;

/** One entity of the sample house: its address, its name, and which must-have capability it is. */
type SampleEntity = {
  readonly id: string;
  readonly name: string;
  readonly oneOf?: CapabilityName;
};

/** Every entity the sample names. */
const SAMPLE_ENTITIES: readonly SampleEntity[] = [
  { id: 'binary_sensor.front_door', name: 'Front door contact' },
  { id: 'binary_sensor.hall_presence', name: 'Hall presence' },
  { id: 'sensor.outdoor_temperature', name: 'Outdoor temperature', oneOf: 'sensor_numeric' },
  { id: 'sensor.power_meter', name: 'Power meter', oneOf: 'sensor_numeric' },
  { id: 'sensor.living_room_lux', name: 'Living room lux', oneOf: 'sensor_numeric' },
  { id: 'sensor.hall_display_text', name: 'Hall display', oneOf: 'sensor_text' },
  { id: 'time.wake_up', name: 'Wake up', oneOf: 'time_of_day' },
  { id: 'time.holiday_start', name: 'Holiday start', oneOf: 'date' },
  { id: 'time.next_delivery', name: 'Next delivery', oneOf: 'datetime' },
  { id: 'event.hall_button', name: 'Hall button' },
  { id: 'device_tracker.anna_phone', name: "Anna's phone" },
  { id: 'select.house_mode', name: 'House mode' },
  { id: 'number.boiler_target', name: 'Boiler target' },
  { id: 'light.living_room_ceiling', name: 'Living room ceiling' },
  { id: 'light.floor_lamp', name: 'Floor lamp' },
  { id: 'light.garden', name: 'Garden lights' },
  { id: 'light.stairs', name: 'Stairs' },
  { id: 'light.hall', name: 'Hall light' },
  { id: 'cover.living_room_blinds', name: 'Living room blinds' },
  { id: 'cover.kitchen_blinds', name: 'Kitchen blinds' },
  { id: 'lock.front_door', name: 'Front door' },
  { id: 'climate.living_room', name: 'Living room thermostat' },
  { id: 'media_player.kitchen_speaker', name: 'Kitchen speaker' },
  { id: 'vacuum.robot', name: 'Robot vacuum' },
  { id: 'lawn_mower.garden', name: 'Garden mower' },
  { id: 'fan.bedroom', name: 'Bedroom fan' },
  { id: 'camera.porch', name: 'Porch camera' },
  { id: 'button.garden_gate', name: 'Garden gate' },
  { id: 'update.hub_firmware', name: 'Hub firmware' },
  { id: 'custom.pool_pump', name: 'Pool pump' },
];

/**
 * A lab row of a domain with every capability it may have, every device limit and every list of
 * its state filled in and every flag on: a device that offers every card it could.
 *
 * @param domain - The domain.
 * @param oneOf - Which of its must-have capabilities; the first when not given.
 * @returns The row.
 * @throws {Error} When the domain has no such capability.
 */
export function fullRow(domain: EntityDomain, oneOf?: CapabilityName): LabRow {
  const first = initialRows(domain).find(
    (row) => oneOf === undefined || row.capabilities.includes(oneOf),
  );

  if (first === undefined) {
    throw new Error(`No ${String(oneOf)} on a ${domain}`);
  }

  const declared = DOMAIN_CAPABILITIES[domain].may.reduce(
    (built, capability) => withCapability(built, capability, true),
    first,
  );
  /**
   * A field's value with every list filled and every flag on.
   *
   * @param field - The field.
   * @returns Its value.
   */
  const full = (field: SchemaField): unknown =>
    field.kind.type === 'boolean'
      ? true
      : sampleValue(field.kind.type === 'list' ? { ...field, hasDefault: false } : field);
  return {
    ...declared,
    params: Object.fromEntries(
      declared.capabilities.map((capability) => [
        capability,
        Object.fromEntries(
          capabilityFields(capability)
            .params.map((field) => [field.key, full(field)])
            .filter(([, value]) => value !== undefined),
        ),
      ]),
    ),
    state: Object.fromEntries(
      declared.capabilities.map((capability) => [
        capability,
        {
          ...declared.state[capability],
          ...Object.fromEntries(
            capabilityFields(capability)
              .state.filter((field) => field.kind.type === 'list')
              .map((field) => [field.key, full(field)]),
          ),
        },
      ]),
    ),
  };
}

/**
 * An entity of the sample house, with every capability its domain may have.
 *
 * @param sample - Which entity.
 * @param now - The time now.
 * @returns The entity.
 */
function sampleEntity(sample: SampleEntity, now: number): EntityView {
  const domain = sample.id.slice(0, sample.id.indexOf('.')) as EntityDomain;

  return {
    ...buildRow(fullRow(domain, sample.oneOf), now).entity,
    entityId: entityIdSchema.parse(sample.id),
    name: sample.name,
  };
}

/**
 * The stored number of an alias, which takes the Stored value card.
 *
 * @param now - The time now.
 * @returns The entity.
 */
function storedNumber(now: number): EntityView {
  return {
    ...sampleEntity(
      { id: 'sensor.guests_tonight', name: 'Guests tonight', oneOf: 'sensor_numeric' },
      now,
    ),
    entityId: entityIdSchema.parse('alias.guests_tonight'),
  };
}

/**
 * Every entity the sample names.
 *
 * @param now - The time now.
 * @returns The entities.
 */
export function everyBlockEntities(now: number): EntityView[] {
  return [...SAMPLE_ENTITIES.map((sample) => sampleEntity(sample, now)), storedNumber(now)];
}

/**
 * The sample's definition.
 *
 * @param entities - The entities it names, from {@link everyBlockEntities}.
 * @param now - The time now.
 * @returns One block of each kind.
 */
export function everyBlockDefinition(
  entities: readonly EntityView[],
  now: number,
): AutomationDefinition {
  const byId = new Map(entities.map((entity) => [entity.entityId as string, entity]));
  /**
   * A Set entity block: one command per card, each at the card's defaults and then the values
   * given.
   *
   * @param entityId - The entity.
   * @param cards - The cards, each with the values that differ from its defaults.
   * @returns The block.
   */
  const set = (
    entityId: string,
    ...cards: readonly (readonly [CardKey, Readonly<Record<string, JsonValue>>?])[]
  ) => {
    const entity = byId.get(entityId);
    const context: CardContext = {
      entity,
      state: entity?.state ?? undefined,
      timeZone: SAMPLE_TIME_ZONE,
      now,
    };
    const commands: CommandStep[] = cards.map(([key, values]) => {
      const command = cardNew(key, context);

      return { ...command, params: { ...command.params, ...values } };
    });

    return {
      type: 'command' as const,
      target: { kind: 'entity' as const, entityId: entityIdSchema.parse(entityId) },
      onFailure: 'partial' as const,
      commands,
    };
  };
  /**
   * An entity condition on states.
   *
   * @param entityId - The entity.
   * @param states - The states that hold.
   * @returns The condition.
   */
  const isIn = (entityId: string, ...states: string[]) => ({
    type: 'entity' as const,
    target: { kind: 'entity' as const, entityId: entityIdSchema.parse(entityId) },
    members: 'all' as const,
    match: { kind: 'state' as const, states },
  });
  /**
   * A numeric "below" condition.
   *
   * @param entityId - The entity.
   * @param value - The threshold.
   * @returns The condition.
   */
  const below = (entityId: string, value: number) => ({
    type: 'entity' as const,
    target: { kind: 'entity' as const, entityId: entityIdSchema.parse(entityId) },
    members: 'all' as const,
    match: { kind: 'numeric' as const, operator: 'lt' as const, value },
  });
  /**
   * An address, as the format holds one.
   *
   * @param value - The address.
   * @returns It, checked.
   */
  const id = (value: string) => entityIdSchema.parse(value);
  const definition: AutomationDefinition = {
    triggers: [
      {
        type: 'entity',
        target: { kind: 'entity', entityId: id('binary_sensor.front_door') },
        change: { kind: 'state', from: 'off', to: 'on' },
        forMs: 5_000,
      },
      {
        type: 'entity',
        target: { kind: 'entity', entityId: id('sensor.outdoor_temperature') },
        change: { kind: 'numeric', operator: 'lt', value: 3 },
        forMs: 300_000,
      },
      {
        type: 'time',
        at: {
          kind: 'clock',
          time: '07:30',
          weekdays: [...WEEKDAYS],
          months: ['november', 'december', 'january', 'february'],
        },
      },
      { type: 'time', at: { kind: 'cron', expression: '0 30 7 * * 1-5' } },
      { type: 'time', at: { kind: 'entity', entityId: id('time.wake_up') } },
      { type: 'sun', event: 'sunset', offsetMinutes: -15 },
      { type: 'sun', event: 'golden_hour_start', period: 'evening' },
      { type: 'sun', event: 'elevation_crossed', elevation: 10, direction: 'rising' },
      { type: 'quiet', offsetMinutes: 30 },
      { type: 'calendar', calendarId: SAMPLE_CALENDAR_ID, edge: 'start', offsetMinutes: -60 },
      {
        type: 'event',
        target: { kind: 'entity', entityId: id('event.hall_button') },
        event: 'double_press',
      },
      { type: 'webhook', hookId: SAMPLE_HOOK_ID, method: 'POST', reach: 'local' },
      { type: 'manual' },
    ],
    if: [
      isIn('select.house_mode', 'Home', 'Guest'),
      { ...below('sensor.power_meter', 3000) },
      { type: 'time', from: '17:00', to: '23:30', days: [...WEEKDAYS] },
      { type: 'time', from: '22:00', to: '06:00' },
      { type: 'sun', phase: 'golden_hour', period: 'evening' },
      { type: 'sun', phase: 'above', elevation: 10 },
      {
        type: 'expression',
        expression: 'avg(inside, outside) < 18',
        variables: { inside: 'climate.living_room', outside: 'sensor.outdoor_temperature' },
      },
      {
        type: 'or',
        conditions: [
          isIn('binary_sensor.hall_presence', 'on'),
          isIn('device_tracker.anna_phone', 'home'),
        ],
      },
      {
        type: 'and',
        isNot: true,
        conditions: [isIn('select.house_mode', 'Away'), { type: 'time', days: [...WEEKEND] }],
      },
    ],
    then: [
      {
        type: 'if',
        conditions: [below('sensor.living_room_lux', 50)],
        then: [
          set(
            'light.living_room_ceiling',
            ['power'],
            ['level', { level: 70 }],
            ['color', { hue: 32, saturation: 85 }],
            ['effect'],
          ),
          set('light.floor_lamp', ['level', { level: 40 }], ['ct', { mireds: 400 }]),
        ],
        else: [set('light.garden', ['power'], ['white'])],
      },
      {
        type: 'sequence',
        name: 'Blinds and the front door',
        actions: [
          set('cover.living_room_blinds', ['position', { position: 40 }], ['tilt', { tilt: 30 }]),
          set('cover.kitchen_blinds', ['cover', { command: 'close' }]),
          set('lock.front_door', ['lock']),
        ],
      },
      set(
        'climate.living_room',
        ['hvac'],
        ['target', { temperature: 21.5 }],
        ['range'],
        ['preset'],
        ['fanmode'],
        ['swing'],
        ['swingh'],
        ['humidity'],
      ),
      set(
        'media_player.kitchen_speaker',
        ['playback'],
        ['volume'],
        ['mute', { isMuted: false }],
        ['source'],
        ['sound'],
        ['shuffle'],
        ['repeat'],
        ['seek', { positionSeconds: 90 }],
      ),
      {
        type: 'parallel',
        branches: [
          [
            set('vacuum.robot', ['rooms'], ['suction'], ['cmode'], ['water']),
            set('vacuum.robot', ['vacuum', { command: 'dock' }]),
          ],
          [set('lawn_mower.garden', ['mower'])],
          [set('fan.bedroom', ['power'], ['fspeed'], ['fpreset'], ['osc'], ['dir'])],
        ],
      },
      set('camera.porch', ['snapshot'], ['record'], ['motion']),
      {
        type: 'sequence',
        name: 'Helpers',
        actions: [
          set('select.house_mode', ['option']),
          set('number.boiler_target', ['number']),
          set('sensor.hall_display_text', ['text', { value: 'Welcome home' }]),
          set('time.wake_up', ['tod']),
          set('time.holiday_start', ['date']),
          set('time.next_delivery', ['datetime']),
          set('alias.guests_tonight', ['helper', { value: 4 }]),
        ],
      },
      set('button.garden_gate', ['press']),
      { ...set('update.hub_firmware', ['install']), isEnabled: false },
      set('custom.pool_pump', ['custom', { command: 'boost' }]),
      { type: 'scene', sceneKey: 'welcome_guests' },
      { type: 'automation', automationKey: 'goodnight' },
      { type: 'wait_duration', durationMs: 30_000 },
      {
        type: 'wait_for',
        conditions: [isIn('binary_sensor.front_door', 'off')],
        timeoutMs: 300_000,
      },
      {
        type: 'wait_for_trigger',
        trigger: {
          type: 'entity',
          target: { kind: 'entity', entityId: id('binary_sensor.hall_presence') },
          change: { kind: 'state', to: 'off' },
          forMs: 60_000,
        },
        timeoutMs: 900_000,
      },
      { type: 'notify', channel: 'push', message: 'Someone is home.', isEnabled: false },
      {
        type: 'package_service',
        packageId: 'music',
        service: 'play_playlist',
        params: { playlist: 'Evening', room: 'Kitchen', volume: 30 },
      },
      {
        type: 'http_request',
        method: 'POST',
        url: 'http://garden-hub.local/arrive?power={{ power }}',
        variables: { power: 'sensor.power_meter' },
        headers: [{ name: 'Content-Type', value: 'application/json' }],
        body: { kind: 'json', text: '{\n  "who": "front door"\n}' },
        timeoutMs: 10_000,
      },
      {
        type: 'switch',
        entityId: id('select.house_mode'),
        cases: [
          { value: 'Guest', actions: [{ type: 'scene', sceneKey: 'welcome_guests' }] },
          { value: 'Night', actions: [set('light.stairs', ['level', { level: 10 }])] },
        ],
        default: [{ type: 'automation', automationKey: 'lights_follow_presence' }],
      },
      {
        type: 'for',
        over: { kind: 'count', count: 3 },
        actions: [
          set('light.hall', ['power', { command: 'toggle' }]),
          { type: 'wait_duration', durationMs: 1_000 },
        ],
      },
      {
        type: 'while',
        conditions: [isIn('binary_sensor.hall_presence', 'on')],
        actions: [{ type: 'wait_duration', durationMs: 60_000 }],
      },
      {
        type: 'do_while',
        conditions: [below('sensor.living_room_lux', 50)],
        actions: [{ type: 'wait_duration', durationMs: 30_000 }],
      },
      { type: 'stop' },
    ],
  };

  return definition;
}
