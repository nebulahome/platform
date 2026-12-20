/**
 * The island at the top right of the editor: History and Details, which open the panel, the
 * automation's rarer actions under ⋮, and one primary action at a time (round 11).
 *
 * With nothing to save it ends in Run now, which runs the saved automation as a trigger would; it
 * says Running, with a spinner, while a run goes on, and a short «Saved» stands beside it just
 * after a save. While there are changes, Undo, Redo, Discard and Save stand in its place, so Run
 * now never meets a tree that is not saved. Every change is one movement (`island-flip.ts`).
 *
 * History and Details look pressed while their panel is open and no block is selected. When the
 * island would touch the identity island, History and Details keep only their icons, then Tree and
 * Code too.
 */
import { useQuery } from '@tanstack/react-query';
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';

import {
  AppIcon,
  Button,
  IconButton,
  Island,
  IslandDivider,
  OverflowMenu,
  Segmented,
  type MenuItem,
} from '@nebulahome/ui';

import { signalled } from '@/lib/signalled';
import { useViewSwitch } from '@/routes/library/automation-tree/code/use-view-switch';
import {
  isDirty,
  useEditor,
  type EditorOverlay,
} from '@/routes/library/automation-tree/editor-store';
import { settledWidth, useIslandFlip } from '@/routes/library/automation-tree/islands/island-flip';
import { fetchServerSettings, SETTINGS_QUERY_KEYS } from '@/settings/api';

/** The setting that shows the Code view: developer mode (the alias page's rule). */
const DEVELOPER_MODE = 'system.developer_mode';

/** The least room kept between the two islands at the top. */
const ISLAND_GAP = 12;

/** What the island needs. */
export type ViewIslandProps = {
  /** The automation's rarer actions: Duplicate, Export, Delete. */
  readonly menu: readonly MenuItem[];

  /** Runs it now. */
  readonly onRunNow: () => void;

  /** Saves it. */
  readonly onSave: () => void;

  /** Puts the saved version back. */
  readonly onDiscard: () => void;

  /** Whether it is being saved. */
  readonly isSaving: boolean;

  /** Whether a run of it is going on. */
  readonly isRunning: boolean;

  /** Whether it was never saved: there is nothing to run yet. */
  readonly isNew: boolean;

  /** Just saved: «Saved» stands beside Run now for a moment. */
  readonly isJustSaved: boolean;

  /** The island at the top left, which this one must not touch. */
  readonly identity: RefObject<HTMLElement | null>;
};

/**
 * Renders the island.
 *
 * @param props - See {@link ViewIslandProps}.
 * @returns The island.
 */
export function ViewIsland(props: ViewIslandProps) {
  const { menu, onRunNow, onSave, onDiscard, isSaving, isRunning, isNew, isJustSaved, identity } =
    props;
  const { t } = useTranslation();
  const overlay = useEditor((state) => (state.selectedId === null ? state.overlay : null));
  const openOverlay = useEditor((state) => state.openOverlay);
  const view = useEditor((state) => state.view);
  const hasChanges = useEditor(isDirty);
  const canUndo = useEditor((state) => state.past.length > 0);
  const canRedo = useEditor((state) => state.future.length > 0);
  const undo = useEditor((state) => state.undo);
  const redo = useEditor((state) => state.redo);
  const switchView = useViewSwitch();
  const settings = useQuery({
    queryKey: SETTINGS_QUERY_KEYS.server,
    queryFn: signalled(fetchServerSettings),
    retry: false,
  });
  const isDeveloper =
    settings.data?.items.find((item) => item.key === DEVELOPER_MODE)?.value === true;
  const island = useRef<HTMLDivElement>(null);
  const isSavedShown = isJustSaved && !hasChanges;

  useIslandFlip(island, `${String(hasChanges)}|${String(isSavedShown)}|${String(isRunning)}`);

  // How much it folds to keep off the identity island: 0 not at all, 1 History and Details to
  // icons, 2 Tree and Code too. It starts again from 0 whenever either island may have changed.
  const [fold, setFold] = useState(0);
  const [measured, setMeasured] = useState(0);
  const [shape, setShape] = useState('');
  const nextShape = `${String(hasChanges)}|${String(isSavedShown)}|${String(isDeveloper)}`;

  if (shape !== nextShape) {
    setShape(nextShape);
    setFold(0);
  }

  useLayoutEffect(() => {
    const own = island.current;
    const other = identity.current;

    if (own === null || other === null || fold >= 2) {
      return;
    }

    const left = own.getBoundingClientRect().right - settledWidth(own);

    if (left - other.getBoundingClientRect().right < ISLAND_GAP) {
      setFold(fold + 1);
    }
  }, [identity, fold, nextShape, measured]);

  useEffect(() => {
    const other = identity.current;
    /** Starts the fold again from nothing, as either island may have changed size. */
    const unfold = (): void => {
      setFold(0);
      setMeasured((count) => count + 1);
    };
    const observer = new ResizeObserver(unfold);

    if (other !== null) {
      observer.observe(other);
    }

    globalThis.addEventListener('resize', unfold);

    return () => {
      observer.disconnect();
      globalThis.removeEventListener('resize', unfold);
    };
  }, [identity]);

  /**
   * Opens a panel, or closes it when it is the one open.
   *
   * @param which - Details or History.
   */
  const toggle = (which: EditorOverlay): void => {
    openOverlay(overlay === which ? null : which);
  };

  const historyWord = t('automationTree.view.history', 'History');
  const detailsWord = t('automationTree.view.details', 'Details');
  const runTitle = isRunning
    ? t('automationTree.view.runningTitle', 'It is running now')
    : isNew
      ? t('automationTree.view.runNewTitle', 'Add a trigger and an action, then save, to run it')
      : t('automationTree.view.runTitle', 'Run it now, as if a trigger fired');

  return (
    <Island
      ref={island}
      label={t('automationTree.view.label', 'Views and actions')}
      className="absolute top-4 right-4 z-10 justify-end"
    >
      {isDeveloper ? (
        <>
          <Segmented
            label={t('automationTree.view.view', 'View')}
            size="toolbar"
            isIconOnly={fold >= 2}
            options={[
              { value: 'tree', label: t('automationTree.view.tree', 'Tree'), icon: 'workflow' },
              { value: 'code', label: t('automationTree.view.code', 'Code'), icon: 'code-xml' },
            ]}
            value={view}
            onChange={(next) => {
              switchView(next);
            }}
          />
          <IslandDivider />
        </>
      ) : null}
      <Button
        variant="bare"
        size="compact"
        isPressed={overlay === 'history'}
        aria-label={fold >= 1 ? historyWord : undefined}
        title={historyWord}
        className={fold >= 1 ? 'w-8 px-0' : undefined}
        onClick={() => {
          toggle('history');
        }}
      >
        <AppIcon id="rotate-ccw-clock" size={14} />
        {fold >= 1 ? null : historyWord}
      </Button>
      <Button
        variant="bare"
        size="compact"
        isPressed={overlay === 'details'}
        aria-label={fold >= 1 ? detailsWord : undefined}
        title={detailsWord}
        className={fold >= 1 ? 'w-8 px-0' : undefined}
        onClick={() => {
          toggle('details');
        }}
      >
        <AppIcon id="sliders-horizontal" size={14} />
        {fold >= 1 ? null : detailsWord}
      </Button>
      <OverflowMenu label={t('automationTree.view.more', 'More')} items={menu} />
      {hasChanges ? (
        <span
          key="save"
          role="group"
          aria-label={t('automationTree.unsaved', 'Unsaved changes')}
          data-island-group=""
          className="flex items-center gap-1"
        >
          <IslandDivider />
          <IconButton
            label={t('ui.saveBar.undo', 'Undo (Ctrl+Z)')}
            disabled={!canUndo}
            onClick={undo}
          >
            <AppIcon id="undo-2" size={16} />
          </IconButton>
          <IconButton
            label={t('ui.saveBar.redo', 'Redo (Ctrl+Shift+Z)')}
            disabled={!canRedo}
            onClick={redo}
          >
            <AppIcon id="redo-2" size={16} />
          </IconButton>
          <Button variant="bare" size="compact" onClick={onDiscard}>
            {t('common.discard', 'Discard')}
          </Button>
          <Button
            size="compact"
            isBusy={isSaving}
            title={t('ui.saveBar.saveKey', 'Save (Ctrl+S)')}
            onClick={onSave}
          >
            {isSaving ? null : <AppIcon id="check" size={14} />}
            {t('common.save', 'Save')}
          </Button>
        </span>
      ) : (
        <span key="run" data-island-group="" className="flex items-center gap-1">
          <IslandDivider />
          {isSavedShown ? (
            <span
              role="status"
              className="flex h-8 shrink-0 items-center gap-1.5 pr-1.5 pl-1 text-ui-sm font-medium whitespace-nowrap text-success"
            >
              <AppIcon id="check" size={14} />
              {t('automationTree.view.saved', 'Saved')}
            </span>
          ) : null}
          <Button
            variant="ghost"
            size="compact"
            disabled={isRunning || isNew}
            title={runTitle}
            onClick={onRunNow}
          >
            {isRunning ? (
              <AppIcon id="loader-circle" size={14} className="animate-spin text-cyan" />
            ) : (
              <AppIcon id="play" size={14} />
            )}
            {isRunning
              ? t('automationTree.view.running', 'Running')
              : t('automationTree.view.runNow', 'Run now')}
          </Button>
        </span>
      )}
    </Island>
  );
}
