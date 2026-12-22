/**
 * What can start an action of an alias's value, and how it reads: the one list behind "Add an
 * action" and the When panel.
 *
 * What a start may say depends on what the value is (`aliasChangeProblem` in the contracts, which
 * the API checks with): a number crosses one, a name is entered and left, on and off are entered,
 * and a time or a colour only change. A When a file holds that this list would not write keeps its
 * own words, and is lost only when somebody picks another.
 */
import {
  ALIAS_MOMENTS,
  aliasEnumValues,
  partCommands,
  type AliasActionWhen,
  type AliasDisplay,
  type AliasPartConfig,
  type AliasPartDef,
  type AliasParts,
} from '@nebulahome/contracts';
import type { UiIconId } from '@nebulahome/ui';

import { defineMessage, text, translate, type Message } from '@/i18n/messages';
import { formatDuration } from '@/lib/duration';
import { takesCommand } from '@/library/alias-command';
import { formatPartValue } from '@/library/alias-model';
import { BINARY_WORDS, ON_OFF_WORDS, stateWord } from '@/library/entity-reading';
import type { ReadingEntity } from '@/library/reading-format';

/** A comparison of two numbers. */
type Operator = 'lt' | 'lte' | 'gt' | 'gte' | 'eq' | 'neq';

/** One thing that can start an action. */
export type AliasStart = {
  /** `c:turn_on`, `gt`, `on`, `to`, `any`. */
  readonly id: string;

  /** "It is turned on", "It rises above a number". */
  readonly label: string;
  readonly icon: UiIconId;

  /** What it writes. */
  readonly when: AliasActionWhen;

  /** Somebody sets the value, or the value changes whatever the cause. */
  readonly group: 'set' | 'change';
};

/** The value an action is of. */
export type StartedPart = {
  readonly defs: readonly AliasPartDef[];
  readonly parts: AliasParts;
  readonly def: AliasPartDef;

  /** What it is now: where a threshold starts from. */
  readonly now: unknown;

  /** How the alias is shown: the words of its on and off. */
  readonly display: Pick<AliasDisplay, 'deviceClass'>;
};

/** What each command does to the value, as somebody would tell it. */
const COMMAND_WORDS: Readonly<Record<string, Message>> = {
  turn_on: defineMessage('aliasEditor.starts.turnOn', 'It is turned on'),
  turn_off: defineMessage('aliasEditor.starts.turnOff', 'It is turned off'),
  press: defineMessage('aliasEditor.starts.press', 'It is pressed'),
  lock: defineMessage('aliasEditor.starts.lock', 'It is locked'),
  unlock: defineMessage('aliasEditor.starts.unlock', 'It is unlocked'),
  open: defineMessage('aliasEditor.starts.open', 'It is opened'),
  close: defineMessage('aliasEditor.starts.close', 'It is closed'),
  stop: defineMessage('aliasEditor.starts.stop', 'It is stopped'),
  play: defineMessage('aliasEditor.starts.play', 'It is told to play'),
  pause: defineMessage('aliasEditor.starts.pause', 'It is paused'),
  next: defineMessage('aliasEditor.starts.next', 'It is told to skip'),
  previous: defineMessage('aliasEditor.starts.previous', 'It is told to go back'),
  volume_up: defineMessage('aliasEditor.starts.volumeUp', 'It is turned up'),
  volume_down: defineMessage('aliasEditor.starts.volumeDown', 'It is turned down'),
  start: defineMessage('aliasEditor.starts.start', 'It is started'),
  dock: defineMessage('aliasEditor.starts.dock', 'It is sent home'),
  resume: defineMessage('aliasEditor.starts.resume', 'It is resumed'),
  locate: defineMessage('aliasEditor.starts.locate', 'It is asked where it is'),
  clean_rooms: defineMessage('aliasEditor.starts.cleanRooms', 'It is sent to some rooms'),
  clean_spot: defineMessage('aliasEditor.starts.cleanSpot', 'It is sent to clean a spot'),
  install: defineMessage('aliasEditor.starts.install', 'It is told to install'),
  snapshot: defineMessage('aliasEditor.starts.snapshot', 'It is told to take a picture'),
  record: defineMessage('aliasEditor.starts.record', 'It is told to record'),
};

/** A comparison, before its number: "It is set above 60 %". */
export const COMPARISONS: Readonly<Record<Operator, Message>> = {
  gt: defineMessage('aliasEditor.compare.above', 'above'),
  gte: defineMessage('aliasEditor.compare.atLeast', 'at least'),
  lt: defineMessage('aliasEditor.compare.below', 'below'),
  lte: defineMessage('aliasEditor.compare.atMost', 'at most'),
  eq: defineMessage('aliasEditor.compare.exactly', 'exactly'),
  neq: defineMessage('aliasEditor.compare.not', 'not'),
};

/** The same comparison read the other way round. */
const TURNED: Readonly<Record<Operator, Operator>> = {
  gt: 'lt',
  gte: 'lte',
  lt: 'gt',
  lte: 'gte',
  eq: 'eq',
  neq: 'neq',
};

/**
 * A comparison as somebody reads it: a white tone is kept in mireds and read in kelvin, where
 * more of one is less of the other. It is its own opposite, so it goes both ways.
 *
 * @param def - The value.
 * @param operator - The comparison.
 * @returns The comparison, in the unit it is read in.
 */
export function readOperator(def: AliasPartDef, operator: Operator): Operator {
  return def.key === 'color_temp' ? TURNED[operator] : operator;
}

/**
 * What a command does to the value.
 *
 * @param command - The command.
 * @returns "It is turned on"; "It is set" for one that gives it a value.
 */
export function commandWords(command: string): string {
  const words = COMMAND_WORDS[command];

  return words === undefined ? translate('aliasEditor.starts.set', 'It is set') : text(words);
}

/**
 * The names a value may take, each with its words; null for a value that is not one of a few.
 *
 * @param def - The value.
 * @param config - Its configuration.
 * @returns The names.
 */
export function namesOf(
  def: AliasPartDef,
  config: AliasPartConfig,
): readonly { readonly value: string; readonly label: string }[] | null {
  if (def.kind !== 'enum') {
    return null;
  }

  return (aliasEnumValues(def, config) ?? []).map((value) => ({
    value,
    label: config.options?.find((option) => option.value === value)?.label ?? stateWord(value),
  }));
}

/**
 * On or off of a value, in the words of its kind: a door opens, a lamp turns on.
 *
 * @param def - The value.
 * @param display - How the alias is shown.
 * @param isOn - Which.
 * @returns "It becomes open", "It turns on".
 */
function flipWords(def: AliasPartDef, display: StartedPart['display'], isOn: boolean): string {
  const words =
    def.capability === 'sensor_binary' ? BINARY_WORDS[display.deviceClass ?? ''] : undefined;

  if (words !== undefined) {
    return translate('aliasEditor.starts.becomes', 'It becomes {{state}}', {
      state: text(isOn ? words[0] : words[1]).toLowerCase(),
    });
  }

  return isOn
    ? translate('aliasEditor.starts.turnsOn', 'It turns on')
    : translate('aliasEditor.starts.turnsOff', 'It turns off');
}

/**
 * A number to start a threshold from: near what the value is now, and round.
 *
 * @param part - The value.
 * @param share - How far from it: 1.2 for a fifth more.
 * @returns The number, inside what the value can be.
 */
function nearNumber(part: StartedPart, share: number): number {
  const { def, now } = part;
  const config = part.parts[def.key];
  const low = config?.min ?? def.bounds?.min;
  const high = config?.max ?? def.bounds?.max;
  const middle = low !== undefined && high !== undefined ? (low + high) / 2 : 50;
  const wanted = Math.round((typeof now === 'number' ? now : middle) * share);

  return Math.min(high ?? Infinity, Math.max(low ?? -Infinity, wanted));
}

/**
 * Everything that can start an action of a value.
 *
 * @param part - The value.
 * @returns The starts: those of somebody setting it first, then its own changes.
 */
export function startsOf(part: StartedPart): readonly AliasStart[] {
  const { defs, parts, def, display, now } = part;
  const config = parts[def.key];

  if (config === undefined) {
    return [];
  }

  const sets = takesCommand(def, config)
    ? partCommands(defs, parts, def.key).map((command): AliasStart => ({
        id: `c:${command}`,
        label: commandWords(command),
        icon: 'arrow-down-to-line',
        when: { kind: 'command', command, isInstead: false },
        group: 'set',
      }))
    : [];

  if (def.kind === 'press') {
    return sets;
  }

  /**
   * A start by a state.
   *
   * @param id - Its id.
   * @param label - Its words.
   * @param icon - Its glyph.
   * @param to - The state entered; none for any.
   * @returns The start.
   */
  const state = (id: string, label: string, icon: UiIconId, to?: string): AliasStart => ({
    id,
    label,
    icon,
    when: { kind: 'change', change: { kind: 'state', ...(to === undefined ? {} : { to }) } },
    group: 'change',
  });
  /**
   * A start by a number.
   *
   * @param id - The comparison, as it is read.
   * @param label - Its words.
   * @param icon - Its glyph.
   * @param share - Where its number starts, from the value now.
   * @returns The start.
   */
  const cross = (
    id: 'gt' | 'lt' | 'eq',
    label: string,
    icon: UiIconId,
    share: number,
  ): AliasStart => ({
    id,
    label,
    icon,
    when: {
      kind: 'change',
      change: {
        kind: 'numeric',
        operator: readOperator(def, id),
        value: nearNumber(part, share),
      },
    },
    group: 'change',
  });
  const own: AliasStart[] = [];

  if (def.kind === 'number') {
    const isTurned = def.key === 'color_temp';

    own.push(
      cross(
        'gt',
        translate('aliasEditor.starts.rises', 'It rises above a number'),
        'trending-up',
        isTurned ? 0.8 : 1.2,
      ),
      cross(
        'lt',
        translate('aliasEditor.starts.falls', 'It falls below a number'),
        'trending-down',
        isTurned ? 1.2 : 0.8,
      ),
      cross(
        'eq',
        translate('aliasEditor.starts.reaches', 'It reaches an exact number'),
        'equal',
        1,
      ),
    );
  } else if (def.kind === 'boolean') {
    own.push(
      state('on', flipWords(def, display, true), 'circle-check', 'on'),
      state('off', flipWords(def, display, false), 'circle', 'off'),
    );
  } else if (def.kind === 'enum') {
    own.push(
      state(
        'to',
        translate('aliasEditor.starts.certainOne', 'It becomes a certain one'),
        'list-checks',
        namesOf(def, config)?.[0]?.value ?? '',
      ),
    );
  } else if (def.kind === 'text' && !ALIAS_MOMENTS.has(def.capability)) {
    own.push(
      state(
        'to',
        translate('aliasEditor.starts.certainText', 'It becomes a certain text'),
        'type',
        typeof now === 'string' ? now : '',
      ),
    );
  }

  return [
    ...sets,
    ...own,
    state('any', translate('aliasEditor.starts.any', 'It changes in any way'), 'arrow-right-left'),
  ];
}

/**
 * Which start a When is.
 *
 * @param def - The value.
 * @param when - The When.
 * @returns The start's id, whether or not the list has it.
 */
export function startIdOf(def: AliasPartDef, when: AliasActionWhen): string {
  if (when.kind === 'command') {
    return `c:${when.command}`;
  }

  const { change } = when;

  if (change.kind === 'numeric') {
    return readOperator(def, change.operator);
  }

  const to = change.to ?? null;

  if (to === null && (change.from ?? null) === null) {
    return 'any';
  }

  return def.kind === 'boolean' && to !== null ? to : 'to';
}

/**
 * A When moved to another start: the number, how long it must last and whether the command is kept
 * from the devices stay, where the new one has them.
 *
 * @param when - The When as it was.
 * @param start - The start picked.
 * @returns The When.
 */
export function withStart(when: AliasActionWhen, start: AliasStart): AliasActionWhen {
  const next = start.when;

  if (next.kind === 'command') {
    return when.kind === 'command' ? { ...next, isInstead: when.isInstead } : next;
  }

  const kept =
    next.change.kind === 'numeric' && when.kind === 'change' && when.change.kind === 'numeric'
      ? { ...next.change, value: when.change.value }
      : next.change;
  const forMs = when.kind === 'change' && start.id !== 'any' ? when.forMs : undefined;

  return {
    kind: 'change',
    change: kept,
    ...(forMs === undefined || forMs === null ? {} : { forMs }),
  };
}

/** What a When's words need besides itself. */
export type WhenScope = {
  readonly def: AliasPartDef;
  readonly config: AliasPartConfig;
  readonly display: StartedPart['display'];

  /** What the value's number is written from. */
  readonly reading?: ReadingEntity;
};

/**
 * What starts an action, whole: "It is set above 60 %", "It becomes heat for 10 min".
 *
 * @param when - The When.
 * @param scope - The value it is of.
 * @returns The sentence.
 */
export function whenWords(when: AliasActionWhen, scope: WhenScope): string {
  const { def, config, display, reading } = scope;
  /**
   * A number of the value, with its unit.
   *
   * @param value - The number.
   * @returns It, written.
   */
  const number = (value: number): string => formatPartValue(def, value, reading);

  if (when.kind === 'command') {
    const words = commandWords(when.command);

    return when.match === undefined
      ? words
      : translate('aliasEditor.when.matched', '{{words}} {{comparison}} {{value}}', {
          words,
          comparison: text(COMPARISONS[readOperator(def, when.match.operator)]),
          value: number(when.match.value),
        });
  }

  const { change } = when;
  /**
   * The sentence, with how long it must last.
   *
   * @param words - The sentence.
   * @returns It, whole.
   */
  const lasting = (words: string): string =>
    (when.forMs ?? 0) > 0
      ? translate('aliasEditor.when.lasting', '{{words}} for {{duration}}', {
          words,
          duration: formatDuration(when.forMs ?? 0),
        })
      : words;

  if (change.kind === 'numeric') {
    const value = number(change.value);

    switch (readOperator(def, change.operator)) {
      case 'gt': {
        return lasting(translate('aliasEditor.when.rises', 'It rises above {{value}}', { value }));
      }
      case 'gte': {
        return lasting(translate('aliasEditor.when.risesTo', 'It rises to {{value}}', { value }));
      }
      case 'lt': {
        return lasting(translate('aliasEditor.when.falls', 'It falls below {{value}}', { value }));
      }
      case 'lte': {
        return lasting(translate('aliasEditor.when.fallsTo', 'It falls to {{value}}', { value }));
      }
      case 'eq': {
        return lasting(translate('aliasEditor.when.reaches', 'It reaches {{value}}', { value }));
      }
      case 'neq': {
        return lasting(
          translate('aliasEditor.when.leaves', 'It is no longer {{value}}', { value }),
        );
      }
    }
  }

  const names = namesOf(def, config);
  /**
   * A state in words.
   *
   * @param state - The state.
   * @returns The words of its kind.
   */
  const stateWords = (state: string): string =>
    names?.find((name) => name.value === state)?.label.toLowerCase() ??
    (def.kind === 'text' ? `“${state}”` : text(state === 'on' ? ON_OFF_WORDS[0] : ON_OFF_WORDS[1]));
  const from = change.from ?? null;
  const to = change.to ?? null;

  if (to === null) {
    return from === null
      ? translate('aliasEditor.starts.any', 'It changes in any way')
      : translate('aliasEditor.when.noLonger', 'It is no longer {{state}}', {
          state: stateWords(from),
        });
  }

  if (def.kind === 'boolean' && from === null) {
    return lasting(flipWords(def, display, to === 'on'));
  }

  return lasting(
    from === null
      ? translate('aliasEditor.starts.becomes', 'It becomes {{state}}', { state: stateWords(to) })
      : translate('aliasEditor.when.goes', 'It goes from {{from}} to {{to}}', {
          from: stateWords(from),
          to: stateWords(to),
        }),
  );
}

/**
 * The glyph of what starts an action.
 *
 * @param def - The value.
 * @param when - The When.
 * @returns Its icon.
 */
export function whenIcon(def: AliasPartDef, when: AliasActionWhen): UiIconId {
  if (when.kind === 'command') {
    return 'arrow-down-to-line';
  }

  switch (startIdOf(def, when)) {
    case 'gt':
    case 'gte': {
      return 'trending-up';
    }
    case 'lt':
    case 'lte': {
      return 'trending-down';
    }
    case 'eq': {
      return 'equal';
    }
    case 'on': {
      return 'circle-check';
    }
    case 'off': {
      return 'circle';
    }
    case 'to': {
      return def.kind === 'text' ? 'type' : 'list-checks';
    }
    default: {
      return 'arrow-right-left';
    }
  }
}
