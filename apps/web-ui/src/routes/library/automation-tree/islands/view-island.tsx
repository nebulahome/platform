/**
 * The island at the top right of the editor: History and Details, which open the panel, the
 * automation's rarer actions under ⋮, and Run now (Appendix C §4.2, item 2).
 *
 * History and Details look pressed while their panel is open and no block is selected. Run now
 * runs the saved automation, as a trigger would.
 */
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import {
  AppIcon,
  Button,
  Island,
  IslandDivider,
  OverflowMenu,
  Segmented,
  type MenuItem,
} from '@nebulahome/ui';

import { signalled } from '@/lib/signalled';
import { useViewSwitch } from '@/routes/library/automation-tree/code/use-view-switch';
import { useEditor, type EditorOverlay } from '@/routes/library/automation-tree/editor-store';
import { fetchServerSettings, SETTINGS_QUERY_KEYS } from '@/settings/api';

/** The setting that shows the Code view: developer mode (the alias page's rule). */
const DEVELOPER_MODE = 'system.developer_mode';

/** What the island needs. */
export type ViewIslandProps = {
  /** The automation's rarer actions: Duplicate, Export, Delete. */
  readonly menu: readonly MenuItem[];

  /** Runs it now. */
  readonly onRunNow: () => void;
};

/**
 * Renders the island.
 *
 * @param props - See {@link ViewIslandProps}.
 * @returns The island.
 */
export function ViewIsland(props: ViewIslandProps) {
  const { menu, onRunNow } = props;
  const { t } = useTranslation();
  const overlay = useEditor((state) => (state.selectedId === null ? state.overlay : null));
  const openOverlay = useEditor((state) => state.openOverlay);
  const view = useEditor((state) => state.view);
  const switchView = useViewSwitch();
  const settings = useQuery({
    queryKey: SETTINGS_QUERY_KEYS.server,
    queryFn: signalled(fetchServerSettings),
    retry: false,
  });
  const isDeveloper =
    settings.data?.items.find((item) => item.key === DEVELOPER_MODE)?.value === true;

  /**
   * Opens a panel, or closes it when it is the one open.
   *
   * @param which - Details or History.
   */
  const toggle = (which: EditorOverlay): void => {
    openOverlay(overlay === which ? null : which);
  };

  return (
    <Island
      label={t('automationTree.view.label', 'Views and actions')}
      className="absolute top-4 right-4 z-10"
    >
      {isDeveloper ? (
        <>
          <Segmented
            label={t('automationTree.view.view', 'View')}
            size="toolbar"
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
        onClick={() => {
          toggle('history');
        }}
      >
        <AppIcon id="rotate-ccw-clock" size={14} />
        {t('automationTree.view.history', 'History')}
      </Button>
      <Button
        variant="bare"
        size="compact"
        isPressed={overlay === 'details'}
        onClick={() => {
          toggle('details');
        }}
      >
        <AppIcon id="sliders-horizontal" size={14} />
        {t('automationTree.view.details', 'Details')}
      </Button>
      <OverflowMenu label={t('automationTree.view.more', 'More')} items={menu} />
      <IslandDivider />
      <Button variant="ghost" size="compact" onClick={onRunNow}>
        <AppIcon id="play" size={14} />
        {t('automationTree.view.runNow', 'Run now')}
      </Button>
    </Island>
  );
}
