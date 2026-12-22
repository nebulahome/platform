/**
 * How applying a scene went, said in a toast - wherever it was applied from: the list, the
 * editor, a dashboard card, the palette. All of it is a success; some that did not answer is a
 * warning naming them, with Try again; everything put back, or nothing done, is an error.
 */
import type { SceneRun } from '@nebulahome/contracts';
import { toast } from '@nebulahome/ui';

import { listFormat, numberFormat } from '@/i18n/formatters';
import { translate } from '@/i18n/messages';
import { whyFailed } from '@/lib/error-message';

/** What the message can add, where the caller has it. */
export type SceneAppliedOptions = {
  /** Names an entity. */
  readonly nameOf?: ((entityId: string) => string) | undefined;

  /** Applies the scene again. */
  readonly onRetry?: (() => void) | undefined;
};

/**
 * How long it took, in seconds to a tenth.
 *
 * @param ms - Milliseconds.
 * @returns `0.8 s`.
 */
export function tookText(ms: number): string {
  return numberFormat({
    style: 'unit',
    unit: 'second',
    unitDisplay: 'short',
    maximumFractionDigits: 1,
  }).format(ms / 1000);
}

/**
 * A few names in a sentence: "TV and Floor lamp", "TV, Floor lamp and 3 more".
 *
 * @param names - The names.
 * @returns The words.
 */
export function namesText(names: readonly string[]): string {
  const shown = names.length <= 3 ? names : names.slice(0, 2);
  const more = names.length - shown.length;

  return listFormat({ style: 'long', type: 'conjunction' }).format(
    more === 0
      ? shown
      : [
          ...shown,
          translate('sceneApply.more', {
            count: more,
            defaultValue_one: '{{count}} more',
            defaultValue_other: '{{count}} more',
          }),
        ],
  );
}

/**
 * Says how applying went.
 *
 * @param run - What the server reported.
 * @param name - The scene's name.
 * @param options - See {@link SceneAppliedOptions}.
 */
export function toastSceneApplied(
  run: Pick<SceneRun, 'result' | 'durationMs' | 'entities'>,
  name: string,
  options: SceneAppliedOptions = {},
): void {
  const { nameOf = (entityId: string) => entityId, onRetry } = options;
  const failed = run.entities.filter((entity) => entity.result === 'failed');
  const applied = run.entities.filter((entity) => entity.result === 'ok').length;
  const who = namesText(failed.map((entity) => nameOf(entity.entityId)));
  const silent = translate('sceneApply.silent', {
    count: failed.length,
    who,
    defaultValue_one: '{{who}} did not answer.',
    defaultValue_other: '{{who}} did not answer.',
  });
  const retry =
    onRetry === undefined
      ? {}
      : { action: { label: translate('sceneApply.retry', 'Try again'), onSelect: onRetry } };

  switch (run.result) {
    case 'applied': {
      toast.success({
        title: translate('sceneApply.applied', '{{name}} applied', { name }),
        message: translate('sceneApply.appliedNote', {
          count: applied,
          time: tookText(run.durationMs),
          defaultValue_one: '{{count}} entity in {{time}}.',
          defaultValue_other: '{{count}} entities in {{time}}.',
        }),
      });
      break;
    }
    case 'partial': {
      toast.warning({
        title: translate('sceneApply.partial', '{{applied}} of {{total}} applied', {
          applied,
          total: applied + failed.length,
        }),
        message: silent,
        ...retry,
      });
      break;
    }
    case 'rolled_back': {
      toast.error({
        title: translate('sceneApply.putBack', '{{name}} was put back', { name }),
        message: `${silent} ${translate('sceneApply.putBackNote', 'Everything went back to how it was.')}`,
        ...retry,
      });
      break;
    }
    case 'failed': {
      toast.error({
        title: translate('sceneApply.failed', 'Couldn’t apply {{name}}', { name }),
        ...(failed.length === 0 ? {} : { message: silent }),
        ...retry,
      });
      break;
    }
  }
}

/**
 * Says why nothing was applied.
 *
 * @param error - What went wrong.
 * @param name - The scene's name.
 */
export function toastSceneFailed(error: unknown, name: string): void {
  toast.error({
    title: translate('sceneApply.failed', 'Couldn’t apply {{name}}', { name }),
    ...whyFailed(error),
  });
}
