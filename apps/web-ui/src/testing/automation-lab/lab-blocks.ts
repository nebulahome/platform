/**
 * The automation blocks lab's model (development only): every kind of block the editor's pickers
 * offer, a block of that kind made as the picker makes it and pointed at the lab's entity, the
 * document it sits alone in, what the engine would answer a test of it, and a run that reached it
 * or not.
 *
 * The kinds come from `editor-choices.ts`: a kind added there shows up in the lab with no edit.
 */
import type { QueryClient } from '@tanstack/react-query';

import type {
  AutomationRun,
  AutomationTestReply,
  AutomationTestTarget,
  EntityDomain,
  EntityView,
} from '@nebulahome/contracts';

import { PACKAGE_QUERY_KEYS } from '@/extensions/api';
import { LIBRARY_QUERY_KEYS } from '@/library/api';
import {
  blankAction,
  blankCondition,
  blankTrigger,
  emptyDraft,
  type AutomationDraft,
} from '@/library/automation-draft';
import type { BlockFamily } from '@/library/block-path';
import { CALENDAR_QUERY_KEYS } from '@/routes/calendar/api';
import {
  cardNew,
  cardsFor,
  type CardContext,
} from '@/routes/library/automation-tree/panel/set-entity/cards';
import {
  ACTION_CHOICE_GROUPS,
  CONDITION_CHOICE_GROUPS,
  TRIGGER_CHOICE_GROUPS,
  type EditorChoiceGroup,
} from '@/routes/library/editor-choices';

/** One kind of block the lab offers. */
export type LabKind = {
  /** `family:value`, unique across the lab. */
  readonly key: string;
  readonly family: BlockFamily;

  /** What the format calls it. */
  readonly value: string;
  readonly label: string;

  /** The picker's group: Triggers, Conditions, Groups, Actions, Control. */
  readonly group: string;
};

/**
 * The kinds of a picker.
 *
 * @param groups - The picker's groups.
 * @param family - The family its blocks belong to.
 * @returns The kinds.
 */
function kindsOf(groups: readonly EditorChoiceGroup[], family: BlockFamily): LabKind[] {
  return groups.flatMap((group) =>
    group.choices.map((choice) => ({
      key: `${family}:${choice.value}`,
      family,
      value: choice.value,
      label: choice.label,
      group: group.title,
    })),
  );
}

/**
 * Every kind of block, When, If, Then and Control, in the pickers' order.
 *
 * @returns The kinds.
 */
export function labKinds(): LabKind[] {
  return [
    ...kindsOf(TRIGGER_CHOICE_GROUPS, 'trigger'),
    ...kindsOf(CONDITION_CHOICE_GROUPS, 'condition'),
    ...kindsOf(ACTION_CHOICE_GROUPS, 'action'),
  ];
}

/**
 * The domain a kind's entity starts as: what such a block most often names.
 *
 * @param kind - The kind.
 * @returns The domain.
 */
export function domainFor(kind: LabKind): EntityDomain {
  if (kind.value === 'command') {
    return 'light';
  }

  if (kind.value === 'entity_numeric') {
    return 'sensor';
  }

  if (kind.value === 'event') {
    return 'event';
  }

  return kind.value === 'switch' ? 'select' : 'binary_sensor';
}

/** How the lab's block is set up. */
export type LabFlags = {
  /** Turned off: the engine skips it. */
  readonly isDisabled: boolean;

  /** It names an entity the house does not have. */
  readonly isMissing: boolean;
};

/** The address a missing entity has: nothing in the house answers to it. */
const MISSING_ID = 'sensor.lab_missing';

/**
 * A block of a kind, as the picker makes it, pointed at the lab's entity; a Set entity block sends
 * every card the entity offers.
 *
 * @param kind - The kind.
 * @param context - The entity, its state and the house's clock.
 * @param flags - Off, missing.
 * @returns The block.
 */
export function labBlock(kind: LabKind, context: CardContext, flags: LabFlags): object {
  const blank: object =
    kind.family === 'trigger'
      ? blankTrigger(kind.value)
      : kind.family === 'condition'
        ? blankCondition(kind.value)
        : blankAction(kind.value);
  const entityId = flags.isMissing ? MISSING_ID : context.entity?.entityId;
  const named =
    'entityId' in blank && entityId !== undefined
      ? {
          ...blank,
          entityId,
          ...(kind.value === 'command'
            ? {
                // The block's ceiling is 16 commands.
                commands: cardsFor(context.entity)
                  .slice(0, 16)
                  .map((key) => cardNew(key, context)),
              }
            : {}),
        }
      : blank;

  return flags.isDisabled ? { ...named, isEnabled: false } : named;
}

/**
 * The document the block sits alone in.
 *
 * @param kind - Its kind.
 * @param block - The block.
 * @returns The draft.
 */
export function labDraft(kind: LabKind, block: object): AutomationDraft {
  const draft = { ...emptyDraft(), key: 'lab', name: 'Blocks lab' };

  return kind.family === 'trigger'
    ? { ...draft, triggers: [block as AutomationDraft['triggers'][number]] }
    : kind.family === 'condition'
      ? { ...draft, if: [block as AutomationDraft['if'][number]] }
      : { ...draft, then: [block as AutomationDraft['then'][number]] };
}

/** Where the block sits in its document. */
export const LAB_PATHS: Readonly<Record<BlockFamily, string>> = {
  trigger: 'triggers.0',
  condition: 'if.0',
  action: 'then.0',
};

/** What the engine answers a test in the lab. */
export type LabAnswer = 'worked' | 'failed' | 'skipped';

/**
 * What the engine would answer a test of a block.
 *
 * @param target - The block tested, as the editor sent it.
 * @param answer - How it went.
 * @param durationMs - How long it took.
 * @returns The reply.
 */
export function labReply(
  target: AutomationTestTarget,
  answer: LabAnswer,
  durationMs: number,
): AutomationTestReply {
  const at = new Date();

  if (target.kind === 'trigger') {
    return {
      kind: 'trigger',
      matches: answer === 'worked',
      nextAt: target.trigger.type === 'time' ? new Date(at.getTime() + 3_600_000) : null,
      detail: answer === 'worked' ? 'It holds now' : 'It does not hold now',
    };
  }

  if (target.kind === 'condition') {
    return { kind: 'condition', value: answer === 'worked', steps: [] };
  }

  const result = answer === 'failed' ? 'failed' : 'ok';

  return {
    kind: 'action',
    result,
    durationMs,
    ...(answer === 'failed' ? { error: 'No reply from the device within 5000 ms' } : {}),
    steps: [
      {
        path: '0',
        kind: 'action',
        type: target.action.type,
        at,
        durationMs,
        result: answer === 'skipped' ? 'skipped' : target.action.type === 'if' ? 'true' : result,
      },
    ],
  };
}

/** How the run shown went at the block. */
export type LabRunNote = 'none' | 'ran' | 'failed' | 'stopped' | 'missed';

/**
 * A run of the lab's document, as History would show it on the tree.
 *
 * @param family - The block's family.
 * @param type - The block's kind.
 * @param note - How the run went at the block: missed is a run that never reached it.
 * @returns The run.
 */
export function labRun(family: BlockFamily, type: string, note: LabRunNote): AutomationRun {
  const at = new Date();
  const isStopped = note === 'stopped';

  return {
    id: '00000000-0000-4000-8000-00000000001a',
    automationId: '00000000-0000-4000-8000-00000000001b',
    time: at,
    trigger: { kind: 'manual' },
    result: note === 'failed' ? 'failed' : isStopped ? 'condition_not_met' : 'success',
    finishedAt: at,
    durationMs: 640,
    trace:
      note === 'missed' || note === 'none'
        ? []
        : [
            {
              path: LAB_PATHS[family],
              kind: family,
              type,
              at,
              durationMs: family === 'action' ? 640 : 0,
              result:
                note === 'failed'
                  ? 'failed'
                  : isStopped
                    ? 'false'
                    : family === 'condition'
                      ? 'true'
                      : 'ok',
              ...(note === 'failed' ? { error: 'No reply from the device within 5000 ms' } : {}),
            },
          ],
    error: note === 'failed' ? 'No reply from the device within 5000 ms' : null,
  };
}

/** Where the lab's house stands, and its clock. */
export type LabPlace = {
  readonly label: string;
  readonly timeZone: string;
  readonly latitude: number;
  readonly longitude: number;
};

/** Three houses, for three kinds of sun: a mild one, one by the polar circle, one south. */
export const LAB_PLACES: readonly LabPlace[] = [
  { label: 'Rome', timeZone: 'Europe/Rome', latitude: 41.9, longitude: 12.5 },
  { label: 'Tromsø', timeZone: 'Europe/Oslo', latitude: 69.65, longitude: 18.96 },
  { label: 'Sydney', timeZone: 'Australia/Sydney', latitude: -33.87, longitude: 151.21 },
];

/**
 * Fills a cache with the house the editor reads, so it never asks an API: the lab's entity, the
 * house's clock and place, and nothing else.
 *
 * @param client - The cache.
 * @param entities - The house's entities.
 * @param place - Where it stands.
 */
export function seedLabHouse(
  client: QueryClient,
  entities: readonly EntityView[],
  place: LabPlace,
): void {
  client.setQueryData(LIBRARY_QUERY_KEYS.entities, entities);
  client.setQueryData(LIBRARY_QUERY_KEYS.automationHouse, {
    timeZone: place.timeZone,
    position: { latitude: place.latitude, longitude: place.longitude },
  });

  for (const key of [
    LIBRARY_QUERY_KEYS.devices,
    LIBRARY_QUERY_KEYS.scenes,
    LIBRARY_QUERY_KEYS.automations,
    LIBRARY_QUERY_KEYS.aliases,
    LIBRARY_QUERY_KEYS.webhooks,
    PACKAGE_QUERY_KEYS.list,
    CALENDAR_QUERY_KEYS.calendars,
  ]) {
    if (client.getQueryData(key) === undefined) {
      client.setQueryData(key, []);
    }
  }
}
