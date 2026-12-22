/**
 * One row of a scene's grid: the lights, the covers. Its heading stays in sight under the islands
 * while its blocks go by, folds it to one line that says how they will be, chooses all of them,
 * and adds more of the same kind. On a phone its blocks are one column.
 */
import { memo } from 'react';
import { useTranslation } from 'react-i18next';

import { AppIcon, Button, cn, Collapse, IconButton, useIsPhone } from '@nebulahome/ui';

import { useSceneActions } from '@/routes/library/scene-editor/scene-actions';
import { SceneCell, type SceneCellProps } from '@/routes/library/scene-editor/scene-cell';
import { isChanged } from '@/routes/library/scene-editor/scene-changes';
import { onAndOff, onOffWords, type SceneRowData } from '@/routes/library/scene-editor/scene-rows';
import { useScene, useSceneStore } from '@/routes/library/scene-editor/scene-store';
import { domainIcon, domainLabel } from '@/routes/library/targets/target-words';

/** What a row needs. */
export type SceneRowProps = Pick<SceneCellProps, 'onOpen' | 'onToggle' | 'onMenu'> & {
  readonly row: SceneRowData;

  /** The entities each block sets, by block. */
  readonly owned: ReadonlyMap<string, readonly string[]>;
};

/**
 * Renders the row.
 *
 * @param props - See {@link SceneRowProps}.
 * @returns The heading and the blocks.
 */
export const SceneRow = memo(function SceneRow(props: SceneRowProps) {
  const { row, owned, onOpen, onToggle, onMenu } = props;
  const { t } = useTranslation();
  const store = useSceneStore();
  const { add, canWrite } = useSceneActions();
  const ids = row.blocks.map((block) => block.id);
  const isFolded = useScene((state) => state.folded.has(row.domain));
  const chosen = useScene((state) => ids.filter((id) => state.picked.has(id)).length);
  const isPicking = useScene((state) => state.picked.size > 0);
  const isHolding = useScene((state) => state.isHolding);

  // A finger has no pointer over a corner: on a phone the marks show only while choosing.
  const isPhone = useIsPhone();
  const hasChanges = useScene((state) => ids.some((id) => isChanged(state, id)));
  const name = domainLabel(row.domain);
  const bodyId = `scene-row-${row.domain}`;
  const { on, off } = onAndOff(row.blocks);
  const count = String(ids.length);
  const summary =
    chosen > 0
      ? isPhone
        ? `${String(chosen)}/${count}`
        : t('sceneEditor.row.chosen', '{{chosen}} of {{all}} selected', {
            chosen,
            all: ids.length,
          })
      : isFolded && off > 0
        ? `${count} · ${onOffWords(on, off)}`
        : count;

  return (
    <section aria-label={name} data-flip={`row-${row.domain}`} className="flex flex-col gap-2.5">
      <header className="sticky top-18.5 z-5 -mr-4 -ml-3 flex items-center gap-2 bg-canvas py-0.5 pr-4 pl-1.5">
        <button
          type="button"
          aria-expanded={!isFolded}
          aria-controls={bodyId}
          className="group/fold flex h-8 min-w-0 items-center gap-2 rounded-field px-2 text-foreground-muted transition-colors hover:bg-surface-raised focus-visible:shadow-focus focus-visible:outline-none max-sm:h-10"
          onClick={() => {
            store.getState().fold(row.domain, !isFolded);
          }}
        >
          <AppIcon id={domainIcon(row.domain)} size={15} />
          <h2 className="shrink-0 text-ui font-medium text-foreground">{name}</h2>
          <span className="truncate text-[12.5px] text-foreground-subtle tabular-nums">
            {summary}
          </span>
          {isFolded && hasChanges ? (
            <span
              role="img"
              aria-label={t('sceneEditor.row.changed', 'Has unsaved changes')}
              title={t('sceneEditor.row.changed', 'Has unsaved changes')}
              className="size-1.75 rounded-full bg-warning"
            />
          ) : null}
          <AppIcon
            id="chevron-down"
            size={13}
            className={cn(
              'text-foreground-subtle transition-[opacity,rotate] duration-200',
              isFolded
                ? '-rotate-90'
                : 'opacity-0 group-hover/fold:opacity-100 group-focus-visible/fold:opacity-100 max-sm:opacity-100',
            )}
          />
        </button>
        <span aria-hidden="true" className="mx-1 h-px grow bg-border" />
        {ids.length > 1 ? (
          <Button
            variant="bare"
            size="compact"
            className="max-sm:h-10"
            onClick={() => {
              if (chosen === ids.length) {
                store.getState().select(null);
              } else {
                store.getState().pickAll(ids);
              }
            }}
          >
            {chosen === ids.length
              ? t('sceneEditor.row.clear', 'Clear')
              : t('sceneEditor.row.selectAll', 'Select all')}
          </Button>
        ) : null}
        {canWrite ? (
          <IconButton
            className="max-sm:size-10"
            label={t('sceneEditor.row.add', 'Add to {{kind}}', { kind: name })}
            onClick={() => {
              add(row.domain);
            }}
          >
            <AppIcon id="plus" size={16} />
          </IconButton>
        ) : null}
      </header>
      {/* Room inside for the rings, the corner marks and the second edge of a group. */}
      <div
        className={cn(
          '-mx-3 -mt-2.5 transition-opacity',
          isHolding && chosen === 0 && 'opacity-40',
        )}
      >
        <Collapse
          isOpen={!isFolded}
          id={bodyId}
          pace="calm"
          className="grid grid-cols-[repeat(auto-fill,minmax(12.75rem,1fr))] gap-3 px-3 py-2.5 max-sm:grid-cols-1 max-sm:gap-2.5 min-[1181px]:grid-cols-[repeat(auto-fill,minmax(14rem,1fr))]"
        >
          {row.blocks.map(({ id, member }) => (
            <div
              key={id}
              data-cell={id}
              data-flip={id}
              className="min-w-0 scroll-mt-32 scroll-mb-8"
            >
              <SceneCell
                id={id}
                member={member}
                count={owned.get(id)?.length ?? 0}
                picking={
                  isPicking ? (chosen > 0 ? 'here' : 'elsewhere') : isPhone ? 'elsewhere' : 'none'
                }
                onOpen={onOpen}
                onToggle={onToggle}
                onMenu={onMenu}
              />
            </div>
          ))}
        </Collapse>
      </div>
    </section>
  );
});
