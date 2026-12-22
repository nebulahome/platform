/**
 * The island at the bottom left of the editor: zoom out, the zoom (press for 100 %), zoom in, Show
 * it all, and the map (Appendix C §4.2, item 3).
 */
import { useStore } from '@xyflow/react';
import type { Ref } from 'react';
import { useTranslation } from 'react-i18next';

import { AppIcon, Button, IconButton, Island, IslandDivider } from '@nebulahome/ui';

import { useEditor } from '@/routes/library/automation-tree/editor-store';
import { ZOOM, type TreeView } from '@/routes/library/automation-tree/tree-view';

/**
 * Renders the island.
 *
 * @param props - What moves the view.
 * @param props.view - The view.
 * @param props.ref - The island's element, which the run's dock keeps clear of.
 * @returns The island.
 */
export function ZoomIsland(props: {
  readonly view: TreeView;
  readonly ref?: Ref<HTMLDivElement> | undefined;
}) {
  const { view, ref } = props;
  const { t } = useTranslation();
  const zoom = useStore((state) => state.transform[2]);
  const isMapOn = useEditor((state) => state.isMapOn);
  const toggleMap = useEditor((state) => state.toggleMap);

  return (
    <Island
      ref={ref}
      label={t('automationTree.zoom.label', 'Zoom')}
      className="absolute bottom-4 left-[calc(var(--rail-inset,0px)+16px)] z-10 p-1.25 max-sm:hidden"
    >
      <IconButton
        label={t('automationTree.zoom.out', 'Zoom out')}
        title={t('automationTree.zoom.outKey', 'Zoom out (−)')}
        onClick={() => {
          view.zoomBy(1 / ZOOM.step);
        }}
      >
        <AppIcon id="minus" size={16} />
      </IconButton>
      <Button
        variant="bare"
        size="compact"
        title={t('automationTree.zoom.resetKey', 'Reset to 100% (0)')}
        className="min-w-13.5 justify-center font-mono"
        onClick={() => {
          view.zoomTo(1);
        }}
      >
        {`${String(Math.round(zoom * 100))}%`}
      </Button>
      <IconButton
        label={t('automationTree.zoom.in', 'Zoom in')}
        title={t('automationTree.zoom.inKey', 'Zoom in (+)')}
        onClick={() => {
          view.zoomBy(ZOOM.step);
        }}
      >
        <AppIcon id="plus" size={16} />
      </IconButton>
      <IslandDivider />
      <IconButton
        label={t('automationTree.zoom.fit', 'Fit view')}
        title={t('automationTree.zoom.fitKey', 'Fit view (1)')}
        onClick={() => {
          view.fit();
        }}
      >
        <AppIcon id="scan" size={16} />
      </IconButton>
      <IconButton
        variant={isMapOn ? 'raised' : 'bare'}
        label={t('automationTree.zoom.map', 'Map')}
        title={t('automationTree.zoom.map', 'Map')}
        aria-pressed={isMapOn}
        onClick={toggleMap}
      >
        <AppIcon id="map" size={16} />
      </IconButton>
    </Island>
  );
}
