/**
 * The automation's Details (AT18, Appendix C §7.2): its icon and name, what it is for, what a
 * trigger does while it is already running, and how long a run may take. No key - it is made from
 * the name on the first save, and never shown - and no file section: Export and Import live in ⋮.
 *
 * Every change is an edit of the document, one step for Undo per word typed.
 */
import { useTranslation } from 'react-i18next';

import { AUTOMATION_MODES, type AutomationMode } from '@nebulahome/contracts';
import {
  CanvasPanelHead,
  CanvasPanelSection,
  FieldShell,
  Segmented,
  TextArea,
} from '@nebulahome/ui';

import { defineMessage, text, type Message } from '@/i18n/messages';
import type { AutomationDraft } from '@/library/automation-draft';
import { useEditor } from '@/routes/library/automation-tree/editor-store';
import { DurationField } from '@/routes/library/duration-field';
import { NameIconField } from '@/routes/library/name-icon-field';

/** The longest a run may be: a day. */
const DAY_MS = 86_400_000;

/** Each mode's name and what a second trigger does in it. */
const MODES: Readonly<Record<AutomationMode, { readonly label: Message; readonly note: Message }>> =
  {
    single: {
      label: defineMessage('automations.modes.single', 'Single'),
      note: defineMessage(
        'automationTree.details.singleNote',
        'A trigger while it runs is ignored.',
      ),
    },
    restart: {
      label: defineMessage('automations.modes.restart', 'Restart'),
      note: defineMessage(
        'automationTree.details.restartNote',
        'The current run stops and it starts over.',
      ),
    },
    queued: {
      label: defineMessage('automations.modes.queued', 'Queued'),
      note: defineMessage(
        'automationTree.details.queuedNote',
        'The new run waits for this one to end.',
      ),
    },
    parallel: {
      label: defineMessage('automations.modes.parallel', 'Parallel'),
      note: defineMessage('automationTree.details.parallelNote', 'Both runs go on at once.'),
    },
  };

/**
 * Details' head.
 *
 * @returns The head.
 */
export function DetailsPanelHead() {
  const { t } = useTranslation();
  const openOverlay = useEditor((state) => state.openOverlay);

  return (
    <CanvasPanelHead
      title={t('automationTree.details.title', 'Details')}
      closeLabel={t('automationTree.panel.close', 'Close (Esc)')}
      onClose={() => {
        openOverlay(null);
      }}
    />
  );
}

/**
 * Details' body.
 *
 * @returns The body.
 */
export function DetailsPanelBody() {
  const { t } = useTranslation();
  const draft = useEditor((state) => state.draft);
  const edit = useEditor((state) => state.edit);

  /**
   * Changes the automation's own fields.
   *
   * @param change - What changes.
   * @param field - The field typed in, which joins the steps of one word.
   */
  const set = (change: Partial<AutomationDraft>, field?: string): void => {
    edit((current) => ({ ...current, ...change }), field === undefined ? {} : { coalesce: field });
  };

  return (
    <>
      <CanvasPanelSection>
        <NameIconField
          value={draft.name}
          icon={draft.icon}
          fallback="zap"
          placeholder={t('automationTree.details.namePlaceholder', 'Evening lights')}
          onChange={(name) => {
            set({ name }, 'name');
          }}
          onIconChange={(icon) => {
            set({ icon: icon.id });
          }}
        />
        <TextArea
          label={t('automationTree.details.description', 'Description')}
          rows={2}
          value={draft.description}
          placeholder={t('automationTree.details.descriptionPlaceholder', 'What it is for')}
          onChange={(event) => {
            set({ description: event.target.value }, 'description');
          }}
        />
      </CanvasPanelSection>
      <CanvasPanelSection title={t('automationTree.details.running', 'When it is already running')}>
        <FieldShell
          label={t('automationTree.details.mode', 'Mode')}
          isLabelHidden
          hint={text(MODES[draft.mode].note)}
        >
          {() => (
            <Segmented
              label={t('automationTree.details.mode', 'Mode')}
              isFilled
              size="compact"
              options={AUTOMATION_MODES.map((mode) => ({
                value: mode,
                label: text(MODES[mode].label),
              }))}
              value={draft.mode}
              onChange={(mode) => {
                set({ mode });
              }}
            />
          )}
        </FieldShell>
        <DurationField
          label={t('automationTree.details.stopAfter', 'Stop a run after')}
          value={draft.maxRuntimeMs}
          maxMs={DAY_MS}
          hint={t('automationTree.details.stopAfterHint', 'A run that takes longer is ended.')}
          onChange={(value) => {
            if (value !== null) {
              set({ maxRuntimeMs: value }, 'maxRuntimeMs');
            }
          }}
        />
      </CanvasPanelSection>
    </>
  );
}
