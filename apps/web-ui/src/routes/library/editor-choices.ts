/**
 * What the Add-a-block picker offers, in words rather than in the format's own vocabulary, with
 * the glyph each block carries on its card.
 *
 * Kept per family - triggers, conditions, actions - because the same word means different blocks
 * in each: a `time` trigger fires at a moment, a `time` condition holds through a stretch of the
 * day and is called "Time and days". The value is the format's; the label is the reader's. Then is
 * two groups, as the board draws them: Actions, the things that do something, and Control, the
 * blocks that hold other blocks. A block the engine cannot run yet stays in the list, dimmed, with
 * the reason.
 */
import type { BlockLane, UiIconId } from '@nebulahome/ui';

import { defineMessage, type Message, text } from '@/i18n/messages';
import type { BlockFamily } from '@/library/block-path';

/** One thing an Add menu offers. */
export type EditorChoice = {
  /** What the format calls it. */
  readonly value: string;

  /** What a person looking for it would call it. */
  readonly label: string;

  /** A short line under the label. */
  readonly description?: string;

  /** Its glyph. */
  readonly glyph: UiIconId;

  /** Why it cannot be added yet, when it cannot. */
  readonly unavailable?: string;
};

/** A labelled group of choices in the picker. */
export type EditorChoiceGroup = {
  /** The group heading. */
  readonly title: string;

  /** The lane, which colours the heading. */
  readonly lane: BlockLane;

  /** What the group offers. */
  readonly choices: readonly EditorChoice[];
};

/** How one kind reads, and its glyph. */
type Kind = {
  readonly label: Message;
  readonly description?: Message;
  readonly glyph: UiIconId;
  readonly unavailable?: Message;
};

/** The kinds of each family. */
const KINDS: Readonly<Record<BlockFamily, Readonly<Record<string, Kind>>>> = {
  trigger: {
    entity: {
      label: defineMessage('automationTree.kinds.trigger.entity.label', 'Entity state'),
      description: defineMessage(
        'automationTree.kinds.trigger.entity.description',
        'An entity changes state',
      ),
      glyph: 'activity',
    },
    entity_numeric: {
      label: defineMessage('automationTree.kinds.trigger.entityNumeric.label', 'Numeric threshold'),
      description: defineMessage(
        'automationTree.kinds.trigger.entityNumeric.description',
        'When a value crosses a threshold',
      ),
      glyph: 'gauge',
    },
    time: {
      label: defineMessage('automationTree.kinds.trigger.time.label', 'Time'),
      description: defineMessage(
        'automationTree.kinds.trigger.time.description',
        'Time of day, sun event, or schedule',
      ),
      glyph: 'clock',
    },
    sun: {
      label: defineMessage('automationTree.kinds.trigger.sun.label', 'Sun'),
      description: defineMessage(
        'automationTree.kinds.trigger.sun.description',
        'Sunrise, sunset, golden hour…',
      ),
      glyph: 'sunset',
    },
    quiet: {
      label: defineMessage('automationTree.kinds.trigger.quiet.label', 'Quietest time'),
      description: defineMessage(
        'automationTree.kinds.trigger.quiet.description',
        'Quietest time of the day',
      ),
      glyph: 'moon',
    },
    calendar: {
      label: defineMessage('automationTree.kinds.trigger.calendar.label', 'Calendar'),
      description: defineMessage(
        'automationTree.kinds.trigger.calendar.description',
        'When a calendar event starts or ends',
      ),
      glyph: 'calendar',
    },
    event: {
      label: defineMessage('automationTree.kinds.trigger.event.label', 'Event'),
      description: defineMessage(
        'automationTree.kinds.trigger.event.description',
        'Device event, such as a button press',
      ),
      glyph: 'radio',
    },
    manual: {
      label: defineMessage('automationTree.kinds.trigger.manual.label', 'Manual'),
      description: defineMessage('automationTree.kinds.trigger.manual.description', 'Run manually'),
      glyph: 'mouse-pointer-click',
    },
    webhook: {
      label: defineMessage('automationTree.kinds.trigger.webhook.label', 'Webhook'),
      description: defineMessage(
        'automationTree.kinds.trigger.webhook.description',
        'Start via HTTP request',
      ),
      glyph: 'webhook',
    },
  },
  condition: {
    entity: {
      label: defineMessage('automationTree.kinds.condition.entity.label', 'Entity state'),
      description: defineMessage(
        'automationTree.kinds.condition.entity.description',
        'An entity is in a state',
      ),
      glyph: 'activity',
    },
    entity_numeric: {
      label: defineMessage('automationTree.kinds.condition.entityNumeric.label', 'Numeric'),
      description: defineMessage(
        'automationTree.kinds.condition.entityNumeric.description',
        'Compare a number to a threshold',
      ),
      glyph: 'gauge',
    },
    time: {
      label: defineMessage('automationTree.kinds.condition.time.label', 'Time window'),
      description: defineMessage(
        'automationTree.kinds.condition.time.description',
        'Active between two times of day',
      ),
      glyph: 'clock',
    },
    days: {
      label: defineMessage('automationTree.kinds.condition.days.label', 'Weekdays'),
      description: defineMessage(
        'automationTree.kinds.condition.days.description',
        'Active on selected weekdays',
      ),
      glyph: 'calendar',
    },
    sun: {
      label: defineMessage('automationTree.kinds.condition.sun.label', 'Sun'),
      description: defineMessage(
        'automationTree.kinds.condition.sun.description',
        'Day, night, golden hour…',
      ),
      glyph: 'sun',
    },
    expression: {
      label: defineMessage('automationTree.kinds.condition.expression.label', 'Expression'),
      description: defineMessage(
        'automationTree.kinds.condition.expression.description',
        'Evaluate a formula over readings',
      ),
      glyph: 'braces',
    },
    and: {
      label: defineMessage('automationTree.kinds.condition.and.label', 'All of'),
      description: defineMessage(
        'automationTree.kinds.condition.and.description',
        'All conditions must match',
      ),
      glyph: 'list-filter',
    },
    or: {
      label: defineMessage('automationTree.kinds.condition.or.label', 'Any of'),
      description: defineMessage(
        'automationTree.kinds.condition.or.description',
        'At least one condition must match',
      ),
      glyph: 'list-filter',
    },
    area_occupancy: {
      label: defineMessage('automationTree.kinds.condition.areaOccupancy.label', 'Area occupancy'),
      glyph: 'users',
      unavailable: defineMessage(
        'automationTree.kinds.condition.areaOccupancy.unavailable',
        'No longer available: remove to save',
      ),
    },
  },
  action: {
    command: {
      label: defineMessage('automationTree.kinds.action.command.label', 'Set entity'),
      description: defineMessage(
        'automationTree.kinds.action.command.description',
        'Control an entity',
      ),
      glyph: 'lightbulb',
    },
    scene: {
      label: defineMessage('automationTree.kinds.action.scene.label', 'Apply scene'),
      description: defineMessage(
        'automationTree.kinds.action.scene.description',
        'Activate a saved scene',
      ),
      glyph: 'layers',
    },
    automation: {
      label: defineMessage('automationTree.kinds.action.automation.label', 'Run automation'),
      description: defineMessage(
        'automationTree.kinds.action.automation.description',
        'Start another automation',
      ),
      glyph: 'zap',
    },
    wait_duration: {
      label: defineMessage('automationTree.kinds.action.waitDuration.label', 'Wait'),
      description: defineMessage(
        'automationTree.kinds.action.waitDuration.description',
        'Pause for a set duration',
      ),
      glyph: 'hourglass',
    },
    wait_for: {
      label: defineMessage('automationTree.kinds.action.waitFor.label', 'Wait for condition'),
      description: defineMessage(
        'automationTree.kinds.action.waitFor.description',
        'Wait until a condition is met',
      ),
      glyph: 'hourglass',
    },
    wait_for_trigger: {
      label: defineMessage('automationTree.kinds.action.waitForTrigger.label', 'Wait for trigger'),
      description: defineMessage(
        'automationTree.kinds.action.waitForTrigger.description',
        'Wait until a trigger fires',
      ),
      glyph: 'hourglass',
    },
    notify: {
      label: defineMessage('automationTree.kinds.action.notify.label', 'Notify'),
      description: defineMessage(
        'automationTree.kinds.action.notify.description',
        'Send a notification',
      ),
      glyph: 'bell',
      unavailable: defineMessage(
        'automationTree.kinds.action.notify.unavailable',
        'Unavailable: no notification service configured',
      ),
    },
    package_service: {
      label: defineMessage('automationTree.kinds.action.packageService.label', 'Package service'),
      description: defineMessage(
        'automationTree.kinds.action.packageService.description',
        'Call a service from a package',
      ),
      glyph: 'package',
    },
    http_request: {
      label: defineMessage('automationTree.kinds.action.httpRequest.label', 'HTTP request'),
      description: defineMessage(
        'automationTree.kinds.action.httpRequest.description',
        'Send an HTTP request',
      ),
      glyph: 'send',
    },
    if: {
      label: defineMessage('automationTree.kinds.action.if.label', 'If / else'),
      description: defineMessage(
        'automationTree.kinds.action.if.description',
        'Run a branch based on conditions',
      ),
      glyph: 'git-branch',
    },
    switch: {
      label: defineMessage('automationTree.kinds.action.switch.label', 'Switch'),
      description: defineMessage(
        'automationTree.kinds.action.switch.description',
        "Branch on an entity's state",
      ),
      glyph: 'split',
    },
    for: {
      label: defineMessage('automationTree.kinds.action.for.label', 'Repeat'),
      description: defineMessage(
        'automationTree.kinds.action.for.description',
        'Repeat a set number of times',
      ),
      glyph: 'repeat',
    },
    while: {
      label: defineMessage('automationTree.kinds.action.while.label', 'While'),
      description: defineMessage(
        'automationTree.kinds.action.while.description',
        'Check condition, then repeat while true',
      ),
      glyph: 'repeat',
    },
    do_while: {
      label: defineMessage('automationTree.kinds.action.doWhile.label', 'Do while'),
      description: defineMessage(
        'automationTree.kinds.action.doWhile.description',
        'Run once, then repeat while true',
      ),
      glyph: 'repeat',
    },
    // Not offered: its blocks run in order as the list they sit in already does. Kept so an
    // automation that holds one - an import, an older one - still reads and draws.
    sequence: {
      label: defineMessage('automationTree.kinds.action.sequence.label', 'Sequence'),
      glyph: 'list-ordered',
    },
    parallel: {
      label: defineMessage('automationTree.kinds.action.parallel.label', 'Parallel'),
      description: defineMessage(
        'automationTree.kinds.action.parallel.description',
        'Run branches at the same time',
      ),
      glyph: 'columns-2',
    },
    stop: {
      label: defineMessage('automationTree.kinds.action.stop.label', 'Stop'),
      description: defineMessage(
        'automationTree.kinds.action.stop.description',
        'End this run immediately',
      ),
      glyph: 'octagon-x',
    },
  },
};

/** The blocks that hold other blocks, whose lane is control wherever they are. */
export const CONTROL_KINDS: ReadonlySet<string> = new Set([
  'if',
  'switch',
  'for',
  'while',
  'do_while',
  'sequence',
  'parallel',
  'stop',
]);

/**
 * Turns a list of kinds into choices.
 *
 * @param family - Their family.
 * @param types - The kinds, as the format names them.
 * @returns The choices.
 */
function toChoices(family: BlockFamily, types: readonly string[]): readonly EditorChoice[] {
  return types.map((value) => {
    const entry = KINDS[family][value];

    return {
      value,
      label: entry === undefined ? value.replaceAll('_', ' ') : text(entry.label),
      glyph: entry?.glyph ?? 'circle-dot',
      ...(entry?.description === undefined ? {} : { description: text(entry.description) }),
      ...(entry?.unavailable === undefined ? {} : { unavailable: text(entry.unavailable) }),
    };
  });
}

/**
 * A group of the picker, said in the language the interface speaks when it is read.
 *
 * @param title - Its heading.
 * @param lane - Its lane.
 * @param family - The family of its kinds.
 * @param types - Its kinds.
 * @returns The group.
 */
function groupOf(
  title: Message,
  lane: BlockLane,
  family: BlockFamily,
  types: readonly string[],
): EditorChoiceGroup {
  return {
    /**
     * Its heading, said now.
     *
     * @returns The heading.
     */
    get title() {
      return text(title);
    },
    lane,
    /**
     * Its choices, said now.
     *
     * @returns The choices.
     */
    get choices() {
      return toChoices(family, types);
    },
  };
}

/**
 * How a block's kind reads on its card.
 *
 * @param family - The block's family.
 * @param kind - The block's kind, as the document names it.
 * @returns The label, or the kind with its underscores spaced out.
 */
export function labelForKind(family: BlockFamily, kind: string): string {
  const entry = KINDS[family][kind];

  return entry === undefined ? kind.replaceAll('_', ' ') : text(entry.label);
}

/**
 * The kind a trigger's card shows, as the board names it: an entity block is Entity state or
 * Numeric threshold by what it watches, and the sun is a Time, picked under At.
 *
 * @param trigger - The trigger.
 * @param trigger.type - Its kind.
 * @param trigger.change - An entity trigger's change.
 * @param trigger.change.kind - State or numeric.
 * @returns The kind to look up.
 */
export function triggerKindOf(trigger: {
  readonly type: string;
  readonly change?: { readonly kind: string };
}): string {
  return trigger.type === 'entity' && trigger.change?.kind === 'numeric'
    ? 'entity_numeric'
    : trigger.type;
}

/**
 * The kind a condition's card shows, as the board names it: Entity state or Numeric, Between
 * two times or On certain days.
 *
 * @param condition - The condition.
 * @param condition.type - Its kind.
 * @param condition.match - An entity condition's match.
 * @param condition.match.kind - State or numeric.
 * @param condition.from - A time condition's start.
 * @param condition.to - A time condition's end.
 * @returns The kind to look up.
 */
export function conditionKindOf(condition: {
  readonly type: string;
  readonly match?: { readonly kind: string };
  readonly from?: string | undefined;
  readonly to?: string | undefined;
}): string {
  if (condition.type === 'entity' && condition.match?.kind === 'numeric') {
    return 'entity_numeric';
  }

  return condition.type === 'time' && condition.from === undefined && condition.to === undefined
    ? 'days'
    : condition.type;
}

/**
 * A block's glyph.
 *
 * @param family - The block's family.
 * @param kind - The block's kind.
 * @returns Its icon id.
 */
export function glyphForKind(family: BlockFamily, kind: string): UiIconId {
  return KINDS[family][kind]?.glyph ?? 'circle-dot';
}

/**
 * Why a kind of block cannot run.
 *
 * @param family - The block's family.
 * @param kind - The block's kind.
 * @returns The reason, or undefined when it can.
 */
export function unavailableReason(family: BlockFamily, kind: string): string | undefined {
  const reason = KINDS[family][kind]?.unavailable;

  return reason === undefined ? undefined : text(reason);
}

/**
 * Whether this build knows a kind of block at all.
 *
 * @param family - The block's family.
 * @param kind - The block's kind.
 * @returns True when it has a label for it.
 */
export function isKnownKind(family: BlockFamily, kind: string): boolean {
  return KINDS[family][kind] !== undefined;
}

/** The trigger picker. */
export const TRIGGER_CHOICE_GROUPS: readonly EditorChoiceGroup[] = [
  groupOf(defineMessage('automationTree.kinds.groups.triggers', 'Triggers'), 'when', 'trigger', [
    'entity',
    'entity_numeric',
    'time',
    'calendar',
    'event',
    'manual',
    'webhook',
  ]),
];

/** The condition picker: every condition, and the groups that hold them. */
export const CONDITION_CHOICE_GROUPS: readonly EditorChoiceGroup[] = [
  groupOf(
    defineMessage('automationTree.kinds.groups.conditions', 'Conditions'),
    'if',
    'condition',
    ['entity', 'entity_numeric', 'time', 'days', 'sun', 'expression'],
  ),
  groupOf(defineMessage('automationTree.kinds.groups.groups', 'Groups'), 'if', 'condition', [
    'and',
    'or',
  ]),
];

/** The Then picker: actions, then the blocks that hold others. */
export const ACTION_CHOICE_GROUPS: readonly EditorChoiceGroup[] = [
  groupOf(defineMessage('automationTree.kinds.groups.actions', 'Actions'), 'then', 'action', [
    'command',
    'scene',
    'automation',
    'wait_duration',
    'wait_for',
    'wait_for_trigger',
    'notify',
    'package_service',
    'http_request',
  ]),
  groupOf(defineMessage('automationTree.kinds.groups.control', 'Control'), 'control', 'action', [
    'if',
    'switch',
    'for',
    'while',
    'do_while',
    'parallel',
    'stop',
  ]),
];
