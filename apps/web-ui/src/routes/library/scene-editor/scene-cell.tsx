/**
 * One block of the grid: what an entity, or a room's lights, will be.
 *
 * It reads from the store only what is its own - whether it is open, chosen, just sent - so
 * opening one block of two hundred draws two again, not all.
 */
import { memo, type MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';

import { isOffStep, type SceneMember } from '@nebulahome/contracts';
import { AppIcon, BlockCell, BlockStatus, type UiIconId } from '@nebulahome/ui';

import { useRunTrace } from '@/routes/library/editor/history/run-trace';
import { isChanged } from '@/routes/library/scene-editor/scene-changes';
import { commonEntityOf, domainOf, faceOf } from '@/routes/library/scene-editor/scene-face';
import { useIsReachable, useSceneHouse } from '@/routes/library/scene-editor/scene-house';
import { useScene, type SceneMark } from '@/routes/library/scene-editor/scene-store';
import { SceneTile } from '@/routes/library/scene-editor/scene-tile';
import { settingTint, settingWords } from '@/routes/library/set-entity/setting-words';
import { countWords } from '@/routes/library/targets/target-words';

/** What a block needs. */
export type SceneCellProps = {
  readonly id: string;
  readonly member: SceneMember;

  /** How many entities it sets. */
  readonly count: number;

  /**
   * Whether several are being chosen: in its row, in another - which it cannot join, as when
   * there is no choosing by the corner at all - or not.
   */
  readonly picking: 'none' | 'here' | 'elsewhere';

  /** Opens it; with a key held, chooses it with others. */
  readonly onOpen: (id: string, event: MouseEvent) => void;

  /** Adds it to those chosen, or takes it out. */
  readonly onToggle: (id: string) => void;

  /** Opens its menu at a point. */
  readonly onMenu: (id: string, at: { readonly x: number; readonly y: number }) => void;
};

/** The glyph of each mark; a send under way has its own spinner. */
const MARK_ICONS: Readonly<Record<Exclude<SceneMark['tone'], 'running'>, UiIconId>> = {
  success: 'check',
  neutral: 'undo-2',
  warning: 'triangle-alert',
  danger: 'x',
};

/**
 * The round mark of how a block fared.
 *
 * @param props - The mark.
 * @param props.mark - The mark.
 * @returns The mark, its words on hover.
 */
function MarkStatus(props: { readonly mark: SceneMark }) {
  const { tone, label } = props.mark;

  return (
    <BlockStatus tone={tone} isIconOnly title={label}>
      {tone === 'running' ? null : <AppIcon id={MARK_ICONS[tone]} size={13} />}
    </BlockStatus>
  );
}

/**
 * Renders the block.
 *
 * @param props - See {@link SceneCellProps}.
 * @returns The cell.
 */
export const SceneCell = memo(function SceneCell(props: SceneCellProps) {
  const { id, member, count, picking, onOpen, onToggle, onMenu } = props;
  const { t } = useTranslation();
  const house = useSceneHouse();
  const isPicked = useScene((state) => state.picked.has(id));
  const isSelected = useScene((state) => state.selectedId === id && state.picked.size === 0);
  const sent = useScene((state) =>
    state.marks?.draft === state.draft ? state.marks.byId.get(id) : undefined,
  );

  // A run drawn over the grid takes the place of the last send's marks.
  const trace = useRunTrace();
  const mark = trace === null ? sent : trace.tags.get(id);
  const markKey = useScene((state) => state.marks?.key ?? 0);
  const glowKey = useScene((state) => (state.glow?.id === id ? state.glow.key : null));
  const isBorn = useScene((state) => state.born.has(id));
  const isEdited = useScene((state) => isChanged(state, id));
  const { target, commands } = member;
  const face = faceOf(target, house);
  const domain = domainOf(target, house);
  const subject = commonEntityOf([member], house) ?? { domain, capabilities: [] };
  const isReachable = useIsReachable(
    target.kind === 'entity' ? house.entityOf(target.entityId) : undefined,
  );
  const isEmpty = face.isGroup && !face.isMissing && count === 0;
  const isOff = isEmpty || commands.some((step) => isOffStep(step));

  // What went wrong stands in the words' place: a finger cannot hover the mark for it.
  const words = face.isMissing
    ? t('sceneEditor.missing.words', 'Not in this house')
    : mark?.tone === 'danger' || mark?.tone === 'warning'
      ? mark.label
      : isEmpty
        ? t('sceneEditor.group.empty', 'Nothing to set')
        : settingWords(commands, subject);
  const howMany = face.isGroup && !face.isMissing ? countWords(count, domain) : undefined;
  const unavailable = t('sceneEditor.unavailable', 'Unavailable now');

  // What its marks say to the eye, said after what it is.
  const label = [
    `${face.name} · ${words}`,
    howMany,
    isEdited ? t('sceneEditor.changed', 'changed') : undefined,
    mark === undefined ? (isReachable ? undefined : unavailable) : mark.label,
  ]
    .filter((part, index) => part !== undefined && (index === 0 || part !== words))
    .join(', ');

  return (
    <BlockCell
      label={label}
      tint={face.isMissing ? 'var(--color-danger)' : settingTint(commands, domain)}
      glyph={<SceneTile face={face} isOff={isOff && !face.isMissing} />}
      name={face.name}
      isNameMono={face.isMissing}
      count={howMany}
      words={words}
      isGroup={face.isGroup}
      isMuted={isOff && !face.isMissing}
      isWrong={face.isMissing || mark?.tone === 'danger'}
      isEdited={isEdited}
      isSelected={isSelected}
      isPicked={isPicked}
      isBorn={isBorn}
      testLight={mark?.tone === 'running'}
      trace={trace === null ? null : mark === undefined ? 'dimmed' : 'ran'}
      flash={
        glowKey !== null
          ? { tone: 'warning', key: glowKey }
          : trace === null && (mark?.tone === 'success' || mark?.tone === 'danger')
            ? { tone: mark.tone, key: markKey }
            : null
      }
      status={
        mark !== undefined ? (
          <MarkStatus mark={mark} />
        ) : isReachable ? undefined : (
          <span
            role="img"
            aria-label={unavailable}
            title={unavailable}
            className="flex size-6 shrink-0 items-center justify-center text-warning"
          >
            <AppIcon id="wifi-off" size={15} />
          </span>
        )
      }
      pick={
        picking === 'elsewhere' || trace !== null
          ? undefined
          : {
              label: t('sceneEditor.pick', 'Choose {{name}}', { name: face.name }),
              isAlwaysShown: picking === 'here',

              /** Adds it to those chosen, or takes it out. */
              onToggle: () => {
                onToggle(id);
              },
            }
      }
      onSelect={(event) => {
        onOpen(id, event);
      }}
      onMenu={(at) => {
        onMenu(id, at);
      }}
    />
  );
});
