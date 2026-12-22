/**
 * The island at the top left of the scene editor (`IdentityIsland`): whether it is being applied,
 * whether it cannot be for something the house lacks, how the last time went or that there never
 * was one, and how many entities it sets.
 */
import type { Ref } from 'react';
import { useTranslation } from 'react-i18next';

import type { SceneLastRun, SceneRunResult } from '@nebulahome/contracts';
import type { StatusDotTone } from '@nebulahome/ui';

import { runDayTime } from '@/lib/format-time';
import { IdentityIsland, type EditorStatus } from '@/routes/library/editor/islands/identity-island';
import { SceneChangesMenu } from '@/routes/library/scene-editor/islands/scene-changes-menu';
import { useSceneHouse } from '@/routes/library/scene-editor/scene-house';
import { ownedBy } from '@/routes/library/scene-editor/scene-rows';
import { useScene } from '@/routes/library/scene-editor/scene-store';
import { countWords } from '@/routes/library/targets/target-words';

/** What the island needs. */
export type SceneIdentityIslandProps = {
  /** The last time it was applied; null when it never was or is new. */
  readonly lastRun: SceneLastRun | null;

  /** How many of the things it names the house does not have. */
  readonly missing: number;

  /** Goes back to the list. */
  readonly onBack: () => void;

  /** The island's element, which the actions island keeps clear of. */
  readonly ref?: Ref<HTMLDivElement>;
};

/** The dot of each way a scene ends. */
const RUN_TONES: Readonly<Record<SceneRunResult, StatusDotTone>> = {
  applied: 'success',
  partial: 'warning',
  rolled_back: 'danger',
  failed: 'danger',
};

/**
 * Renders the island.
 *
 * @param props - See {@link SceneIdentityIslandProps}.
 * @returns The island.
 */
export function SceneIdentityIsland(props: SceneIdentityIslandProps) {
  const { lastRun, missing, onBack, ref } = props;
  const { t } = useTranslation();
  const house = useSceneHouse();
  const { name, icon, members } = useScene((state) => state.draft);
  const isApplying = useScene((state) => state.sending === 'apply');
  const count = [...ownedBy(members, house.house).values()].reduce(
    (sum, entities) => sum + entities.length,
    0,
  );

  /**
   * How the last time went, in words.
   *
   * @param run - The last time.
   * @returns "Applied today 20:47".
   */
  const lastWords = (run: SceneLastRun): string => {
    const when = runDayTime(new Date(run.time));

    switch (run.result) {
      case 'applied': {
        return t('sceneEditor.identity.applied', 'Applied {{when}}', { when });
      }
      case 'partial': {
        return t('sceneEditor.identity.partial', 'Partly applied {{when}}', { when });
      }
      case 'rolled_back': {
        return t('sceneEditor.identity.putBack', 'Put back {{when}}', { when });
      }
      case 'failed': {
        return t('sceneEditor.identity.failed', 'Not applied {{when}}', { when });
      }
    }
  };

  const status: EditorStatus = isApplying
    ? { tone: 'cyan', isBusy: true, text: t('sceneEditor.identity.applying', 'Applying now') }
    : missing > 0
      ? {
          tone: 'danger',
          text: t('sceneEditor.identity.missing', {
            count: missing,
            defaultValue_one: 'Can’t apply: an entity is missing',
            defaultValue_other: 'Can’t apply: {{count}} are missing',
          }),
        }
      : lastRun === null
        ? { tone: 'neutral', text: t('sceneEditor.identity.never', 'Never applied') }
        : { tone: RUN_TONES[lastRun.result], text: lastWords(lastRun) };

  return (
    <IdentityIsland
      ref={ref}
      label={t('sceneEditor.identity.label', 'Scene')}
      backLabel={t('sceneEditor.identity.back', 'Back to Scenes')}
      onBack={onBack}
      icon={icon}
      fallbackIcon="clapperboard"
      name={name === '' ? t('sceneEditor.identity.untitled', 'New scene') : name}
      status={{ ...status, text: `${status.text} · ${countWords(count)}` }}
      changes={<SceneChangesMenu />}
    />
  );
}
