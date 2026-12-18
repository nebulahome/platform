/**
 * The lines of an automation's tree, and what sits on them: the branches' names and the + where a
 * block can go in.
 *
 * Two layers under the blocks, as the tree is drawn (Appendix C §5.5): the lines in one SVG - 2 px
 * at any zoom, rounded at the turns, a dot where branches join, a dashed line with an arrow back
 * up to a loop - and over them the labels, masked on the ground, and the + buttons. Both are laid
 * out by `layout.ts`; after a change the lines fade in again as the blocks slide to their places.
 */
import { useStore, type NodeProps } from '@xyflow/react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';

import { AppIcon, cn, GroupLabel, IconButton, laneClass } from '@nebulahome/ui';

import type { BranchLabel, TreeEdge } from '@/routes/library/automation-tree/layout';
import { useRunTrace } from '@/routes/library/automation-tree/trace/use-run-trace';
import { useTreeActions } from '@/routes/library/automation-tree/tree-context';
import { FAR_ZOOM } from '@/routes/library/automation-tree/tree-view';

/** A layer's data: the tree's edges. */
type LayerProps = NodeProps & {
  readonly data: { readonly edges: readonly TreeEdge[] };
};

/**
 * The lines.
 *
 * @param props - The node, the edges as data.
 * @returns The SVG.
 */
export function EdgesLayerNode(props: LayerProps) {
  const arrow = useId();
  const trace = useRunTrace();

  /**
   * Whether the run drawn walked an edge: the block it leads to ran; the trunk, unless the run
   * was skipped.
   *
   * @param dep - The block the edge leads to.
   * @returns True when it was walked.
   */
  const isWalked = (dep: string): boolean =>
    trace !== null && (dep === '*' ? !trace.isSkipped : trace.tags.has(dep));

  return (
    <svg aria-hidden="true" className="tree-edges pointer-events-none size-px overflow-visible">
      <defs>
        <marker
          id={arrow}
          viewBox="0 0 10 10"
          refX="7"
          refY="5"
          markerWidth="7"
          markerHeight="7"
          orient="auto-start-reverse"
        >
          <path d="M1 1 L8 5 L1 9" fill="none" strokeWidth="1.6" className="stroke-lamp/66" />
        </marker>
      </defs>
      {props.data.edges.map((edge) => (
        <g key={edge.key}>
          <path
            d={edge.d}
            data-dep={edge.dep}
            fill="none"
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
            className={cn(
              'transition-[stroke] duration-200',
              edge.isLoop ? '[stroke-dasharray:5_5]' : undefined,
              trace === null
                ? edge.isLoop
                  ? 'stroke-lamp/45'
                  : 'stroke-border-strong'
                : isWalked(edge.dep)
                  ? 'stroke-success/70'
                  : 'stroke-border',
            )}
            {...(edge.isLoop ? { markerEnd: `url(#${arrow})` } : {})}
          />
          {edge.join === undefined ? null : (
            <circle cx={edge.join.x} cy={edge.join.y} r="3.5" className="fill-border-strong" />
          )}
        </g>
      ))}
    </svg>
  );
}

/**
 * What a branch is called.
 *
 * @param label - The branch's label.
 * @param t - The translator.
 * @returns The words.
 */
function branchWords(label: BranchLabel, t: ReturnType<typeof useTranslation>['t']): string {
  switch (label.kind) {
    case 'then': {
      return t('automationTree.branches.then', 'Then');
    }
    case 'else': {
      return t('automationTree.branches.else', 'Else');
    }
    case 'case': {
      return t('automationTree.branches.case', 'When “{{value}}”', { value: label.value });
    }
    case 'otherwise': {
      return t('automationTree.branches.otherwise', 'Otherwise');
    }
    case 'branch': {
      return t('automationTree.branches.branch', 'Branch {{number}}', { number: label.number });
    }
    case 'each': {
      return t('automationTree.branches.each', 'Each time');
    }
    case 'forEach': {
      return t('automationTree.branches.forEach', 'For each');
    }
    case 'repeat': {
      return t('automationTree.branches.repeat', 'Repeat');
    }
    case 'do': {
      return t('automationTree.branches.do', 'Do');
    }
    case 'inOrder': {
      return t('automationTree.branches.inOrder', 'In order');
    }
  }
}

/**
 * The branches' names and the + buttons over the lines.
 *
 * @param props - The node, the edges as data.
 * @returns The layer.
 */
export function OverlayLayerNode(props: LayerProps) {
  const { t } = useTranslation();
  const { pick } = useTreeActions();
  const isFar = useStore((state) => state.transform[2] < FAR_ZOOM);

  return (
    <div className={cn(laneClass('control'), 'tree-edges relative size-px')}>
      {props.data.edges.map((edge) => (
        <span key={edge.key}>
          {edge.label === undefined ? null : (
            <span
              className="pointer-events-none absolute -translate-1/2 bg-well px-1.5 whitespace-nowrap"
              // eslint-disable-next-line react/forbid-dom-props -- where the layout put it
              style={{ left: edge.label.x, top: edge.label.y }}
            >
              <GroupLabel tone="lane" className={isFar ? 'text-[24px]/[30px]' : undefined}>
                {branchWords(edge.label.text, t)}
              </GroupLabel>
            </span>
          )}
          {edge.plus === undefined || isFar ? null : (
            <span
              className="absolute -translate-1/2"
              // eslint-disable-next-line react/forbid-dom-props -- where the layout put it
              style={{ left: edge.plus.x, top: edge.plus.y }}
            >
              <IconButton
                size="small"
                variant="raised"
                label={t('automationTree.addHere', 'Add a step here')}
                title={t('automationTree.addHere', 'Add a step here')}
                onClick={() => {
                  if (edge.plus !== undefined) {
                    pick(edge.plus.slot);
                  }
                }}
              >
                <AppIcon id="plus" size={12} />
              </IconButton>
            </span>
          )}
        </span>
      ))}
    </div>
  );
}
