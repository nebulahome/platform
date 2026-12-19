/**
 * How a block shows on the tree: its lane, glyph, kind, sentence, and the one word it shows from
 * far away.
 *
 * The kind and the sentence are the editor's own (`editor-choices.ts`, `block-summary.ts`), so a
 * block reads the same on the tree, in its panel and in a run's trace; a block's name, when it has
 * one, stands for its sentence.
 */
import type { AutomationAction, AutomationTrigger, ConditionNode } from '@nebulahome/contracts';
import type { BlockLane, UiIconId } from '@nebulahome/ui';

import { defineMessage, text } from '@/i18n/messages';
import {
  actionSummary,
  conditionSummary,
  triggerSummary,
  type BlockNames,
} from '@/lib/block-summary';
import { formatDuration } from '@/lib/duration';
import type { BlockFamily } from '@/library/block-path';
import {
  CONTROL_KINDS,
  conditionKindOf,
  glyphForKind,
  labelForKind,
  triggerKindOf,
} from '@/routes/library/editor-choices';
import { targetShort } from '@/routes/library/targets/target-words';

/**
 * A trigger's glyph.
 *
 * @param trigger - The trigger.
 * @returns Its icon: a time is a clock or a timer, the sun a sunrise or a sunset.
 */
export function triggerGlyph(trigger: AutomationTrigger): UiIconId {
  switch (trigger.type) {
    case 'time': {
      return trigger.at.kind === 'cron' ? 'timer' : 'clock';
    }
    case 'sun': {
      return ['sunrise', 'dawn', 'golden_hour_end', 'blue_hour_start', 'polar_night_end'].includes(
        trigger.event,
      )
        ? 'sunrise'
        : trigger.event === 'solar_noon' || trigger.event === 'elevation_changed'
          ? 'sun'
          : 'sunset';
    }
    case 'quiet': {
      return 'moon';
    }
    case 'calendar': {
      return 'calendar';
    }
    case 'entity': {
      return trigger.change.kind === 'numeric' ? 'gauge' : 'activity';
    }
    case 'event': {
      return 'radio';
    }
    case 'manual': {
      return 'mouse-pointer-click';
    }
    case 'webhook': {
      return 'webhook';
    }
  }
}

/** The glyph of Set entity by what it tells the entity (N-Blocks-Actions). */
const COMMAND_GLYPHS: Readonly<Partial<Record<string, UiIconId>>> = {
  on_off: 'power',
  level: 'lightbulb',
  color_hs: 'lightbulb',
  color_temp: 'lightbulb',
  cover: 'blinds',
  lock: 'lock',
  thermostat: 'thermometer',
  media_player: 'volume-2',
  select: 'list',
  vacuum: 'bot',
  lawn_mower: 'bot',
  camera: 'camera',
  button: 'circle-dot',
  update: 'download',
  number: 'hash',
  custom: 'package',
};

/**
 * A block's glyph: Set entity's says what it sets, every other kind has its own.
 *
 * @param action - The block.
 * @returns The glyph.
 */
export function actionGlyph(action: AutomationAction): UiIconId {
  return (
    (action.type === 'command'
      ? COMMAND_GLYPHS[action.commands[0]?.capability ?? '']
      : undefined) ?? glyphForKind('action', action.type)
  );
}

/** The far words of the blocks that have no name of their own to show. */
const FAR_WORDS = {
  waitFor: defineMessage('automationTree.far.waitFor', 'Wait for'),
  http: defineMessage('automationTree.far.http', 'HTTP'),
} as const;

/** A block's face on the tree. */
export type BlockFace = {
  readonly lane: BlockLane;
  readonly glyph: UiIconId;

  /** What kind of block: Set entity, If / else. */
  readonly kind: string;

  /** Its name, or the sentence that says what it does. */
  readonly summary: string;

  /** The one word it shows from far away. */
  readonly farLabel: string;
};

/**
 * The word an action shows from far away, when it has no name.
 *
 * @param action - The action.
 * @param names - The house.
 * @returns The word: the entity, the scene, the wait.
 */
function farOf(action: AutomationAction, names: BlockNames): string {
  switch (action.type) {
    case 'command': {
      return targetShort(action.target, {
        entity: names.entity,
        /**
         * Looks up an area name.
         *
         * @param key - Area key.
         * @returns Area display name, if known.
         */
        area: (key) => names.area?.(key),
        /**
         * Looks up a tag name.
         *
         * @param key - Tag key.
         * @returns Tag display name, if known.
         */
        tag: (key) => names.tag?.(key),
      });
    }
    case 'scene': {
      return names.scene?.(action.sceneKey) ?? action.sceneKey;
    }
    case 'automation': {
      return names.automation?.(action.automationKey) ?? action.automationKey;
    }
    case 'wait_duration': {
      return formatDuration(action.durationMs);
    }
    case 'wait_for':
    case 'wait_for_trigger': {
      return text(FAR_WORDS.waitFor);
    }
    case 'http_request': {
      return text(FAR_WORDS.http);
    }
    case 'package_service': {
      return action.packageId;
    }
    default: {
      return labelForKind('action', action.type);
    }
  }
}

/**
 * A block's face.
 *
 * @param block - The block.
 * @param family - Its family.
 * @param names - The house, for the names in its sentence.
 * @returns How it shows.
 */
export function faceOf(block: object, family: BlockFamily, names: BlockNames): BlockFace {
  const name = (block as { readonly name?: string }).name;

  if (family === 'trigger') {
    const trigger = block as AutomationTrigger;
    const summary = name ?? triggerSummary(trigger, names);

    return {
      lane: 'when',
      glyph: triggerGlyph(trigger),
      kind: labelForKind('trigger', triggerKindOf(trigger)),
      summary,
      farLabel: summary,
    };
  }

  if (family === 'condition') {
    const condition = block as ConditionNode;
    const kind = conditionKindOf(condition);
    const summary = name ?? conditionSummary(condition, names);

    return {
      lane: 'if',
      glyph: glyphForKind('condition', kind),
      kind: labelForKind('condition', kind),
      summary,
      farLabel: summary,
    };
  }

  const action = block as AutomationAction;

  return {
    lane: CONTROL_KINDS.has(action.type) ? 'control' : 'then',
    glyph: actionGlyph(action),
    kind: labelForKind('action', action.type),
    summary: name ?? actionSummary(action, names),
    farLabel: name ?? farOf(action, names),
  };
}
