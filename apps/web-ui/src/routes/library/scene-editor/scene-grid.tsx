/**
 * A scene drawn as a grid: a row of blocks for each kind of thing it sets, and the way to add more.
 *
 * The page scrolls under the islands and fades out above the first heading. With the panel open
 * the blocks move over to make room for it, each sliding to its new place, and the one opened
 * stays in sight.
 */
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type Ref,
} from 'react';
import { useTranslation } from 'react-i18next';

import {
  AppIcon,
  Button,
  ContextMenu,
  isMotionReduced,
  SHEET_HEIGHT,
  useIsPhone,
  type MenuItem,
} from '@nebulahome/ui';

import { useSceneActions } from '@/routes/library/scene-editor/scene-actions';
import { domainOf, faceOf } from '@/routes/library/scene-editor/scene-face';
import { useSceneHouse } from '@/routes/library/scene-editor/scene-house';
import { memberById } from '@/routes/library/scene-editor/scene-ops';
import { SceneRow } from '@/routes/library/scene-editor/scene-row';
import { ownedBy, rowsOf } from '@/routes/library/scene-editor/scene-rows';
import { useScene, useSceneStore, withPicked } from '@/routes/library/scene-editor/scene-store';
import { useGridKeys } from '@/routes/library/scene-editor/use-grid-keys';
import { useLongPress } from '@/routes/library/scene-editor/use-long-press';
import { useFlip } from '@/routes/library/use-flip';

/** How long a block takes to its new place, and while the panel's edge is dragged. */
const MOVE_MS = 420;
const RESIZE_MS = 120;

/** How long the blocks just added are marked so. */
const BORN_MS = 900;

/** What the panel and the room beside it take from the grid, besides its width. */
const PANEL_GAP = 32;

/** What the page does with the grid from outside. */
export type SceneGridHandle = {
  /** Brings a block into sight. */
  readonly reveal: (id: string, place: 'center' | 'nearest') => void;

  /** The block after some of them, as they are drawn, or the one before; null when there is no other. */
  readonly beside: (ids: ReadonlySet<string>) => string | null;

  /** What a block is opened with; for none, the way to add one. */
  readonly buttonOf: (id: string | null) => HTMLElement | null;
};

/**
 * Renders the grid.
 *
 * @param props - The handle.
 * @param props.ref - What the page does with it.
 * @returns The grid.
 */
export function SceneGrid(props: { readonly ref: Ref<SceneGridHandle> }) {
  const { ref } = props;
  const { t } = useTranslation();
  const store = useSceneStore();
  const house = useSceneHouse();
  const actions = useSceneActions();
  const members = useScene((state) => state.draft.members);
  const selectedId = useScene((state) => state.selectedId);
  const isPanelOpen = useScene((state) => state.selectedId !== null || state.overlay !== null);
  const panelWidth = useScene((state) => state.panelWidth);
  const isResizing = useScene((state) => state.isPanelResizing);
  const born = useScene((state) => state.born);
  const clearBorn = useScene((state) => state.clearBorn);
  const isPhone = useIsPhone();
  const isHolding = useScene((state) => state.isHolding);
  const root = useRef<HTMLDivElement>(null);
  const [menuAt, setMenuAt] = useState<{
    readonly id: string;
    readonly at: { readonly x: number; readonly y: number };
  } | null>(null);
  const rows = useMemo(
    () => rowsOf(members, (target) => domainOf(target, house)),
    [members, house],
  );
  const owned = useMemo(() => ownedBy(members, house.house), [members, house]);
  useFlip(root, isResizing ? RESIZE_MS : MOVE_MS);

  useEffect(() => {
    if (born.size === 0) {
      return undefined;
    }

    const timer = setTimeout(clearBorn, BORN_MS);

    return () => {
      clearTimeout(timer);
    };
  }, [born, clearBorn]);

  /**
   * Brings a block into sight, under the heading of its row.
   *
   * @param id - The block.
   * @param place - Whether to its middle, or only as far as it takes.
   */
  const reveal = useCallback((id: string, place: 'center' | 'nearest'): void => {
    root.current
      ?.querySelector(`[data-cell="${CSS.escape(id)}"]`)
      ?.scrollIntoView({ block: place, behavior: isMotionReduced() ? 'auto' : 'smooth' });
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      reveal,

      /**
       * Finds the block beside some of them.
       *
       * @param ids - Those.
       * @returns The next one, or the last before them.
       */
      beside: (ids) => {
        const drawn = [...(root.current?.querySelectorAll<HTMLElement>('[data-cell]') ?? [])].map(
          (cell) => cell.dataset['cell'] ?? '',
        );
        const last = drawn.findLastIndex((id) => ids.has(id));

        return (
          drawn.slice(last + 1).at(0) ?? drawn.slice(0, last).findLast((id) => !ids.has(id)) ?? null
        );
      },

      /**
       * Finds what a block is opened with.
       *
       * @param id - The block; null for the way to add one.
       * @returns The button.
       */
      buttonOf: (id) =>
        root.current?.querySelector<HTMLElement>(
          id === null ? 'button[data-add]' : `[data-cell="${CSS.escape(id)}"] button`,
        ) ?? null,
    }),
    [reveal],
  );

  // The blocks move over as the panel opens: the one opened may have gone out of sight.
  useEffect(() => {
    if (selectedId !== null) {
      reveal(selectedId, 'nearest');
    }
  }, [selectedId, reveal]);

  /**
   * The blocks of the row one is in, in order.
   *
   * @param id - The block.
   * @returns Their ids.
   */
  const rowOf = useCallback(
    (id: string): readonly string[] =>
      rowsOf(store.getState().draft.members, (target) => domainOf(target, house))
        .map((row) => row.blocks.map((block) => block.id))
        .find((ids) => ids.includes(id)) ?? [],
    [store, house],
  );

  const onOpen = useCallback(
    (id: string, event: MouseEvent): void => {
      if (event.shiftKey) {
        store.getState().pickTo(id, rowOf(id));
      } else if (event.ctrlKey || event.metaKey || store.getState().isHolding) {
        store.getState().toggle(id, rowOf(id));
      } else {
        store.getState().select(id);
      }
    },
    [store, rowOf],
  );

  const onToggle = useCallback(
    (id: string): void => {
      store.getState().toggle(id, rowOf(id));
    },
    [store, rowOf],
  );

  const onMenu = useCallback((id: string, at: { readonly x: number; readonly y: number }): void => {
    setMenuAt({ id, at });
  }, []);

  useLongPress(root, (id) => {
    if (isPhone && store.getState().traceId === null) {
      store.getState().hold(id);
    }
  });

  useGridKeys(root, {
    onToggle,

    /**
     * Chooses a whole row: that of the block in focus, or of the open one.
     *
     * @param id - The block in focus.
     */
    onPickRow: (id) => {
      const from = id ?? store.getState().selectedId;

      if (from !== null) {
        store.getState().pickAll(rowOf(from));
      }
    },
  });

  /**
   * What a block's menu offers.
   *
   * @param id - The block.
   * @returns The choices, for it or for all those chosen with it.
   */
  const menuFor = (id: string): MenuItem[] => {
    const state = store.getState();
    const ids = withPicked(state, id);
    const chosen = [...ids].flatMap((each) => memberById(state.draft, each) ?? []);
    const isMissing = chosen.some((member) => !house.has(member.target));

    const open: MenuItem = {
      label: t('common.open', 'Open'),
      icon: 'panel-right',

      /** Opens the block. */
      onSelect: () => {
        state.select(id);
      },
    };

    if (!actions.canWrite) {
      return [open];
    }

    return [
      open,
      {
        label: state.picked.has(id)
          ? t('sceneEditor.menu.unpick', 'Deselect')
          : t('sceneEditor.menu.pick', 'Select'),
        icon: 'circle-check',

        /** Adds it to those chosen, or takes it out. */
        onSelect: () => {
          onToggle(id);
        },
      },
      {
        label: t('sceneEditor.foot.try', 'Try'),
        icon: 'play',
        disabled: isMissing || !actions.canTry || state.sending !== null,

        /** Sends them now, saving nothing. */
        onSelect: () => {
          actions.tryBlocks(ids);
        },
      },
      {
        label: t('sceneEditor.foot.capture', 'Use current'),
        icon: 'scan-line',
        disabled: isMissing || chosen.every((member) => member.target.kind !== 'entity'),

        /** Sets them as they are now. */
        onSelect: () => {
          actions.capture(ids);
        },
      },
      {
        label: t('sceneEditor.foot.remove', 'Remove'),
        icon: 'trash-2',
        tone: 'danger',
        shortcut: t('sceneEditor.menu.removeKey', 'Del'),

        /** Takes them out. */
        onSelect: () => {
          actions.remove(ids);
        },
      },
    ];
  };
  const room: CSSProperties & Record<`--${string}`, string> = {
    '--panel-room': isPhone ? '14px' : isPanelOpen ? `${String(panelWidth + PANEL_GAP)}px` : '16px',
    // What the sheet or the bar covers, on a phone.
    '--foot-room': !isPhone
      ? '96px'
      : isPanelOpen && !isHolding
        ? `calc(${SHEET_HEIGHT} + 20px)`
        : '104px',
  };
  const menuTarget = menuAt === null ? undefined : memberById(store.getState().draft, menuAt.id);

  return (
    <div
      className="absolute inset-0 scroll-pb-(--foot-room) overflow-x-hidden overflow-y-auto overscroll-contain mask-[linear-gradient(transparent_73px,#000_74px)]"
      /* eslint-disable-next-line react/forbid-dom-props -- the panel's width is dragged: a value
         no class can carry (RULES.md 15.3). */
      style={room}
    >
      <div
        ref={root}
        className="flex min-h-full flex-col gap-3 pt-22.5 pr-(--panel-room) pb-(--foot-room) pl-[calc(var(--rail-inset,0px)+16px)] max-sm:gap-2.5 max-sm:pt-21 max-sm:pl-[calc(var(--rail-inset,0px)+14px)]"
      >
        {rows.length === 0 ? (
          <div className="m-auto flex max-w-95 flex-col items-center gap-2 p-6 text-center">
            <span className="mb-2 flex size-14 items-center justify-center rounded-panel border border-border bg-surface text-primary">
              <AppIcon id="clapperboard" size={24} />
            </span>
            <h2 className="text-subhead font-medium text-foreground">
              {t('sceneEditor.empty.title', 'What should this scene set?')}
            </h2>
            <p className="mb-3 text-ui text-pretty text-foreground-muted">
              {t(
                'sceneEditor.empty.note',
                'Add entities, a room or a tag. Entities come in as they are now.',
              )}
            </p>
            {actions.canWrite ? (
              <Button
                data-add=""
                onClick={() => {
                  actions.add(null);
                }}
              >
                <AppIcon id="plus" size={16} />
                {t('sceneEditor.add', 'Add to the scene')}
              </Button>
            ) : null}
          </div>
        ) : (
          <>
            {rows.map((row) => (
              <SceneRow
                key={row.domain}
                row={row}
                owned={owned}
                onOpen={onOpen}
                onToggle={onToggle}
                onMenu={onMenu}
              />
            ))}
            {actions.canWrite ? (
              <button
                type="button"
                data-flip="add"
                data-add=""
                className="flex h-11.5 shrink-0 items-center justify-center gap-2 rounded-inner border border-dashed border-border-strong text-ui text-foreground-muted transition-colors hover:border-foreground-subtle hover:text-foreground focus-visible:shadow-focus focus-visible:outline-none"
                onClick={() => {
                  actions.add(null);
                }}
              >
                <AppIcon id="plus" size={15} className="text-primary" />
                {t('sceneEditor.add', 'Add to the scene')}
              </button>
            ) : null}
          </>
        )}
      </div>
      <ContextMenu
        label={t('sceneEditor.menu.label', 'Block')}
        at={menuAt?.at ?? null}
        items={menuAt === null ? [] : menuFor(menuAt.id)}
        heading={menuTarget === undefined ? undefined : faceOf(menuTarget.target, house).name}
        onClose={() => {
          setMenuAt(null);
        }}
      />
    </div>
  );
}
