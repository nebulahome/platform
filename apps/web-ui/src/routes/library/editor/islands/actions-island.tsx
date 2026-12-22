/**
 * The island at the top right of an editor: History and Details, which open the panel, the
 * document's rarer actions under ⋮, and one primary action at a time (round 11).
 *
 * With nothing to save it ends in what the document is for - Run now, Apply now - which acts on
 * the saved document; it says so, with a spinner, while that goes on, and a short «Saved» stands
 * beside it just after a save. While there are changes, Undo, Redo, Discard and Save stand in its
 * place, so it never meets a document that is not saved. Every change is one movement
 * (`island-flip.ts`).
 *
 * History and Details look pressed while their panel is open and no block is selected. When the
 * island would touch the identity island, History and Details keep only their icons, then the
 * views too. On a phone it is a bar along the bottom instead (`phone-bar.tsx`).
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
  SHEET_HEIGHT,
  useIsPhone,
  type MenuItem,
  type UiIconId,
} from '@nebulahome/ui';

import { keepFocus } from '@/lib/keep-focus';
import { signalled } from '@/lib/signalled';
import {
  isDirty,
  useEditorShell,
  type EditorOverlay,
  type EditorView,
} from '@/routes/library/editor/document-store';
import { settledWidth, useIslandFlip } from '@/routes/library/editor/islands/island-flip';
import { PhoneBar } from '@/routes/library/editor/islands/phone-bar';
import { useToastRoom } from '@/routes/library/editor/islands/use-toast-room';
import { fetchServerSettings, SETTINGS_QUERY_KEYS } from '@/settings/api';

/** The setting that shows the Code view: developer mode (the alias page's rule). */
const DEVELOPER_MODE = 'system.developer_mode';

/** What the dock of a run and a phone's bar take along the bottom, with the room round them. */
const DOCK_ROOM = 68;
const BAR_ROOM = 76;

/** The panel's own gap from the page's edge. */
const PANEL_GAP = 16;

/** The least room kept between the two islands at the top. */
const ISLAND_GAP = 12;

/** How narrow the island at the left may be made: its way back, its icon and the start of its name. */
const ISLAND_LEAST = 124;

/** What the document is for, done to it as saved: Run now, Apply now. */
export type PrimaryAction = {
  readonly label: string;

  /** What it says while it goes on. */
  readonly busyLabel: string;

  /** A longer line on hover: what it does, or why it cannot be done now. */
  readonly title: string;

  readonly isDisabled: boolean;
  readonly isBusy: boolean;
  readonly onPress: () => void;
};

/** What the island needs. */
export type ActionsIslandProps = {
  /** The document's rarer actions: Duplicate, Export, Delete. */
  readonly menu: readonly MenuItem[];

  /** What the drawn view is called: Tree, Grid. */
  readonly canvas: { readonly label: string; readonly icon: UiIconId };

  /** Shows the drawn view, or the code. */
  readonly onView: (view: EditorView) => void;

  /** What the document as text is called, and its icon: "Code" unless said otherwise. */
  readonly text?: { readonly label: string; readonly icon: UiIconId };

  /** A program the document holds, shown to anybody who may see it: an alias's code. */
  readonly script?: { readonly label: string; readonly icon: UiIconId } | undefined;

  /** What it is for; none for a document that only is. */
  readonly primary?: PrimaryAction | undefined;

  /** Saves it. */
  readonly onSave: () => void;

  /** Puts the saved version back. */
  readonly onDiscard: () => void;

  /** Whether it is being saved. */
  readonly isSaving: boolean;

  /** Just saved: «Saved» stands beside the primary action for a moment. */
  readonly isJustSaved: boolean;

  /** The island at the top left, which this one must not touch. */
  readonly identity: RefObject<HTMLElement | null>;

  /** On a phone, whether another bar stands in its place: blocks being chosen. */
  readonly isHidden?: boolean;
};

/**
 * Renders the island.
 *
 * @param props - See {@link ActionsIslandProps}.
 * @returns The island.
 */
export function ActionsIsland(props: ActionsIslandProps) {
  const {
    menu,
    canvas,
    text,
    script,
    onView,
    primary,
    onSave,
    onDiscard,
    isSaving,
    isJustSaved,
    identity,
    isHidden = false,
  } = props;
  const isRunning = primary?.isBusy === true;
  const { t } = useTranslation();
  const overlay = useEditorShell((state) => (state.selectedId === null ? state.overlay : null));
  const openOverlay = useEditorShell((state) => state.openOverlay);
  const view = useEditorShell((state) => state.view);
  const hasChanges = useEditorShell(isDirty);
  const canUndo = useEditorShell((state) => state.past.length > 0);
  const canRedo = useEditorShell((state) => state.future.length > 0);
  const undo = useEditorShell((state) => state.undo);
  const redo = useEditorShell((state) => state.redo);
  const settings = useQuery({
    queryKey: SETTINGS_QUERY_KEYS.server,
    queryFn: signalled(fetchServerSettings),
    retry: false,
  });
  const isDeveloper =
    settings.data?.items.find((item) => item.key === DEVELOPER_MODE)?.value === true;
  const isPhone = useIsPhone();
  const isTracing = useEditorShell((state) => state.traceId !== null);
  const hasPanel = useEditorShell((state) => state.selectedId !== null || state.overlay !== null);
  const isPanelOpen = hasPanel && !isHidden;
  const panelWidth = useEditorShell((state) => state.panelWidth);
  const island = useRef<HTMLDivElement>(null);
  const isSavedShown = isJustSaved && !hasChanges;

  // Save and what stands with it go once there is nothing to save: the primary action, or the menu
  // beside it, takes the focus they had.
  const hadFocus = useRef(false);

  useEffect(() => {
    if (!hasChanges && hadFocus.current) {
      hadFocus.current = false;
      keepFocus(() =>
        [...(island.current?.querySelectorAll('button') ?? [])].findLast(
          // What is leaving is drawn on for a moment, as a copy nobody can reach.
          (button) => !button.disabled && button.closest('[inert]') === null,
        ),
      );
    }
  }, [hasChanges]);

  useIslandFlip(island, `${String(hasChanges)}|${String(isSavedShown)}|${String(isRunning)}`);

  // How much it folds to keep off the identity island: 0 not at all, 1 History and Details to
  // icons, 2 Tree and Code too. It starts again from 0 whenever either island may have changed.
  const [fold, setFold] = useState(0);
  const [measured, setMeasured] = useState(0);
  const capped = useRef<number | null>(null);
  const [shape, setShape] = useState('');

  // Messages stand above what is along the bottom - the dock of a run, a phone's bar or its sheet -
  // and at the left of the panel, whose buttons they would cover.
  const barRoom = (isTracing ? DOCK_ROOM : 0) + (isPhone ? BAR_ROOM : 0);

  useToastRoom(
    isPhone && isPanelOpen ? SHEET_HEIGHT : `${String(barRoom)}px`,
    !isPhone && isPanelOpen ? `${String(panelWidth + PANEL_GAP)}px` : '0px',
  );

  const nextShape = `${String(hasChanges)}|${String(isSavedShown)}|${String(isDeveloper)}|${String(script !== undefined)}`;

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

  // With nothing left to fold, the name at the left gives way.
  useLayoutEffect(() => {
    const own = island.current;
    const stage = own?.parentElement;
    const box = identity.current?.getBoundingClientRect();

    if (own === null || stage == null || box === undefined || fold < 2) {
      return undefined;
    }

    const left = own.getBoundingClientRect().right - settledWidth(own);
    const most = Math.max(ISLAND_LEAST, Math.floor(left - ISLAND_GAP - box.left));

    capped.current = most;
    stage.style.setProperty('--identity-most', `${String(most)}px`);

    return () => {
      capped.current = null;
      stage.style.removeProperty('--identity-most');
    };
  }, [identity, fold, nextShape, measured]);

  useEffect(() => {
    const other = identity.current;
    /** Starts the fold again from nothing, as either island may have changed size. */
    const unfold = (): void => {
      setFold(0);
      setMeasured((count) => count + 1);
    };
    const observer = new ResizeObserver(() => {
      // Made as narrow as it has just been told to: nothing to work out again.
      if (other?.offsetWidth !== capped.current) {
        unfold();
      }
    });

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

  const views = [
    { value: 'canvas' as const, ...canvas },
    ...(script === undefined ? [] : [{ value: 'script' as const, ...script }]),
    ...(isDeveloper
      ? [
          {
            value: 'code' as const,
            ...(text ?? { label: t('editor.view.code', 'Code'), icon: 'code-xml' as const }),
          },
        ]
      : []),
  ];
  const historyWord = t('editor.view.history', 'History');
  const detailsWord = t('editor.view.details', 'Details');

  if (isPhone) {
    return isHidden ? null : (
      <PhoneBar
        menu={[
          ...views
            .filter((each) => each.value !== view)
            .map((each) => ({
              label: each.label,
              icon: each.icon,
              /** Shows it. */
              onSelect: () => {
                onView(each.value);
              },
            })),
          ...(hasChanges
            ? [
                {
                  label: t('common.discard', 'Discard'),
                  icon: 'undo-2' as const,
                  onSelect: onDiscard,
                },
              ]
            : []),
          ...menu,
        ]}
        {...(primary === undefined ? {} : { primary })}
        onSave={onSave}
        isSaving={isSaving}
        isJustSaved={isSavedShown}
      />
    );
  }

  return (
    <Island
      ref={island}
      label={t('editor.view.label', 'Views and actions')}
      className="absolute top-4 right-4 z-10 justify-end"
    >
      {views.length > 1 ? (
        <>
          <Segmented
            label={t('editor.view.view', 'View')}
            size="toolbar"
            isIconOnly={fold >= 2}
            options={views}
            value={view}
            onChange={onView}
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
      <OverflowMenu label={t('editor.view.more', 'More')} items={menu} />
      {hasChanges ? (
        <span
          key="save"
          role="group"
          aria-label={t('editor.unsaved', 'Unsaved changes')}
          data-island-group=""
          className="flex items-center gap-1"
          onClickCapture={() => {
            hadFocus.current = true;
          }}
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
          {primary === undefined && !isSavedShown ? null : <IslandDivider />}
          {isSavedShown ? (
            <span
              role="status"
              className="flex h-8 shrink-0 items-center gap-1.5 pr-1.5 pl-1 text-ui-sm font-medium whitespace-nowrap text-success"
            >
              <AppIcon id="check" size={14} />
              {t('editor.view.saved', 'Saved')}
            </span>
          ) : null}
          {primary === undefined ? null : (
            <Button
              variant="ghost"
              size="compact"
              disabled={isRunning || primary.isDisabled}
              title={primary.title}
              onClick={primary.onPress}
            >
              {isRunning ? (
                <AppIcon id="loader-circle" size={14} className="animate-spin text-cyan" />
              ) : (
                <AppIcon id="play" size={14} />
              )}
              {isRunning ? primary.busyLabel : primary.label}
            </Button>
          )}
        </span>
      )}
    </Island>
  );
}
