/**
 * What a run of an automation opens into in History (Appendix C §7.3): the last blocks it ran - the
 * one that did not answer marked - why it failed or was skipped, and Show on the tree, which draws
 * it there.
 */
import { useTranslation } from 'react-i18next';

import type { AutomationAction, AutomationRun } from '@nebulahome/contracts';
import { AppIcon, BlockNode, BlockStatus, Button, Note } from '@nebulahome/ui';

import { getBlock } from '@/library/block-path';
import { useEditorHouse } from '@/routes/library/automation/editor-house';
import { faceOf } from '@/routes/library/automation-tree/block-face';
import { useEditor } from '@/routes/library/automation-tree/editor-store';
import { CONTROL_KINDS, labelForKind } from '@/routes/library/editor-choices';

/** How many of the blocks a run ran its row opens into. */
const SHOWN_STEPS = 4;

/** How many failed or skipped members are listed under one history step. */
const SHOWN_MEMBER_ISSUES = 5;

/**
 * What a run's row opens into: the last blocks it ran, why it failed or was skipped, and Show on
 * the tree.
 *
 * @param props - The run and its place in the runs.
 * @param props.run - The run.
 * @param props.index - Its place, 0 the newest.
 * @returns The content.
 */
export function RunDetail(props: { readonly run: AutomationRun; readonly index: number }) {
  const { run, index } = props;
  const { t } = useTranslation();
  const house = useEditorHouse();
  const draft = useEditor((state) => state.draft);
  const showRun = useEditor((state) => state.showRun);
  const steps = run.trace
    .filter((step) => step.kind === 'action' && !CONTROL_KINDS.has(step.type))
    .slice(-SHOWN_STEPS);
  const isSkipped = run.result === 'condition_not_met';
  const reason =
    run.error ?? run.trace.find((step) => step.result === 'false')?.detail ?? undefined;

  return (
    <div className="flex flex-col gap-2 bg-surface-raised/70 pt-1 pr-3.5 pb-3.5 pl-9.5">
      {steps.map((step, at) => {
        const block = getBlock(draft, step.path) as AutomationAction | undefined;
        const face = block?.type === step.type ? faceOf(block, 'action', house.names) : null;
        const kind = face?.kind ?? labelForKind('action', step.type);
        const firstEntity = step.entities?.[0];
        const fallbackSummary =
          firstEntity === undefined
            ? kind
            : (step.entities?.length ?? 0) > 1
              ? `${house.names.entity(firstEntity.entityId) ?? firstEntity.entityId} +${String((step.entities?.length ?? 0) - 1)}`
              : (house.names.entity(firstEntity.entityId) ?? firstEntity.entityId);
        const summary = face?.summary ?? fallbackSummary;
        const isFailed = step.result === 'failed' || step.result === 'timeout';
        const memberIssues = (step.entities ?? []).filter(
          (entry) => entry.result === 'failed' || entry.result === 'skipped',
        );
        const shownIssues = memberIssues.slice(0, SHOWN_MEMBER_ISSUES);
        const hiddenCount = memberIssues.length - shownIssues.length;

        return (
          // Steps have no id of their own; a run's trace never changes.
          // eslint-disable-next-line react/no-array-index-key
          <div key={at} className="flex flex-col gap-1">
            <BlockNode
              size="row"
              isNested
              lane={face?.lane ?? 'then'}
              glyph={<AppIcon id={face?.glyph ?? 'circle-dot'} size={14} />}
              kind={kind}
              summary={summary}
              label={`${kind}: ${summary}`}
              statuses={
                <BlockStatus tone={isFailed ? 'danger' : 'success'}>
                  {isFailed
                    ? t('automationTree.history.noAnswer', 'No answer')
                    : t('automationTree.history.done', 'Done')}
                </BlockStatus>
              }
              onSelect={() => {
                showRun(index);
              }}
            />
            {shownIssues.length === 0 ? null : (
              <ul className="flex flex-col gap-0.5 pl-6 text-caption text-foreground-subtle">
                {shownIssues.map((entry) => {
                  const name = house.names.entity(entry.entityId) ?? entry.entityId;

                  return (
                    <li
                      key={`${entry.entityId}-${entry.result ?? ''}`}
                      className={entry.result === 'failed' ? 'text-danger' : undefined}
                    >
                      {entry.result === 'skipped'
                        ? t('automationTree.history.lacks', '{{name}} · lacks {{capabilities}}', {
                            name,
                            capabilities: entry.detail ?? '',
                          })
                        : `${name} · ${entry.error ?? entry.detail ?? ''}`}
                    </li>
                  );
                })}
                {hiddenCount > 0 ? (
                  <li>
                    {t('automationTree.history.more', '+{{count}} more', { count: hiddenCount })}
                  </li>
                ) : null}
              </ul>
            )}
          </div>
        );
      })}
      {reason === undefined || run.result === 'success' ? null : (
        <Note tone={isSkipped ? 'neutral' : 'danger'}>
          {isSkipped
            ? t('automationTree.history.skippedNote', 'Condition not met: {{reason}}.', {
                reason: reason.charAt(0).toLowerCase() + reason.slice(1),
              })
            : reason}
        </Note>
      )}
      <Button
        variant="ghost"
        size="compact"
        className="self-start"
        onClick={() => {
          showRun(index);
        }}
      >
        <AppIcon id="workflow" size={14} />
        {t('automationTree.history.showOnTree', 'Show on tree')}
      </Button>
    </div>
  );
}
