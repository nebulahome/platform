/**
 * What each block of the flow says: an input's face, an action's lines, and what is wrong with
 * either, on the block it is about.
 *
 * Pure: worked out from the draft, the alias as last read and the house, so the whole of it is
 * tested without a page.
 */
import {
  aliasExpressionNames,
  aliasExpressionProblem,
  ENTITY_ID_PATTERN,
  forEachBlock,
  isAliasValueName,
  missingOf,
  referencesOfBlock,
  type AliasAction,
  type AliasPartConfig,
  type AliasPartDef,
} from '@nebulahome/contracts';
import type { BlockIssue, PlateLine, UiIconId } from '@nebulahome/ui';

import { text, translate } from '@/i18n/messages';
import { conditionsPhrase } from '@/lib/block-summary';
import { runDayTime } from '@/lib/format-time';
import { without } from '@/lib/without';
import { treeOfAction, type AliasDraft } from '@/library/alias-draft';
import { formatPartValue, partLabel, uiIcon } from '@/library/alias-model';
import { whenIcon, whenWords } from '@/library/alias-starts';
import { RULE_LABELS, SOURCE_LABELS } from '@/library/alias-words';
import { stateWord } from '@/library/entity-reading';
import type { AliasScope } from '@/routes/library/aliases/editor/alias-scope';
import { settingTint } from '@/routes/library/set-entity/setting-words';
import { countWords, domainIcon } from '@/routes/library/targets/target-words';
import { faceOf } from '@/routes/library/tree/block-face';

/** How many steps an action shows before it says how many more there are. */
const SHOWN_STEPS = 3;

/** The colour of each value that is not simply what the alias is. */
const PART_TINTS: Readonly<Record<string, string>> = {
  current_temperature: 'var(--color-cyan)',
  humidity: 'var(--color-cyan)',
  target_humidity: 'var(--color-cyan)',
  mode: 'var(--color-primary)',
  color_temp: 'var(--color-heat)',
  motion: 'var(--color-violet)',
  preset: 'var(--color-violet)',
  effect: 'var(--color-violet)',
  media_title: 'var(--color-violet)',
  media_artist: 'var(--color-violet)',
  media_image: 'var(--color-violet)',
  is_open: 'var(--color-cyan)',
  tilt: 'var(--color-cyan)',
  recording: 'var(--color-danger)',
  progress: 'var(--color-success)',
  latest_version: 'var(--color-success)',
};

/** What a block of the flow is worked out from. */
export type FlowSource = Pick<
  AliasScope,
  | 'defs'
  | 'issuesOf'
  | 'detail'
  | 'entity'
  | 'house'
  | 'isAnswering'
  | 'check'
  | 'lastRun'
  | 'reading'
> & { readonly draft: AliasDraft };

/** What fixes an input: the pickers and the places it opens. */
export type InputFix = 'choose' | 'formula' | 'code';

/** An issue that says what puts it right, by name: the flow knows how. */
export type FlowIssue = Omit<BlockIssue, 'action'> & { readonly fix?: InputFix };

/** The face of an input. */
export type InputFace = {
  readonly icon: UiIconId;
  readonly note: string;
  readonly title: string;
  readonly isMono: boolean;
  readonly isStacked: boolean;
};

/**
 * The colour of what an alias is.
 *
 * @param domain - The domain it behaves as.
 * @returns A CSS colour.
 */
export function aliasTint(domain: string): string {
  return settingTint([], domain);
}

/**
 * The colour of one of its values.
 *
 * @param def - The value.
 * @param domain - The domain the alias behaves as.
 * @returns A CSS colour.
 */
export function partTint(def: AliasPartDef, domain: string): string {
  return PART_TINTS[def.key] ?? aliasTint(domain);
}

/**
 * Several entities in words: "3 lights" when they are all of a kind.
 *
 * @param ids - The entities.
 * @param source - The house.
 * @returns The words.
 */
export function manyWords(ids: readonly string[], source: Pick<FlowSource, 'house'>): string {
  const domains = new Set(ids.map((id) => source.house.entityOf(id)?.domain ?? ''));
  const [only] = domains;

  return countWords(ids.length, domains.size === 1 && only !== '' ? only : undefined);
}

/**
 * Where a command to a value goes by itself: the device it follows, or several.
 *
 * @param config - The value's configuration.
 * @param source - The house.
 * @returns The words, or null for one that is kept or worked out.
 */
export function goesTo(config: AliasPartConfig, source: Pick<FlowSource, 'house'>): string | null {
  if (config.from === 'entity' && config.entity !== '') {
    return source.house.names.entity(config.entity) ?? config.entity;
  }

  return config.from === 'entities' && config.entities.length > 0
    ? manyWords(config.entities, source)
    : null;
}

/**
 * What a stored value may be, in a few words.
 *
 * @param def - The value.
 * @param config - Its configuration.
 * @param source - What its number is written from.
 * @returns "5 to 30 °C", "Off, Heat", "Any text".
 */
function storedWords(
  def: AliasPartDef,
  config: AliasPartConfig,
  source: Pick<FlowSource, 'reading'>,
): string {
  switch (def.kind) {
    case 'number': {
      const low = config.min ?? def.bounds?.min;
      const high = config.max ?? def.bounds?.max;

      if (low === undefined || high === undefined) {
        return translate('aliasEditor.stored.number', 'Any number');
      }

      // A white tone is kept in mireds, where the warmest is the highest.
      const [from, to] = def.key === 'color_temp' ? [high, low] : [low, high];

      return translate('aliasEditor.stored.range', '{{from}} to {{to}}', {
        from: formatPartValue(def, from, source.reading),
        to: formatPartValue(def, to, source.reading),
      });
    }
    case 'enum': {
      const names =
        config.options?.map((option) => option.label) ??
        (config.offered ?? def.values ?? []).map(stateWord);

      return names.length === 0
        ? translate('aliasEditor.stored.name', 'Any name')
        : names.join(', ');
    }
    case 'boolean': {
      return translate('aliasEditor.stored.either', '{{yes}} or {{no}}', {
        yes: formatPartValue(def, true),
        no: formatPartValue(def, false).toLowerCase(),
      });
    }
    case 'press': {
      return translate('aliasEditor.stored.press', 'A press, nothing to keep');
    }
    case 'color': {
      return translate('aliasEditor.stored.colour', 'Any colour');
    }
    default: {
      return def.capability === 'time_of_day'
        ? translate('aliasEditor.stored.time', 'Any time')
        : def.capability === 'date' || def.capability === 'datetime'
          ? translate('aliasEditor.stored.date', 'Any date')
          : translate('aliasEditor.stored.text', 'Any text');
    }
  }
}

/**
 * The face of the block a value comes from.
 *
 * @param def - The value.
 * @param source - What it is worked out from.
 * @param shared - How many values follow the same.
 * @returns The face.
 */
export function inputFace(def: AliasPartDef, source: FlowSource, shared = 1): InputFace {
  const config = source.draft.parts[def.key] ?? { from: 'stored' };
  const note = text(SOURCE_LABELS[config.from]);
  const plain = { note, isMono: false, isStacked: false };
  const several =
    shared === 1
      ? ''
      : ` · ${translate('aliasEditor.input.values', {
          count: shared,
          defaultValue_one: '{{count}} value',
          defaultValue_other: '{{count}} values',
        })}`;

  switch (config.from) {
    case 'stored': {
      return { ...plain, icon: 'database', title: storedWords(def, config, source) };
    }
    case 'entity': {
      const entity = source.house.entityOf(config.entity);

      return {
        ...plain,
        note: `${note}${several}`,
        icon:
          entity === undefined
            ? config.entity === ''
              ? 'circle-dashed'
              : 'triangle-alert'
            : domainIcon(entity.domain),
        title:
          config.entity === ''
            ? translate('aliasEditor.input.choose', 'Choose a device')
            : (entity?.name ?? config.entity),
        isMono: config.entity !== '' && entity === undefined && !source.house.isPending,
      };
    }
    case 'entities': {
      const [first] = config.entities;
      const domain = source.house.entityOf(first ?? '')?.domain;

      return {
        ...plain,
        note: `${note}${several}`,
        icon: domain === undefined ? 'layers' : domainIcon(domain),
        title:
          config.entities.length === 0
            ? translate('aliasEditor.input.chooseSeveral', 'Choose devices')
            : translate('aliasEditor.input.many', '{{devices}}, {{rule}}', {
                devices: manyWords(config.entities, source),
                rule: text(RULE_LABELS[config.rule]).toLowerCase(),
              }),
        isStacked: config.entities.length > 1,
      };
    }
    case 'formula': {
      return {
        ...plain,
        icon: 'square-function',
        title:
          config.formula.trim() === ''
            ? translate('aliasEditor.input.noFormula', 'Nothing written yet')
            : config.formula,
        isMono: config.formula.trim() !== '',
      };
    }
    case 'code': {
      return { ...plain, icon: 'braces', title: `${config.function}()`, isMono: true };
    }
  }
}

/**
 * What a value follows, when others may follow the same: they share one block.
 *
 * @param config - The value's configuration.
 * @returns What tells it from the others, or null for one that stands alone.
 */
export function sourceKey(config: AliasPartConfig | undefined): string | null {
  if (config?.from === 'entity' && config.entity !== '') {
    return config.entity;
  }

  return config?.from === 'entities' && config.entities.length > 1
    ? [...config.entities, config.rule].join(',')
    : null;
}

/**
 * What is wrong with where a value comes from.
 *
 * @param def - The value.
 * @param source - What it is worked out from.
 * @returns The first thing wrong, or null.
 */
export function inputIssue(def: AliasPartDef, source: FlowSource): FlowIssue | null {
  const { draft, house, detail, check } = source;
  const config = draft.parts[def.key];

  if (config === undefined) {
    return null;
  }

  const saved = detail.alias.parts[def.key];
  // What the engine said is about the setup it runs, not about one being written.
  const isRunning = saved !== undefined && sameSource(saved, config);
  const { lastError } = detail.alias;
  const failure =
    isRunning && lastError?.part === def.key && detail.alias.code === draft.code ? lastError : null;

  switch (config.from) {
    case 'stored': {
      return null;
    }
    case 'entity':
    case 'entities': {
      const ids: readonly string[] =
        config.from === 'entity' ? (config.entity === '' ? [] : [config.entity]) : config.entities;

      if (ids.length === 0) {
        return {
          tone: 'warning',
          text: translate('aliasEditor.issue.noDevice', 'No device yet'),
          fix: 'choose',
        };
      }

      const gone = house.isPending ? [] : ids.filter((id) => house.entityOf(id) === undefined);
      const [first] = gone;

      if (first !== undefined) {
        return {
          tone: 'danger',
          text:
            config.from === 'entity'
              ? translate('aliasEditor.issue.gone', 'Not in this house')
              : gone.length === 1
                ? translate('aliasEditor.issue.goneOne', '{{id}} is gone', { id: first })
                : translate('aliasEditor.issue.goneMany', {
                    count: gone.length,
                    defaultValue_one: '{{count}} is gone',
                    defaultValue_other: '{{count}} are gone',
                  }),
          note: gone.join(', '),
          fix: 'choose',
        };
      }

      const silent = ids.filter((id) => !source.isAnswering(id));

      if (silent.length === 0) {
        return null;
      }

      const words =
        config.from === 'entity'
          ? translate('aliasEditor.issue.silent', 'Not answering')
          : translate('aliasEditor.issue.silentMany', {
              count: silent.length,
              defaultValue_one: '{{count}} not answering',
              defaultValue_other: '{{count}} not answering',
            });

      return {
        tone: 'warning',
        text:
          draft.ifOneStops === 'last_known'
            ? translate('aliasEditor.issue.kept', '{{problem}}, last value kept', {
                problem: words,
              })
            : words,
        note: silent.map((id) => house.names.entity(id) ?? id).join(', '),
      };
    }
    case 'formula': {
      if (config.formula.trim() === '') {
        return {
          tone: 'warning',
          text: translate('aliasEditor.issue.noFormula', 'No formula yet'),
          fix: 'formula',
        };
      }

      const problem = aliasExpressionProblem(config.formula);

      if (problem !== null) {
        return { tone: 'danger', text: problem, fix: 'formula' };
      }

      const gone = house.isPending
        ? []
        : [...new Set(aliasExpressionNames(config.formula))]
            .map((name) => name.split('.').slice(0, 2).join('.'))
            .filter((id) => ENTITY_ID_PATTERN.test(id) && house.entityOf(id) === undefined);
      const [first] = gone;

      if (first !== undefined) {
        return {
          tone: 'danger',
          text: translate('aliasEditor.issue.goneOne', '{{id}} is gone', { id: first }),
          note: gone.join(', '),
          fix: 'formula',
        };
      }

      return failure === null ? null : { tone: 'danger', text: failure.message, fix: 'formula' };
    }
    case 'code': {
      const fn = check.functions.find((each) => each.name === config.function);

      // Code that cannot be read has no functions at all: its wrong line is said instead.
      if (fn === undefined && (draft.code.trim() === '' || check.functions.length > 0)) {
        return {
          tone: 'warning',
          text: translate('aliasEditor.issue.noFunction', 'No such function yet'),
          fix: 'code',
        };
      }

      const problem = check.problems.find(
        (each) =>
          each.severity === 'error' &&
          (fn === undefined || (each.line >= fn.line && each.line <= fn.endLine)),
      );

      if (problem !== undefined) {
        return {
          tone: 'danger',
          text: translate('aliasEditor.issue.wrongLine', 'Line {{line}} is wrong', {
            line: problem.line,
          }),
          note: problem.message,
          fix: 'code',
        };
      }

      return failure === null
        ? null
        : {
            tone: 'danger',
            text:
              failure.line === null
                ? failure.message
                : translate('aliasEditor.issue.stopsAt', 'Stops at line {{line}}', {
                    line: failure.line,
                  }),
            note: failure.message,
            fix: 'code',
          };
    }
  }
}

/**
 * Whether two configurations come from the same thing, whatever their settings and actions.
 *
 * @param one - One.
 * @param other - The other.
 * @returns True when they do.
 */
function sameSource(one: AliasPartConfig, other: AliasPartConfig): boolean {
  return (
    one.from === other.from &&
    (one.from !== 'formula' || (other.from === 'formula' && one.formula === other.formula)) &&
    (one.from !== 'code' || (other.from === 'code' && one.function === other.function))
  );
}

/**
 * An action as an automation in small, a line for each thing: what starts it, whether the command
 * is kept from the devices, what it checks, and its first steps.
 *
 * @param def - The value it is of.
 * @param action - The action.
 * @param source - What it is worked out from.
 * @returns The lines, from the first to the last.
 */
export function actionLines(
  def: AliasPartDef,
  action: AliasAction,
  source: FlowSource,
): readonly PlateLine[] {
  const config = source.draft.parts[def.key] ?? { from: 'stored' };
  const { names } = source.house;
  const devices = goesTo(config, source);
  const shown = action.then.length > SHOWN_STEPS ? SHOWN_STEPS - 1 : action.then.length;

  return [
    { icon: whenIcon(def, action.when), tone: 'when', text: actionTitle(def, action, source) },
    ...(action.when.kind === 'command' && action.when.isInstead && devices !== null
      ? [
          {
            icon: 'unplug',
            tone: 'muted',
            text: translate('aliasEditor.action.notSent', 'Not sent to {{devices}}', { devices }),
          } as const,
        ]
      : []),
    ...(action.if.length > 0
      ? [
          {
            icon: 'list-filter',
            tone: 'if',
            text: translate('aliasEditor.action.onlyIf', 'Only if {{conditions}}', {
              conditions: conditionsPhrase(action.if, names),
            }),
          } as const,
        ]
      : []),
    ...action.then.slice(0, shown).map((step): PlateLine => {
      const face = faceOf(step, 'action', names);

      return {
        icon: face.glyph,
        tone: face.lane === 'control' ? 'control' : 'then',
        text: face.summary,
        isDisabled: step.isEnabled === false,
      };
    }),
    ...(action.then.length > shown
      ? [
          {
            icon: 'ellipsis',
            tone: 'muted',
            text: translate('aliasEditor.action.more', {
              count: action.then.length - shown,
              defaultValue_one: '{{count}} more',
              defaultValue_other: '{{count}} more',
            }),
          } as const,
        ]
      : []),
  ];
}

/**
 * What an action is called: its own name, or what starts it.
 *
 * @param def - The value it is of.
 * @param action - The action.
 * @param source - What it is worked out from.
 * @returns The words.
 */
export function actionTitle(
  def: AliasPartDef,
  action: AliasAction,
  source: Pick<FlowSource, 'draft' | 'reading'>,
): string {
  return (
    action.name ??
    whenWords(action.when, {
      def,
      config: source.draft.parts[def.key] ?? { from: 'stored' },
      display: source.draft.display,
      reading: source.reading,
    })
  );
}

/**
 * What is wrong with an action: what the API would refuse, what the house does not have, nothing
 * to do yet, or how it failed the last time.
 *
 * @param def - The value it is of.
 * @param action - The action.
 * @param source - What it is worked out from.
 * @param isEdited - Whether it changed since the last save: how the old one went says nothing.
 * @returns The first thing wrong, or null.
 */
export function actionIssue(
  def: AliasPartDef,
  action: AliasAction,
  source: FlowSource,
  isEdited: boolean,
): FlowIssue | null {
  if (action.then.length === 0) {
    return {
      tone: 'warning',
      text: translate('aliasEditor.issue.noSteps', 'No steps yet'),
      note: translate('aliasEditor.issue.noStepsNote', 'It does nothing until it has a step.'),
    };
  }

  const config = source.draft.parts[def.key];
  const [refused] =
    config === undefined
      ? []
      : source
          .issuesOf({
            ...source.draft.parts,
            [def.key]: { ...config, actions: [action] },
          })
          .filter((issue) => issue.part === def.key && !isAboutSource(issue.message, def, source));

  if (refused !== undefined) {
    return { tone: 'danger', text: refused.message.replace(`${def.label}: `, '') };
  }

  const missing = missingIn(action, source);

  if (missing.length > 0) {
    return {
      tone: 'danger',
      text: translate('aliasEditor.issue.goneOne', '{{id}} is gone', { id: missing[0] ?? '' }),
      note: missing.join(', '),
    };
  }

  const last = source.lastRun(def.key, action.id);

  return isEdited || (last?.result !== 'failed' && last?.result !== 'timeout')
    ? null
    : {
        tone: 'danger',
        text: translate('aliasEditor.issue.failed', 'Failed {{when}}: {{reason}}', {
          when: runDayTime(last.at),
          reason: last.error ?? translate('aliasEditor.issue.failedStep', 'a step did not work'),
        }),
      };
}

/**
 * Whether a problem is about where the value comes from, which its input says.
 *
 * @param message - The problem.
 * @param def - The value.
 * @param source - What it is worked out from.
 * @returns True when it is there without any action.
 */
function isAboutSource(message: string, def: AliasPartDef, source: FlowSource): boolean {
  const now: AliasPartConfig = source.draft.parts[def.key] ?? { from: 'stored' };
  const config = without(now, 'actions');

  return source
    .issuesOf({ ...source.draft.parts, [def.key]: config })
    .some((issue) => issue.message === message);
}

/**
 * What an action names that the house does not have.
 *
 * @param action - The action.
 * @param source - The house.
 * @returns The ids, each once.
 */
function missingIn(action: AliasAction, source: Pick<FlowSource, 'house'>): string[] {
  const { house } = source;

  if (house.isPending) {
    return [];
  }

  const missing = new Set<string>();

  forEachBlock(treeOfAction(action), (visited) => {
    const gone = missingOf(referencesOfBlock(visited.block), {
      /**
       * Whether the house has an entity; one not chosen yet is said in its own panel.
       *
       * @param id - The entity.
       * @returns True when it has.
       */
      entity: (id) => id === '' || isAliasValueName(id) || house.entityOf(id) !== undefined,
      /**
       * An alias names no room.
       *
       * @returns True.
       */
      area: () => true,
      /**
       * An alias names no tag.
       *
       * @returns True.
       */
      tag: () => true,
    });

    for (const id of gone.entities) {
      missing.add(id);
    }
  });

  return [...missing];
}

/**
 * The parts an alias has, in the order its type lists them.
 *
 * @param defs - The type's parts.
 * @param draft - The alias.
 * @returns The parts.
 */
export function partsOf(
  defs: readonly AliasPartDef[],
  draft: Pick<AliasDraft, 'parts'>,
): readonly AliasPartDef[] {
  return defs.filter((def) => draft.parts[def.key] !== undefined);
}

/**
 * The parts an alias could still have: those that go together count once, as the first of them.
 *
 * @param defs - The type's parts.
 * @param draft - The alias.
 * @returns The parts.
 */
export function freeParts(
  defs: readonly AliasPartDef[],
  draft: Pick<AliasDraft, 'parts'>,
): readonly AliasPartDef[] {
  const groups = new Set<string>();

  return defs.filter((def) => {
    if (draft.parts[def.key] !== undefined || (def.group !== undefined && groups.has(def.group))) {
      return false;
    }

    if (def.group !== undefined) {
      groups.add(def.group);
    }

    return true;
  });
}

/**
 * The icon of a value.
 *
 * @param def - The value.
 * @returns Its icon.
 */
export function partIcon(def: AliasPartDef): UiIconId {
  return uiIcon(def.icon);
}

/**
 * Everything the API would refuse, by the value it is about: what Save says before it asks.
 *
 * @param source - What it is worked out from.
 * @returns The first problem with its value's name, or null when it can be saved.
 */
export function blockerOf(source: Pick<FlowSource, 'defs' | 'draft' | 'issuesOf'>): string | null {
  const { defs, draft } = source;

  for (const def of partsOf(defs, draft)) {
    const config = draft.parts[def.key];
    const isEmpty =
      (config?.from === 'entity' && config.entity === '') ||
      (config?.from === 'entities' && config.entities.length === 0);

    if (isEmpty) {
      return translate('aliasEditor.save.noDevice', '{{part}}: choose where it comes from', {
        part: partLabel(def),
      });
    }

    const empty = config?.actions?.find((action) => action.then.length === 0);

    if (empty !== undefined) {
      return translate('aliasEditor.save.noSteps', '{{part}}: an action has no steps yet', {
        part: partLabel(def),
      });
    }
  }

  const [issue] = source.issuesOf(draft.parts);

  return issue?.message ?? null;
}
