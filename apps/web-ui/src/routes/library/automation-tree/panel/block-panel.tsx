/**
 * The panel of the selected block (AT6): its head, three tiles - Test or Check now, Duplicate,
 * Copy - the Disabled note, its Now card, the name it shows on the tree, its sections, and at the
 * foot Disable or Enable and Remove. A block is disabled, not off: off is what a light is.
 *
 * Every change made in it is one step for Undo; a field being typed in is one step per word.
 */
import { useTranslation } from 'react-i18next';

import type { AutomationAction, AutomationTrigger } from '@nebulahome/contracts';
import {
  ActionTile,
  ActionTiles,
  AppIcon,
  BlockGlyph,
  Button,
  CanvasPanelHead,
  CanvasPanelSection,
  Note,
  TextField,
} from '@nebulahome/ui';

import { keepMeta, withoutKey } from '@/library/automation-draft';
import { useEditorHouse } from '@/routes/library/automation/editor-house';
import { useBlockActions } from '@/routes/library/automation-tree/block-actions';
import { faceOf } from '@/routes/library/automation-tree/block-face';
import {
  findBlock,
  isBlockDisabled,
  replaceBlock,
  type BlockPlace,
} from '@/routes/library/automation-tree/document-ops';
import { useEditor, useEditorStore } from '@/routes/library/automation-tree/editor-store';
import type { BlockChange } from '@/routes/library/automation-tree/panel/block-sections';
import { BlockNow } from '@/routes/library/automation-tree/panel/now/block-now';
import { SectionsOf } from '@/routes/library/automation-tree/panel/sections/sections-of';
import { TestNote } from '@/routes/library/automation-tree/test/test-note';
import { useTests } from '@/routes/library/automation-tree/test/test-store';
import { RunNote } from '@/routes/library/automation-tree/trace/run-note';
import { unavailableReason } from '@/routes/library/editor-choices';

/**
 * Where a block is now, re-read on every change of the document.
 *
 * @param id - The block.
 * @returns Its place, or null once it is gone.
 */
export function useBlockPlace(id: string): BlockPlace | null {
  const draft = useEditor((state) => state.draft);

  return findBlock(draft, id);
}

/**
 * Why a block cannot be tested, when it cannot.
 *
 * @param place - The block.
 * @param t - The translator.
 * @returns The reason, or undefined.
 */
export function untestableOf(
  place: BlockPlace,
  t: ReturnType<typeof useTranslation>['t'],
): string | undefined {
  if (place.family === 'trigger') {
    const type = (place.block as AutomationTrigger).type;

    return type === 'manual'
      ? t(
          'automation.triggerBlocks.manualTriggerHasNothing',
          'Manual triggers cannot be tested: use Run now',
        )
      : type === 'webhook'
        ? t(
            'automation.triggerBlocks.webhookHasNothing',
            'Webhooks cannot be tested here: call the address directly',
          )
        : undefined;
  }

  if (place.family === 'condition') {
    return undefined;
  }

  const action = place.block as AutomationAction;

  return (
    unavailableReason('action', action.type) ??
    (action.type === 'for' && action.over.kind !== 'count'
      ? t('automation.actionBlocks.forEachIsNot', 'For each is not available yet')
      : action.type === 'stop'
        ? t('automation.actionBlocks.stopHasNothingTo', 'Stop cannot be tested on its own')
        : undefined)
  );
}

/**
 * The block panel's head.
 *
 * @param props - The block.
 * @param props.id - Its id.
 * @returns The head, or nothing once the block is gone.
 */
export function BlockPanelHead(props: { readonly id: string }) {
  const { t } = useTranslation();
  const house = useEditorHouse();
  const place = useBlockPlace(props.id);
  const select = useEditor((state) => state.select);

  if (place === null) {
    return null;
  }

  const face = faceOf(place.block, place.family, house.names);

  return (
    <CanvasPanelHead
      glyph={
        <BlockGlyph
          lane={face.lane}
          size="large"
          glyph={<AppIcon id={face.glyph} size={17} />}
          isDisabled={isBlockDisabled(place.block)}
        />
      }
      kind={face.kind}
      title={face.summary}
      closeLabel={t('automationTree.panel.close', 'Close (Esc)')}
      onClose={() => {
        select(null);
      }}
    />
  );
}

/**
 * What stays under the block panel's head while its body scrolls (Appendix C §8): the three tiles
 * - Test or Check now, Duplicate, Copy - and the run, test and Disabled notes.
 *
 * @param props - The block, and what tests it.
 * @param props.id - Its id.
 * @param props.onTest - Tests it now; none while tests cannot run here.
 * @returns The tiles and notes, or nothing once the block is gone.
 */
export function BlockPanelTop(props: {
  readonly id: string;
  readonly onTest?: ((id: string) => void) | undefined;
}) {
  const { id, onTest } = props;
  const { t } = useTranslation();
  const actions = useBlockActions();
  const place = useBlockPlace(id);
  const testRun = useTests((state) => state.run);

  if (place === null) {
    return null;
  }

  const isCheck = place.family !== 'action';
  const untestable = untestableOf(place, t);
  const isTesting = testRun?.isRunning === true && testRun.id === id;
  const wasTested = testRun?.isRunning === false && testRun.id === id;

  return (
    <>
      <ActionTiles>
        <ActionTile
          icon={isCheck ? 'flask-conical' : 'play'}
          label={
            isTesting
              ? t('automationTree.panel.testing', 'Testing…')
              : wasTested
                ? isCheck
                  ? t('automationTree.panel.checkAgain', 'Check')
                  : t('automationTree.panel.testAgain', 'Test')
                : isCheck
                  ? t('automationTree.panel.checkNow', 'Check')
                  : t('automationTree.panel.test', 'Test')
          }
          isBusy={isTesting}
          title={
            untestable ??
            (isCheck
              ? t('automationTree.panel.checkNowTitle', 'Check current state')
              : t('automationTree.panel.testTitle', 'Run this block now'))
          }
          disabled={untestable !== undefined || onTest === undefined || isTesting}
          onPress={() => {
            onTest?.(id);
          }}
        />
        <ActionTile
          icon="copy-plus"
          label={t('automationTree.panel.duplicate', 'Duplicate')}
          title={t('automationTree.panel.duplicateKey', 'Duplicate (Ctrl+D)')}
          disabled={place.slot === null}
          onPress={() => {
            actions.duplicate(id);
          }}
        />
        <ActionTile
          icon="copy"
          label={t('automationTree.panel.copy', 'Copy')}
          title={t('automationTree.panel.copyKey', 'Copy (Ctrl+C)')}
          onPress={() => {
            actions.copy(id);
          }}
        />
      </ActionTiles>
      <RunNote id={id} />
      <TestNote id={id} />
      {isBlockDisabled(place.block) ? (
        <div className="mx-4 mb-3.5">
          <Note
            tone="warning"
            action={
              <Button
                variant="bare"
                size="compact"
                onClick={() => {
                  actions.toggle(id);
                }}
              >
                {t('automationTree.panel.enable', 'Enable')}
              </Button>
            }
          >
            {t('automationTree.panel.disabledNote', 'Disabled: skipped when the automation runs.')}
          </Note>
        </div>
      ) : null}
    </>
  );
}

/**
 * The block panel's body: its Now card, the name it shows on the tree, then its sections.
 *
 * @param props - The block.
 * @param props.id - Its id.
 * @returns The body.
 */
export function BlockPanelBody(props: { readonly id: string }) {
  const { id } = props;
  const { t } = useTranslation();
  const house = useEditorHouse();
  const store = useEditorStore();
  const place = useBlockPlace(id);

  if (place === null) {
    return null;
  }

  const { block, family } = place;
  const name = (block as { readonly name?: string }).name ?? '';
  const sentence = faceOf(
    withoutKey(block as { readonly name?: string }, 'name'),
    family,
    house.names,
  ).summary;

  /**
   * Writes the block back as its sections changed it, its name, switch and NOT kept.
   *
   * @param next - The block as it now is.
   * @param options - How the change was made.
   * @param options.coalesce - The field being typed in.
   */
  const change: BlockChange<object> = (next, options) => {
    store.getState().edit(
      (current) => {
        const live = findBlock(current, id)?.block ?? block;

        return replaceBlock(current, id, keepMeta(live, next));
      },
      options?.coalesce === undefined ? {} : { coalesce: `${id}:${options.coalesce}` },
    );
  };

  return (
    <>
      <BlockNow block={block} family={family} />
      <CanvasPanelSection title={t('automationTree.panel.nameOnTree', 'Custom name')}>
        <TextField
          label={t('automationTree.panel.nameOnTree', 'Custom name')}
          isLabelHidden
          value={name}
          maxLength={80}
          placeholder={sentence}
          hint={t(
            'automationTree.panel.nameHint',
            'Optional. Shown on the block instead of the summary.',
          )}
          onChange={(event) => {
            const typed = event.target.value;

            store.getState().edit(
              (current) => {
                const live = findBlock(current, id)?.block;

                if (live === undefined) {
                  return current;
                }

                return replaceBlock(
                  current,
                  id,
                  typed.trim() === ''
                    ? withoutKey(live as { readonly name?: string }, 'name')
                    : { ...live, name: typed },
                );
              },
              { coalesce: `${id}:name` },
            );
          }}
        />
      </CanvasPanelSection>
      <SectionsOf place={place} onChange={change} />
    </>
  );
}

/**
 * The block panel's foot: Disable or Enable, and Remove.
 *
 * @param props - The block.
 * @param props.id - Its id.
 * @returns The foot, or nothing once the block is gone.
 */
export function BlockPanelFoot(props: { readonly id: string }) {
  const { id } = props;
  const { t } = useTranslation();
  const actions = useBlockActions();
  const place = useBlockPlace(id);

  if (place === null) {
    return null;
  }

  const isDisabled = isBlockDisabled(place.block);

  return (
    <>
      <Button
        variant="ghost"
        size="compact"
        title={
          isDisabled
            ? t('automationTree.panel.enableTitle', 'Include when the automation runs')
            : t('automationTree.panel.disableTitle', 'Keep in tree, but skip when running')
        }
        onClick={() => {
          actions.toggle(id);
        }}
      >
        <AppIcon id={isDisabled ? 'circle-check' : 'circle-slash'} size={14} />
        {isDisabled
          ? t('automationTree.panel.enable', 'Enable')
          : t('automationTree.panel.disable', 'Disable')}
      </Button>
      <span className="grow" />
      {place.slot === null ? null : (
        <Button
          variant="danger"
          size="compact"
          title={t('automationTree.panel.removeKey', 'Remove (Del)')}
          onClick={() => {
            actions.remove(id);
          }}
        >
          <AppIcon id="trash-2" size={14} />
          {place.family === 'trigger'
            ? t('automationTree.panel.removeTrigger', 'Remove trigger')
            : place.family === 'condition'
              ? t('automationTree.panel.removeCondition', 'Remove condition')
              : t('automationTree.panel.removeBlock', 'Remove block')}
        </Button>
      )}
    </>
  );
}
