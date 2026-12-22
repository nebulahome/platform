/**
 * The canvas a tree of blocks is drawn on: a dotted ground that pans and zooms, the start
 * card, the Then and its blocks, the lines between them, and the map.
 *
 * React Flow only moves the view (AT2): nothing is dragged, connected or selected through it; the
 * places are `layout.ts`'s. The wheel pans, Ctrl or ⌘ with the wheel zooms at the pointer, a pinch
 * zooms, a drag pans. When the tree changes, the blocks slide to their new places and the lines go
 * with them; only what is new fades in. On the first drawing nothing moves.
 */
import '@xyflow/react/dist/base.css';

import {
  Background,
  BackgroundVariant,
  MiniMap,
  ReactFlow,
  useStore,
  type MiniMapNodeProps,
  type Node,
} from '@xyflow/react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { cn } from '@nebulahome/ui';

import { NO_NAMES } from '@/lib/block-summary';
import { useEditorShell } from '@/routes/library/editor/document-store';
import { faceOf } from '@/routes/library/tree/block-face';
import { TreeLinesNode } from '@/routes/library/tree/edges/tree-edges';
import type { TreeLayout } from '@/routes/library/tree/layout';
import {
  AddNode,
  BlockTreeNode,
  StartCardNode,
  ThenHeadNode,
} from '@/routes/library/tree/nodes/tree-nodes';
import { ZOOM, type TreeView } from '@/routes/library/tree/tree-view';

/** How long a block just put on the tree pops in. */
const BORN_MS = 420;

/** The kinds of node the tree draws. */
const NODE_TYPES = {
  lines: TreeLinesNode,
  start: StartCardNode,
  thenHead: ThenHeadNode,
  block: BlockTreeNode,
  add: AddNode,
};

/** The map's colour for each lane. */
const MAP_COLOURS = {
  when: 'var(--color-cyan)',
  if: 'var(--color-violet)',
  then: 'var(--color-primary)',
  control: 'var(--color-lamp)',
} as const;

/** What the canvas needs. */
export type TreeCanvasProps = {
  readonly layout: TreeLayout;

  /** What moves the view, for the map's free area. */
  readonly view: TreeView;

  /** Whether the map shows when the tree is bigger than the view. */
  readonly isMapOn: boolean;

  /** Whether the start card has been measured: until then nothing slides. */
  readonly isMeasured: boolean;
};

/**
 * One node of the map: the start card framed, a block in its lane's colour, the rest not drawn.
 *
 * @param props - What React Flow gives the map for a node.
 * @returns The node's shape.
 */
function MapNode(props: MiniMapNodeProps) {
  const { x, y, width, height, color, className } = props;

  if (className === 'hidden') {
    return null;
  }

  return className === 'start' ? (
    <rect
      x={x}
      y={y}
      width={width}
      height={height}
      rx={18}
      strokeWidth={4}
      className="fill-surface-raised stroke-border-strong"
    />
  ) : (
    <rect
      x={x}
      y={y}
      width={width}
      height={height}
      rx={14}
      fill={color}
      fillOpacity={className === 'selected' ? 0.95 : 0.4}
    />
  );
}

/**
 * The map, shown while it is on and the tree is bigger than the view.
 *
 * @param props - The layout and the view.
 * @param props.layout - The tree.
 * @param props.view - What moves the view.
 * @param props.isMapOn - Whether it is on.
 * @returns The map, or nothing.
 */
function TreeMap(props: Pick<TreeCanvasProps, 'layout' | 'view' | 'isMapOn'>) {
  const { layout, view, isMapOn } = props;
  const { t } = useTranslation();
  const isCode = useEditorShell((state) => state.view !== 'canvas');
  const selectedId = useEditorShell((state) => state.selectedId);
  const [x, y, zoom] = useStore((state) => state.transform);
  const free = view.area();
  const { bounds } = layout;
  const left = (free.x - x) / zoom;
  const top = (free.y - y) / zoom;
  const isInside =
    left <= bounds.x + 4 &&
    top <= bounds.y + 4 &&
    left + free.width / zoom >= bounds.x + bounds.width - 4 &&
    top + free.height / zoom >= bounds.y + bounds.height - 4;
  // Where React Flow starts from, before the view goes to the start card: nothing to map yet.
  const isPlaced = x !== 0 || y !== 0;
  const isShown = isMapOn && !isCode && isPlaced && !isInside;

  return (
    <MiniMap
      ariaLabel={t('automationTree.map', 'Map')}
      pannable
      nodeComponent={MapNode}
      nodeColor={(node) =>
        node.type === 'block'
          ? MAP_COLOURS[faceOf((node.data as { block: object }).block, 'action', NO_NAMES).lane]
          : 'transparent'
      }
      nodeClassName={(node) =>
        node.type === 'start'
          ? 'start'
          : node.type !== 'block'
            ? 'hidden'
            : node.id === selectedId
              ? 'selected'
              : 'block'
      }
      bgColor="transparent"
      maskColor="transparent"
      maskStrokeColor="var(--color-primary)"
      maskStrokeWidth={1.5}

      style={{ width: 176, height: 116 }}
      className={cn(
        'tree-map m-0! overflow-hidden rounded-inner border border-border-strong bg-glass max-sm:hidden',
        'shadow-[var(--shadow-float)] backdrop-blur-[18px]',
        isShown ? undefined : 'tree-map-hidden',
      )}
    />
  );
}

/**
 * Renders the canvas.
 *
 * @param props - See {@link TreeCanvasProps}.
 * @returns The canvas.
 */
export function TreeCanvas(props: TreeCanvasProps) {
  const { layout, view, isMapOn, isMeasured } = props;
  const { t } = useTranslation();
  const born = useEditorShell((state) => state.born);
  const clearBorn = useEditorShell((state) => state.clearBorn);

  // The first drawing stands still: the blocks slide only once the tree is there.
  const [isStill, setStill] = useState(true);

  useEffect(() => {
    if (!isMeasured) {
      return undefined;
    }

    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        setStill(false);
      });
    });

    return () => {
      cancelAnimationFrame(frame);
    };
  }, [isMeasured]);

  useEffect(() => {
    if (born.size === 0) {
      return undefined;
    }

    const timer = setTimeout(clearBorn, BORN_MS);

    return () => {
      clearTimeout(timer);
    };
  }, [born, clearBorn]);

  const nodes = useMemo(
    (): Node[] => [
      // The lines and what sits on them, under the blocks: one layer that stays, and moves them.
      {
        id: 'lines',
        type: 'lines',
        position: { x: 0, y: 0 },
        // Still while the blocks are, so the first drawing and its measuring do not move.
        data: { edges: layout.edges, isStill },
        draggable: false,
        selectable: false,
        focusable: false,
        width: 1,
        height: 1,
      },
      ...layout.nodes.map((node): Node => ({
        id: node.key,
        type: node.kind,
        position: { x: node.x, y: node.y },
        data: node,
        draggable: false,
        selectable: false,
        focusable: false,
        ...(isStill ? {} : { className: 'tree-node-move' }),
        width: node.width,
        height: node.height,
      })),
    ],
    [layout, isStill],
  );

  return (
    <ReactFlow
      nodes={nodes}
      edges={[]}
      nodeTypes={NODE_TYPES}
      minZoom={ZOOM.min}
      maxZoom={ZOOM.max}
      panOnScroll
      panOnDrag
      zoomOnScroll={false}
      zoomOnPinch
      zoomOnDoubleClick={false}
      zoomActivationKeyCode={['Control', 'Meta']}
      nodesDraggable={false}
      nodesConnectable={false}
      nodesFocusable={false}
      edgesFocusable={false}
      elementsSelectable={false}
      deleteKeyCode={null}
      selectionKeyCode={null}
      multiSelectionKeyCode={null}
      proOptions={{ hideAttribution: true }}
      aria-label={t('automationTree.canvas', 'Automation tree')}
      className="tree-canvas"
    >
      <Background
        variant={BackgroundVariant.Dots}
        gap={22}
        size={1.25}
        color="color-mix(in srgb, var(--color-foreground-subtle) 28%, transparent)"
        bgColor="var(--color-canvas)"
      />
      <TreeMap layout={layout} view={view} isMapOn={isMapOn} />
    </ReactFlow>
  );
}
