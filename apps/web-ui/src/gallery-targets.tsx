/**
 * Gallery samples for the Targets system: every P1.2 face of TargetField (medium, compact,
 * missing, fallback), TargetPicker opened with every PICK preset, DomainField (2 and 7 domains),
 * ExcludeField (3 and 6 members), WhichOnesField, and OnFailureField. Development only.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';

import {
  entityIdSchema,
  withChoice,
  type CapabilityState,
  type EntityId,
  type EntityView,
  type OnFailure,
  type Target,
} from '@nebulahome/contracts';
import { Button } from '@nebulahome/ui';

import { LIBRARY_QUERY_KEYS } from '@/library/api';
import { capabilityStateOf } from '@/library/entity-control';
import { DomainField } from '@/routes/library/targets/domain-field';
import { ExcludeField } from '@/routes/library/targets/exclude-field';
import { OnFailureField } from '@/routes/library/targets/on-failure-field';
import { PICK } from '@/routes/library/targets/pick';
import { TargetField } from '@/routes/library/targets/target-field';
import { TargetPicker } from '@/routes/library/targets/target-picker';
import { WhichOnesField, type TargetMembersMode } from '@/routes/library/targets/which-ones-field';
import { aDevice, anArea, anEntity, aTag } from '@/testing/fixtures';

/**
 * Parses an entity address literal for gallery fixtures.
 *
 * @param id - Entity address string.
 * @returns Branded entity id.
 */
function eid(id: string): EntityId {
  return entityIdSchema.parse(id);
}

/** Sample areas: house, two floors, three rooms. */
const AREAS = [
  anArea('home', 'house', null),
  anArea('ground_floor', 'floor', 'home', { sortOrder: 1 }),
  anArea('first_floor', 'floor', 'home', { sortOrder: 2 }),
  anArea('kitchen', 'room', 'ground_floor'),
  anArea('hall', 'room', 'ground_floor'),
  anArea('study', 'room', 'first_floor'),
];

/** Sample devices. */
const DEVICES = [
  aDevice({ id: 'shelly-em', name: 'Energy meter' }),
  aDevice({ id: 'govee-desk', name: 'Desk lamp' }),
  aDevice({ id: 'hue-kitchen', name: 'Kitchen spots' }),
  aDevice({ id: 'hue-hall', name: 'Hall ceiling' }),
  aDevice({ id: 'shelly-cover', name: 'Garden blind' }),
  aDevice({ id: 'tado-study', name: 'Study valve' }),
  aDevice({ id: 'dyson-fan', name: 'Living fan' }),
  aDevice({ id: 'nuki-door', name: 'Front lock' }),
];

/** Sample tags. */
const TAGS = [
  aTag('energy', { name: 'Energy', color: 'amber', icon: 'zap' }),
  aTag('night', { name: 'Night lights', color: 'indigo', icon: 'moon' }),
];

const ENERGY_TAG_ID = TAGS[0]?.id ?? '';
const NIGHT_TAG_ID = TAGS[1]?.id ?? '';

/** Six lights across two rooms plus unplaced entities for ExcludeField and DomainField samples. */
const LIGHT_ENTITIES: readonly EntityView[] = [
  anEntity({
    entityId: 'light.kitchen_island',
    name: 'Island pendant',
    source: 'hue-kitchen',
    areaKey: 'kitchen',
    areaName: 'Kitchen',
    tagIds: [NIGHT_TAG_ID],
    capabilities: [
      { capability: 'on_off', params: {} },
      { capability: 'level', params: {} },
    ],
    state: { on_off: { isOn: true }, level: { level: 80 } },
  }),
  anEntity({
    entityId: 'light.kitchen_sink',
    name: 'Sink spot',
    source: 'hue-kitchen',
    areaKey: 'kitchen',
    areaName: 'Kitchen',
    capabilities: [{ capability: 'on_off', params: {} }],
    state: { on_off: { isOn: false } },
  }),
  anEntity({
    entityId: 'light.kitchen_strip',
    name: 'Counter strip',
    source: 'hue-kitchen',
    areaKey: 'kitchen',
    areaName: 'Kitchen',
    capabilities: [{ capability: 'on_off', params: {} }],
    state: { on_off: { isOn: true } },
  }),
  anEntity({
    entityId: 'light.hall_ceiling',
    name: 'Hall ceiling',
    source: 'hue-hall',
    areaKey: 'hall',
    areaName: 'Hall',
    tagIds: [NIGHT_TAG_ID],
    capabilities: [{ capability: 'on_off', params: {} }],
    state: { on_off: { isOn: false } },
  }),
  anEntity({
    entityId: 'light.desk',
    name: 'Desk lamp',
    source: 'govee-desk',
    areaKey: 'study',
    areaName: 'Study',
    tagIds: [NIGHT_TAG_ID],
    capabilities: [
      { capability: 'on_off', params: {} },
      { capability: 'level', params: {} },
    ],
    state: { on_off: { isOn: true }, level: { level: 60 } },
  }),
  anEntity({
    entityId: 'light.porch',
    name: 'Porch lantern',
    source: 'hue-hall',
    capabilities: [{ capability: 'on_off', params: {} }],
    state: { on_off: { isOn: true } },
  }),
];

/** Sensor entities for the tile-stack overflow face (`+2`). */
const SENSOR_ENTITIES: readonly EntityView[] = ['Power', 'Voltage', 'Current', 'Energy'].map(
  (name) =>
    anEntity({
      entityId: `sensor.em_${name.toLowerCase()}`,
      name,
      source: 'shelly-em',
      areaKey: 'kitchen',
      areaName: 'Kitchen',
      deviceClass: name.toLowerCase(),
      tagIds: [ENERGY_TAG_ID],
      capabilities: [{ capability: 'sensor_numeric', params: {} }],
      state: { sensor_numeric: { value: 230 } },
    }),
);

/** Extra entities covering seven distinct domains for DomainField. */
const EXTRA_DOMAIN_ENTITIES: readonly EntityView[] = [
  anEntity({
    entityId: 'switch.garage_relay',
    name: 'Garage relay',
    areaKey: 'hall',
    areaName: 'Hall',
    tagIds: [ENERGY_TAG_ID],
  }),
  anEntity({
    entityId: 'cover.garden_blind',
    name: 'Garden blind',
    source: 'shelly-cover',
    areaKey: 'kitchen',
    areaName: 'Kitchen',
    capabilities: [{ capability: 'cover', params: {} }],
    state: { cover: { position: 50, motion: 'stopped' } },
  }),
  anEntity({
    entityId: 'climate.study_valve',
    name: 'Study thermostat',
    source: 'tado-study',
    areaKey: 'study',
    areaName: 'Study',
    capabilities: [{ capability: 'thermostat', params: {} }],
    state: {
      thermostat: {
        currentTemperature: 20.5,
        targetTemperature: 21,
        mode: 'heat',
        action: 'heating',
      },
    },
  }),
  anEntity({
    entityId: 'fan.living_fan',
    name: 'Living fan',
    source: 'dyson-fan',
    areaKey: 'hall',
    areaName: 'Hall',
    capabilities: [{ capability: 'on_off', params: {} }],
    state: { on_off: { isOn: false } },
  }),
  anEntity({
    entityId: 'lock.front_door',
    name: 'Front door',
    source: 'nuki-door',
    areaKey: 'hall',
    areaName: 'Hall',
    capabilities: [{ capability: 'lock', params: {} }],
    state: { lock: { lockState: 'locked' } },
  }),
];

/** Complete entity roster used by the Targets gallery samples. */
const ALL_ENTITIES: readonly EntityView[] = [
  ...LIGHT_ENTITIES,
  ...SENSOR_ENTITIES,
  ...EXTRA_DOMAIN_ENTITIES,
];

/** Entities for the 2-domain DomainField sample (lights + switches). */
const TWO_DOMAIN_MEMBERS: readonly EntityView[] = [
  ...LIGHT_ENTITIES.slice(0, 3),
  ...EXTRA_DOMAIN_ENTITIES.slice(0, 1),
];

/** Live state lookup passed to standalone ExcludeField instances. */
const STATE_BY_ID = new Map<string, CapabilityState>(
  ALL_ENTITIES.map((entity) => [entity.entityId, capabilityStateOf(entity, undefined)]),
);

/**
 * Looks up the sample live state for an entity id.
 *
 * @param entityId - Entity address.
 * @returns The entity's sample capability state, if present.
 */
function sampleStateOf(entityId: string): CapabilityState | undefined {
  return STATE_BY_ID.get(entityId);
}

/**
 * Builds a pre-filled query cache for the rich Targets sample house.
 *
 * @returns QueryClient seeded with entities, devices, areas, and tags.
 */
function targetsCache(): QueryClient {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });

  client.setQueryData(LIBRARY_QUERY_KEYS.entities, ALL_ENTITIES);
  client.setQueryData(LIBRARY_QUERY_KEYS.devices, DEVICES);
  client.setQueryData(LIBRARY_QUERY_KEYS.areas, AREAS);
  client.setQueryData(LIBRARY_QUERY_KEYS.tags, TAGS);

  return client;
}

/**
 * Builds an empty query cache so entity-only TargetField renders its TextField fallback.
 *
 * @returns QueryClient with empty registry lists.
 */
function emptyCache(): QueryClient {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });

  client.setQueryData(LIBRARY_QUERY_KEYS.entities, []);
  client.setQueryData(LIBRARY_QUERY_KEYS.devices, []);
  client.setQueryData(LIBRARY_QUERY_KEYS.areas, []);
  client.setQueryData(LIBRARY_QUERY_KEYS.tags, []);

  return client;
}

/** Names of all `PICK` presets shown as standalone dialog buttons. */
const PICK_PRESETS = ['entity', 'entities', 'groups', 'area', 'anything'] as const;

/** One preset name from {@link PICK_PRESETS}. */
type PickPreset = (typeof PICK_PRESETS)[number];

/**
 * Formats a chosen target for the compact picker summary line.
 *
 * @param target - Current target value, if any.
 * @returns Readable summary string.
 */
function describeTarget(target: Target | null): string {
  if (target === null) {
    return 'none';
  }

  switch (target.kind) {
    case 'entity':
      return `entity: ${target.entityId}`;
    case 'entities':
      return `entities (${String(target.entityIds.length)}): ${target.entityIds.join(', ')}`;
    case 'area':
      return `area: ${target.areaKey}`;
    case 'tag':
      return `tag: ${target.tagKey}`;
  }
}

/**
 * Showcases every P1.2 face, compact mode, fallback mode, every `PICK` preset dialog,
 * `DomainField` (2 and 7 domains), `ExcludeField` (3 and 6 members), `WhichOnesField`, and
 * `OnFailureField`.
 *
 * @returns The Targets gallery showcase.
 */
export function TargetsSamples() {
  const [cache] = useState(targetsCache);
  const [fallbackCache] = useState(emptyCache);
  const [interactive, setInteractive] = useState<Target | null>({
    kind: 'area',
    areaKey: 'kitchen',
    exclude: [],
  });
  const [fallbackValue, setFallbackValue] = useState<Target | null>(null);
  const [openPreset, setOpenPreset] = useState<PickPreset | null>(null);
  const [presetValue, setPresetValue] = useState<Target | null>({
    kind: 'tag',
    tagKey: 'energy',
    exclude: [],
  });
  const [domainTwo, setDomainTwo] = useState<string | undefined>('light');
  const [domainSeven, setDomainSeven] = useState<string | undefined>('light');
  const [excludeThree, setExcludeThree] = useState<string[]>(['light.kitchen_sink']);
  const [excludeSix, setExcludeSix] = useState<string[]>(['light.hall_ceiling', 'light.porch']);
  const [whichOnes, setWhichOnes] = useState<TargetMembersMode>('all');
  const [onFailure, setOnFailure] = useState<OnFailure>('partial');

  /**
   * Ignores changes on static showcase fields.
   *
   * @returns Nothing.
   */
  const ignoreChange = (): void => undefined;

  return (
    <div className="flex w-full flex-col gap-6">
      <QueryClientProvider client={cache}>
        <div className="flex flex-col gap-2">
          <p className="text-caption font-medium text-foreground-subtle">
            P1.2 faces (medium, 38 px)
          </p>
          <div className="grid max-w-3xl grid-cols-1 gap-4 sm:grid-cols-2">
            <TargetField
              label="None (entity)"
              pick={PICK.entity}
              value={null}
              onChange={ignoreChange}
            />
            <TargetField
              label="None (anything)"
              pick={PICK.anything}
              value={null}
              onChange={ignoreChange}
            />
            <TargetField
              label="None (emptyLabel)"
              pick={PICK.entity}
              emptyLabel="Any event entity"
              isOptional
              value={null}
              onChange={ignoreChange}
            />
            <TargetField
              label="One entity"
              pick={PICK.anything}
              value={{ kind: 'entity', entityId: eid('light.desk') }}
              onChange={ignoreChange}
            />
            <TargetField
              label="Several (3 entities)"
              pick={PICK.entities}
              value={{
                kind: 'entities',
                entityIds: [
                  eid('light.kitchen_island'),
                  eid('light.kitchen_sink'),
                  eid('light.desk'),
                ],
                domain: 'light',
              }}
              onChange={ignoreChange}
            />
            <TargetField
              label="Several (4+ with overflow)"
              pick={PICK.entities}
              value={{
                kind: 'entities',
                entityIds: [
                  eid('sensor.em_power'),
                  eid('sensor.em_voltage'),
                  eid('sensor.em_current'),
                  eid('sensor.em_energy'),
                ],
                domain: 'sensor',
              }}
              onChange={ignoreChange}
            />
            <TargetField
              label="Room (interactive)"
              pick={PICK.anything}
              isOptional
              value={interactive}
              onChange={(choice) => {
                setInteractive(choice === null ? null : withChoice(interactive, choice, undefined));
              }}
            />
            <TargetField
              label="Floor (no lead)"
              pick={PICK.area}
              value={{ kind: 'area', areaKey: 'ground_floor', exclude: [] }}
              onChange={ignoreChange}
            />
            <TargetField
              label="Whole house"
              pick={PICK.area}
              value={{ kind: 'area', areaKey: 'home', exclude: [] }}
              onChange={ignoreChange}
            />
            <TargetField
              label="Tag"
              pick={PICK.groups}
              value={{ kind: 'tag', tagKey: 'energy', exclude: [] }}
              onChange={ignoreChange}
            />
            <TargetField
              label="Missing entity"
              pick={PICK.entity}
              value={{ kind: 'entity', entityId: eid('light.deleted_lamp') }}
              onChange={ignoreChange}
            />
            <TargetField
              label="Missing area"
              pick={PICK.area}
              value={{ kind: 'area', areaKey: 'old_attic', exclude: [] }}
              onChange={ignoreChange}
            />
            <TargetField
              label="Missing tag"
              pick={PICK.groups}
              value={{ kind: 'tag', tagKey: 'retired_tag', exclude: [] }}
              onChange={ignoreChange}
            />
            <TargetField
              label="Several, some missing"
              pick={PICK.entities}
              value={{
                kind: 'entities',
                entityIds: [
                  eid('light.desk'),
                  eid('sensor.em_power'),
                  eid('light.gone_one'),
                  eid('switch.gone_two'),
                ],
              }}
              onChange={ignoreChange}
            />
            <TargetField
              label="Disabled"
              pick={PICK.anything}
              disabled
              value={{ kind: 'area', areaKey: 'kitchen', exclude: [] }}
              onChange={ignoreChange}
            />
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <p className="text-caption font-medium text-foreground-subtle">Compact (30 px)</p>
          <div className="grid max-w-3xl grid-cols-1 gap-4 sm:grid-cols-2">
            <TargetField
              label="One entity (compact)"
              pick={PICK.entity}
              size="compact"
              value={{ kind: 'entity', entityId: eid('light.desk') }}
              onChange={ignoreChange}
            />
            <TargetField
              label="Several (compact)"
              pick={PICK.entities}
              size="compact"
              value={{
                kind: 'entities',
                entityIds: [eid('light.kitchen_island'), eid('light.kitchen_sink')],
                domain: 'light',
              }}
              onChange={ignoreChange}
            />
            <TargetField
              label="Room (compact)"
              pick={PICK.area}
              size="compact"
              value={{ kind: 'area', areaKey: 'kitchen', exclude: [] }}
              onChange={ignoreChange}
            />
            <TargetField
              label="Missing (compact)"
              pick={PICK.entity}
              size="compact"
              value={{ kind: 'entity', entityId: eid('light.deleted_lamp') }}
              onChange={ignoreChange}
            />
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <p className="text-caption font-medium text-foreground-subtle">
            Picker opened with every PICK preset
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {PICK_PRESETS.map((preset) => (
              <Button
                key={preset}
                variant="ghost"
                onClick={() => {
                  setOpenPreset(preset);
                }}
              >
                PICK.{preset}
              </Button>
            ))}
          </div>
          <span className="font-mono text-caption text-foreground-muted">
            Chosen: {describeTarget(presetValue)}
          </span>
          {openPreset === null ? null : (
            <TargetPicker
              isOpen
              pick={PICK[openPreset]}
              title={`Target picker (PICK.${openPreset})`}
              value={presetValue}
              onClose={() => {
                setOpenPreset(null);
              }}
              onChoose={(choice) => {
                setPresetValue(withChoice(null, choice, undefined));
                setOpenPreset(null);
              }}
            />
          )}
        </div>

        <div className="grid max-w-3xl grid-cols-1 gap-6 sm:grid-cols-2">
          <DomainField members={TWO_DOMAIN_MEMBERS} value={domainTwo} onChange={setDomainTwo} />
          <DomainField members={ALL_ENTITIES} value={domainSeven} onChange={setDomainSeven} />
          <ExcludeField
            members={LIGHT_ENTITIES.slice(0, 3)}
            value={excludeThree}
            onChange={setExcludeThree}
            domain="light"
            areas={AREAS}
            devices={DEVICES}
            stateOf={sampleStateOf}
          />
          <ExcludeField
            members={LIGHT_ENTITIES}
            value={excludeSix}
            onChange={setExcludeSix}
            domain="light"
            areas={AREAS}
            devices={DEVICES}
            stateOf={sampleStateOf}
          />
          <WhichOnesField value={whichOnes} onChange={setWhichOnes} />
          <OnFailureField value={onFailure} onChange={setOnFailure} />
        </div>
      </QueryClientProvider>

      <QueryClientProvider client={fallbackCache}>
        <div className="flex max-w-sm flex-col gap-2">
          <p className="text-caption font-medium text-foreground-subtle">
            Fallback (empty house, entity-only pick)
          </p>
          <TargetField
            label="Fallback entity"
            pick={PICK.entity}
            value={fallbackValue}
            onChange={(choice) => {
              setFallbackValue(choice === null ? null : withChoice(null, choice, undefined));
            }}
          />
        </div>
      </QueryClientProvider>
    </div>
  );
}
