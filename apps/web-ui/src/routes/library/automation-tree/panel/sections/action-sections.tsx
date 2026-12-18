/**
 * The sections of an action's panel (Appendix A.3, Appendix C §10.3). Set entity has its own
 * (`set-entity/`), the blocks that hold others theirs (`control-sections.tsx`).
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { AutomationAction, JsonObject } from '@nebulahome/contracts';
import {
  AppIcon,
  Block,
  Button,
  CanvasPanelSection,
  FormMessage,
  Note,
  TextArea,
  TextField,
} from '@nebulahome/ui';

import { useEditorHouse } from '@/routes/library/automation/editor-house';
import { HttpRequestFields } from '@/routes/library/automation/http-request-fields';
import { faceOf } from '@/routes/library/automation-tree/block-face';
import { useEditor } from '@/routes/library/automation-tree/editor-store';
import type { BlockSectionsProps } from '@/routes/library/automation-tree/panel/block-sections';
import { NestedConditions } from '@/routes/library/automation-tree/panel/fields/nested-blocks';
import { OneOf } from '@/routes/library/automation-tree/panel/fields/one-of';
import { ConditionSections } from '@/routes/library/automation-tree/panel/sections/condition-sections';
import { ControlSections } from '@/routes/library/automation-tree/panel/sections/control-sections';
import { TriggerSections } from '@/routes/library/automation-tree/panel/sections/trigger-sections';
import { SetEntitySections } from '@/routes/library/automation-tree/panel/set-entity/set-entity-sections';
import { DurationField } from '@/routes/library/duration-field';
import { CONTROL_KINDS } from '@/routes/library/editor-choices';

/** The longest a wait may be: a week. */
const WEEK_MS = 604_800_000;

/** The durations a fixed wait offers. */
const WAIT_PRESETS = [5_000, 30_000, 60_000, 300_000, 900_000, 3_600_000] as const;

/** The durations Give up after offers. */
const GIVE_UP_PRESETS = [60_000, 300_000, 900_000, 3_600_000, 86_400_000] as const;

/** The triggers a run cannot wait for. */
const UNWAITABLE: ReadonlySet<string> = new Set(['event', 'webhook', 'manual']);

/**
 * The Give up after section of a wait.
 *
 * @param props - The timeout and where it goes.
 * @param props.value - The timeout.
 * @param props.onChange - Called with the new timeout.
 * @returns The section.
 */
function GiveUpSection(props: { readonly value: number; readonly onChange: (ms: number) => void }) {
  const { t } = useTranslation();

  return (
    <CanvasPanelSection title={t('automationPanels.wait.giveUp', 'Give up after')}>
      <DurationField
        label={t('automationPanels.wait.giveUp', 'Give up after')}
        value={props.value}
        maxMs={WEEK_MS}
        presets={GIVE_UP_PRESETS}
        hint={t('automationPanels.wait.giveUpHint', 'Then the run goes on with the next block.')}
        onChange={(ms) => {
          if (ms !== null) {
            props.onChange(ms);
          }
        }}
      />
    </CanvasPanelSection>
  );
}

/**
 * A package service's parameters, typed as JSON: kept as typed until they read as an object.
 *
 * @param props - The parameters and where they go.
 * @param props.params - The parameters.
 * @param props.onChange - Called with each object typed.
 * @returns The field.
 */
function ParametersField(props: {
  readonly params: Readonly<Record<string, unknown>>;
  readonly onChange: (params: JsonObject) => void;
}) {
  const { t } = useTranslation();
  const [text, setText] = useState(() => JSON.stringify(props.params, null, 2));
  let parsed: JsonObject | null = null;

  try {
    const value: unknown = JSON.parse(text);

    parsed =
      value !== null && typeof value === 'object' && !Array.isArray(value)
        ? (value as JsonObject)
        : null;
  } catch {
    parsed = null;
  }

  return (
    <div className="flex flex-col gap-2">
      <TextArea
        label={t('automationPanels.package.parameters', 'Parameters')}
        isLabelHidden
        rows={5}
        className="font-mono"
        value={text}
        onChange={(event) => {
          const typed = event.target.value;

          setText(typed);

          try {
            const value: unknown = JSON.parse(typed);

            if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
              props.onChange(value as JsonObject);
            }
          } catch {
            // Not JSON yet: kept as typed, and said so under it.
          }
        }}
      />
      <div className="flex items-center justify-between gap-3">
        <FormMessage tone={parsed === null ? 'danger' : 'success'}>
          {parsed === null
            ? t('automationPanels.package.notJson', 'Not JSON yet')
            : t('automationPanels.package.validJson', 'Valid JSON')}
        </FormMessage>
        <Button
          variant="bare"
          size="compact"
          disabled={parsed === null}
          onClick={() => {
            if (parsed !== null) {
              setText(JSON.stringify(parsed, null, 2));
            }
          }}
        >
          {t('automationPanels.package.format', 'Format')}
        </Button>
      </div>
    </div>
  );
}

/**
 * Renders an action's sections.
 *
 * @param props - The action and where it goes.
 * @returns The sections.
 */
export function ActionSections(props: BlockSectionsProps<AutomationAction>) {
  const { block: action, onChange } = props;
  const { t } = useTranslation();
  const house = useEditorHouse();
  const [isTriggerOpen, setTriggerOpen] = useState(true);
  const ownKey = useEditor((state) => state.draft.key);

  if (CONTROL_KINDS.has(action.type)) {
    return (
      <ControlSections
        block={action as Parameters<typeof ControlSections>[0]['block']}
        onChange={onChange}
      />
    );
  }

  switch (action.type) {
    case 'command': {
      return <SetEntitySections block={action} onChange={onChange} />;
    }
    case 'scene': {
      return (
        <CanvasPanelSection title={t('automationPanels.scene.title', 'Scene')}>
          <OneOf
            label={t('automationPanels.scene.title', 'Scene')}
            isLabelHidden
            isMenu
            options={[
              ...(house.scenes.some((scene) => scene.key === action.sceneKey)
                ? []
                : [
                    {
                      value: action.sceneKey,
                      label: t('automationPanels.scene.pick', 'Pick a scene'),
                    },
                  ]),
              ...house.scenes.map((scene) => ({
                value: scene.key,
                label: scene.name,
                icon: 'layers' as const,
                note: t('automationPanels.scene.count', {
                  count: scene.members.length,
                  defaultValue_one: '{{count}} entity',
                  defaultValue_other: '{{count}} entities',
                }),
              })),
            ]}
            value={action.sceneKey}
            onChange={(sceneKey) => {
              onChange({ ...action, sceneKey });
            }}
          />
        </CanvasPanelSection>
      );
    }
    case 'automation': {
      const others = house.automations.filter((each) => each.key !== ownKey);

      return (
        <CanvasPanelSection title={t('automationPanels.automation.title', 'Automation')}>
          <OneOf
            label={t('automationPanels.automation.title', 'Automation')}
            isLabelHidden
            isMenu
            options={[
              ...(others.some((each) => each.key === action.automationKey)
                ? []
                : [
                    {
                      value: action.automationKey,
                      label: t('automationPanels.automation.pick', 'Pick an automation'),
                    },
                  ]),
              ...others.map((each) => ({
                value: each.key,
                label: each.name,
                icon: 'zap' as const,
                note: each.isEnabled
                  ? t('automationTree.identity.on', 'On')
                  : t('automationTree.identity.off', 'Off'),
              })),
            ]}
            value={action.automationKey}
            onChange={(automationKey) => {
              onChange({ ...action, automationKey });
            }}
          />
        </CanvasPanelSection>
      );
    }
    case 'wait_duration': {
      return (
        <CanvasPanelSection title={t('automationPanels.wait.title', 'Wait')}>
          <DurationField
            label={t('automationPanels.wait.title', 'Wait')}
            value={action.durationMs}
            maxMs={WEEK_MS}
            presets={WAIT_PRESETS}
            hint={t(
              'automationPanels.wait.hint',
              'Up to a week. The run stays open while it waits.',
            )}
            onChange={(durationMs) => {
              if (durationMs !== null) {
                onChange({ ...action, durationMs });
              }
            }}
          />
        </CanvasPanelSection>
      );
    }
    case 'wait_for': {
      return (
        <>
          <CanvasPanelSection
            title={t('automationPanels.wait.until', 'Until')}
            note={t(
              'automationPanels.wait.untilHint',
              'All of them must hold. It checks again whenever an entity they read changes.',
            )}
          >
            <NestedConditions
              conditions={action.conditions}
              addLabel={t('automationPanels.nested.addCondition', 'Add a condition')}
              sectionsOf={(member, change) => (
                <ConditionSections block={member} onChange={change} />
              )}
              onChange={(conditions) => {
                onChange({ ...action, conditions: [...conditions] });
              }}
            />
          </CanvasPanelSection>
          <GiveUpSection
            value={action.timeoutMs}
            onChange={(timeoutMs) => {
              onChange({ ...action, timeoutMs });
            }}
          />
        </>
      );
    }
    case 'wait_for_trigger': {
      const face = faceOf(action.trigger, 'trigger', house.names);

      return (
        <>
          <CanvasPanelSection title={t('automationPanels.wait.until', 'Until')}>
            <Block
              lane="when"
              isNested
              glyph={<AppIcon id={face.glyph} size={14} />}
              kind={face.kind}
              summary={face.summary}
              isOpen={isTriggerOpen}
              onToggle={() => {
                setTriggerOpen(!isTriggerOpen);
              }}
            >
              <div className="flex flex-col gap-4 [&_section]:gap-2.5 [&_section]:border-t-0 [&_section]:p-0">
                <TriggerSections
                  block={action.trigger}
                  onChange={(trigger, options) => {
                    props.onChange({ ...action, trigger }, options);
                  }}
                />
              </div>
            </Block>
            {UNWAITABLE.has(action.trigger.type) ? (
              <Note tone="danger">
                {t(
                  'automationPanels.wait.unwaitable',
                  'A run cannot wait for this trigger: it would fail here. Pick another trigger.',
                )}
              </Note>
            ) : null}
          </CanvasPanelSection>
          <GiveUpSection
            value={action.timeoutMs}
            onChange={(timeoutMs) => {
              onChange({ ...action, timeoutMs });
            }}
          />
        </>
      );
    }
    case 'notify': {
      return (
        <div className="pointer-events-none opacity-50">
          <CanvasPanelSection title={t('automationPanels.notify.channel', 'Channel')}>
            <OneOf
              label={t('automationPanels.notify.channel', 'Channel')}
              isLabelHidden
              disabled
              options={[{ value: 'push', label: t('automationPanels.notify.push', 'Push') }]}
              value="push"
              onChange={() => undefined}
            />
          </CanvasPanelSection>
          <CanvasPanelSection title={t('automationPanels.notify.message', 'Message')}>
            <TextArea
              label={t('automationPanels.notify.message', 'Message')}
              isLabelHidden
              rows={3}
              disabled
              value={action.message}
              onChange={() => undefined}
            />
          </CanvasPanelSection>
        </div>
      );
    }
    case 'package_service': {
      return (
        <>
          <CanvasPanelSection title={t('automationPanels.package.title', 'Package')}>
            <OneOf
              label={t('automationPanels.package.title', 'Package')}
              isLabelHidden
              isMenu
              options={[
                ...(house.packages.some((each) => each.id === action.packageId)
                  ? []
                  : [
                      {
                        value: action.packageId,
                        label: t('automationPanels.package.pick', 'Pick a package'),
                      },
                    ]),
                ...house.packages.map((each) => ({
                  value: each.id,
                  label: each.name,
                  icon: 'package' as const,
                  note: each.description,
                })),
              ]}
              value={action.packageId}
              onChange={(packageId) => {
                onChange({ ...action, packageId });
              }}
            />
            <TextField
              label={t('automationPanels.package.service', 'Service')}
              className="font-mono"
              value={action.service}
              hint={t('automationPanels.package.serviceHint', 'The name the package gives it.')}
              onChange={(event) => {
                props.onChange({ ...action, service: event.target.value }, { coalesce: 'service' });
              }}
            />
          </CanvasPanelSection>
          <CanvasPanelSection
            title={t('automationPanels.package.parameters', 'Parameters')}
            note={t(
              'automationPanels.package.parametersHint',
              'Sent as they are; the package checks them.',
            )}
          >
            <ParametersField
              params={action.params}
              onChange={(params) => {
                props.onChange({ ...action, params }, { coalesce: 'params' });
              }}
            />
          </CanvasPanelSection>
        </>
      );
    }
    case 'http_request': {
      return (
        <HttpRequestFields
          layout="panel"
          action={action}
          onChange={(next) => {
            props.onChange(next, { coalesce: 'http' });
          }}
        />
      );
    }
    default: {
      return null;
    }
  }
}
