/**
 * The lines of an automation's tree, and what sits on them: the branches' names and the + where a
 * block can go in.
 *
 * One layer under the blocks, as the tree is drawn (Appendix C §5.5): the lines in an SVG - 2 px
 * at any zoom, rounded at the turns, a dot where branches join, a dashed line with an arrow back
 * up to a loop - and over them the labels, masked on the ground, and the + buttons. All laid out
 * by `layout.ts`, and moved with the blocks by `edge-motion.ts`: a line, a label or a + that stays
 * through a change slides with them; only a new one fades in.
 */
import { useStore, type NodeProps } from '@xyflow/react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';

import { AppIcon, cn, GroupLabel, IconButton, laneClass } from '@nebulahome/ui';

import { useReducedMotion } from '@/lib/use-reduced-motion';
import { useEditorHouse } from '@/routes/library/automation/editor-house';
import { stateLabel } from '@/routes/library/automation/state-choices';
import { useRunTrace } from '@/routes/library/editor/history/run-trace';
import { useEdgeMotion } from '@/routes/library/tree/edges/edge-motion';
import { pathOf, type BranchLabel, type TreeEdge } from '@/routes/library/tree/layout';
import { useTreeActions } from '@/routes/library/tree/tree-context';
import { useTreeDocument } from '@/routes/library/tree/tree-document';
import { FAR_ZOOM } from '@/routes/library/tree/tree-view';

/** The layer's data: the tree's lines, and whether they stand still as the blocks do. */
type LinesProps = NodeProps & {
  readonly data: { readonly edges: readonly TreeEdge[]; readonly isStill: boolean };
};

/**
 * What a branch is called: a Switch's case by the state's own name, as its panel says it.
 *
 * @param label - The branch's label.
 * @param t - The translator.
 * @param house - The house, for a case's entity.
 * @returns The words.
 */
function branchWords(
  label: BranchLabel,
  t: ReturnType<typeof useTranslation>['t'],
  house: ReturnType<typeof useEditorHouse>,
): string {
  switch (label.kind) {
    case 'then': {
      return t('automationTree.branches.then', 'Then');
    }
    case 'else': {
      return t('automationTree.branches.else', 'Else');
    }
    case 'case': {
      return t('automationTree.branches.case', 'When “{{value}}”', {
        value: label.value === '' ? '…' : stateLabel(label.value, house.entityOf(label.entityId)),
      });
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
 * The lines, the branches' names and the + buttons.
 *
 * @param props - The node, the lines as data.
 * @returns The layer.
 */
export function TreeLinesNode(props: LinesProps) {
  const { t } = useTranslation();
  const arrow = useId();
  const house = useEditorHouse();
  const trace = useRunTrace();
  const { isReadOnly } = useTreeDocument().kind;
  const { pick } = useTreeActions();
  const isFar = useStore((state) => state.transform[2] < FAR_ZOOM);
  const isReduced = useReducedMotion();
  const edges = useEdgeMotion(props.data.edges, isReduced || props.data.isStill);

  /**
   * Whether the run drawn walked a line: the block it leads to ran; the trunk, unless the run was
   * skipped.
   *
   * @param dep - The block the line leads to.
   * @returns True when it was walked.
   */
  const isWalked = (dep: string): boolean =>
    trace !== null && (dep === '*' ? !trace.isSkipped : trace.tags.has(dep));

  return (
    <div className={cn(laneClass('control'), 'relative size-px')}>
      <svg aria-hidden="true" className="pointer-events-none absolute size-px overflow-visible">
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
        {edges.map((edge) => (
          <g key={edge.key} className="tree-line-in">
            <path
              d={pathOf(edge.shape)}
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
      {edges.map((edge) =>
        edge.label === undefined ? null : (
          <span
            key={`label:${edge.key}`}
            className="tree-line-in pointer-events-none absolute -translate-1/2 bg-canvas px-1.5 whitespace-nowrap"
            // eslint-disable-next-line react/forbid-dom-props -- where the layout put it, moving
            style={{ left: edge.label.x, top: edge.label.y }}
          >
            <GroupLabel tone="lane" className={isFar ? 'text-[24px]/[30px]' : undefined}>
              {branchWords(edge.label.text, t, house)}
            </GroupLabel>
          </span>
        ),
      )}
      {isFar || isReadOnly
        ? null
        : edges.map((edge) => {
            const { plus } = edge;

            return plus === undefined ? null : (
              <span
                key={`plus:${edge.key}`}
                className="tree-line-in absolute -translate-1/2"
                // eslint-disable-next-line react/forbid-dom-props -- where the layout put it, moving
                style={{ left: plus.x, top: plus.y }}
              >
                <IconButton
                  size="small"
                  variant="raised"
                  label={t('automationTree.addHere', 'Add step here')}
                  title={t('automationTree.addHere', 'Add step here')}
                  onClick={() => {
                    pick(plus.slot);
                  }}
                >
                  <AppIcon id="plus" size={12} />
                </IconButton>
              </span>
            );
          })}
    </div>
  );
}
