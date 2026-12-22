/**
 * The alias's Details: what it is called and where it is, what it does while a device is silent,
 * and what it reads, commands and is used by.
 */
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { ALIAS_FALLBACK_POLICIES, type AliasFallbackPolicy } from '@nebulahome/contracts';
import {
  AppIcon,
  Card,
  CanvasPanelSection,
  IconButton,
  PanelRow,
  Segmented,
  Stepper,
} from '@nebulahome/ui';

import { defineMessage, text, type Message } from '@/i18n/messages';
import { absoluteTime } from '@/lib/format-time';
import type { AliasDraft } from '@/library/alias-draft';
import { typeLabel, typeOf, uiIcon } from '@/library/alias-model';
import { useAliasScope } from '@/routes/library/aliases/editor/alias-scope';
import { useAlias } from '@/routes/library/aliases/editor/alias-store';
import { sayCopied } from '@/routes/library/aliases/editor/flow/flow-view';
import { usedByCount, UsedByRows } from '@/routes/library/aliases/used-by-rows';
import { devicePath } from '@/routes/library/device/device-path';
import { NameIconField } from '@/routes/library/name-icon-field';
import { RoomPicker } from '@/routes/library/room-picker';
import { domainIcon } from '@/routes/library/targets/target-words';

/** The longest an alias may wait before it works itself out again. */
const MAX_DEBOUNCE_MS = 5000;

/** What it does while something it follows does not answer. */
const POLICIES: Readonly<
  Record<AliasFallbackPolicy, { readonly label: Message; readonly note: Message }>
> = {
  unavailable: {
    label: defineMessage('aliasEditor.silent.unavailable', 'Unavailable'),
    note: defineMessage(
      'aliasEditor.silent.unavailableNote',
      'The alias has no value until it answers again.',
    ),
  },
  ignore_missing: {
    label: defineMessage('aliasEditor.silent.skip', 'Skip it'),
    note: defineMessage('aliasEditor.silent.skipNote', 'The value is worked out from the others.'),
  },
  last_known: {
    label: defineMessage('aliasEditor.silent.last', 'Last value'),
    note: defineMessage(
      'aliasEditor.silent.lastNote',
      'The last value stays until it answers again.',
    ),
  },
};

/** The glyph of what an action acts on. */
const TARGET_ICONS = { entity: 'box', scene: 'clapperboard', automation: 'zap' } as const;

/**
 * Renders the fields.
 *
 * @returns Details' body.
 */
export function AliasDetails() {
  const { t } = useTranslation();
  const { detail, canWrite, house } = useAliasScope();
  const { alias, usedBy, inputs, targets } = detail;
  const draft = useAlias((state) => state.draft);
  const edit = useAlias((state) => state.edit);
  const type = typeOf(alias.behavesAs);
  const users = usedByCount(usedBy);
  const silent = t('aliasEditor.silent.title', 'If a device stops answering');
  const wait = t('aliasEditor.details.wait', 'Wait before updating');

  /**
   * Changes the alias's own fields.
   *
   * @param change - What changes.
   * @param field - The field typed in, which joins the steps of one word.
   */
  const set = (change: Partial<AliasDraft>, field?: string): void => {
    edit((current) => ({ ...current, ...change }), field === undefined ? {} : { coalesce: field });
  };

  return (
    <>
      <fieldset disabled={!canWrite} className="contents">
        <CanvasPanelSection look="plain">
          <NameIconField
            value={draft.name}
            maxLength={120}
            icon={draft.icon}
            fallback={uiIcon(type.icon)}
            onChange={(name) => {
              set({ name }, 'name');
            }}
            onIconChange={(icon) => {
              set({ icon: icon.id });
            }}
          />
          {alias.device.isVirtual ? (
            <RoomPicker
              by="key"
              label={t('aliasEditor.details.room', 'Room')}
              none={t('sceneEditor.details.noArea', 'None')}
              canPickHouse
              canPickFloors
              disabled={!canWrite}
              value={draft.area}
              onChange={(area) => {
                set({ area });
              }}
            />
          ) : null}
        </CanvasPanelSection>
        <CanvasPanelSection look="plain">
          <Card radius="inner" className="overflow-hidden">
            <PanelRow
              size="panel"
              title={t('aliasEditor.details.type', 'Type')}
              note={t('aliasEditor.details.typeNote', 'Decided when it is created')}
              control={<span className="text-ui text-foreground-muted">{typeLabel(type)}</span>}
            />
            <PanelRow
              size="panel"
              title={t('library.aliases.device', 'Device')}
              {...(alias.device.isShared
                ? { note: t('aliasEditor.details.shared', 'The one all aliases share') }
                : {})}
              control={
                alias.device.isVirtual ? (
                  <span className="truncate text-ui text-foreground-muted">
                    {alias.device.isShared
                      ? t('library.aliases.aliasesDevice', 'Aliases')
                      : alias.device.name}
                  </span>
                ) : (
                  <Link
                    to={devicePath(alias.device.id)}
                    className="truncate text-ui text-foreground hover:text-primary"
                  >
                    {alias.device.name}
                  </Link>
                )
              }
            />
            {alias.device.isVirtual || alias.area === null ? null : (
              <PanelRow
                size="panel"
                title={t('aliasEditor.details.room', 'Room')}
                note={t('aliasEditor.details.roomNote', 'Its device’s')}
                control={
                  <span className="truncate text-ui text-foreground-muted">{alias.area.name}</span>
                }
              />
            )}
            <PanelRow
              size="panel"
              title={<span className="font-mono text-ui-sm break-all">{alias.entityId}</span>}
              control={
                <IconButton
                  label={t('aliasEditor.menu.copyId', 'Copy ID')}
                  size="small"
                  onClick={() => {
                    sayCopied(alias.entityId, t);
                  }}
                >
                  <AppIcon id="copy" size={14} />
                </IconButton>
              }
            />
          </Card>
        </CanvasPanelSection>
        <CanvasPanelSection
          look="plain"
          title={silent}
          note={text(POLICIES[draft.ifOneStops].note)}
        >
          <Segmented
            label={silent}
            size="compact"
            isFilled
            options={ALIAS_FALLBACK_POLICIES.map((policy) => ({
              value: policy,
              label: text(POLICIES[policy].label),
            }))}
            value={draft.ifOneStops}
            onChange={(ifOneStops) => {
              set({ ifOneStops });
            }}
          />
        </CanvasPanelSection>
        <CanvasPanelSection look="plain">
          <Card radius="inner" className="overflow-hidden">
            <PanelRow
              size="panel"
              title={wait}
              note={t('aliasEditor.details.waitNote', 'Calms values that jump')}
              control={
                <Stepper
                  size="field"
                  isLabelHidden
                  label={wait}
                  min={0}
                  max={MAX_DEBOUNCE_MS}
                  step={100}
                  value={draft.debounceMs}
                  format={(ms) => `${String(ms)} ms`}
                  onChange={(debounceMs) => {
                    set({ debounceMs }, 'wait');
                  }}
                />
              }
            />
          </Card>
        </CanvasPanelSection>
      </fieldset>
      <CanvasPanelSection
        look="plain"
        title={t('library.aliasPage.usedBy', 'Used by')}
        aside={users === 0 ? undefined : String(users)}
      >
        {users === 0 ? (
          <Card radius="inner">
            <p className="px-3.5 py-3 text-ui text-foreground-subtle">
              {t('aliasEditor.details.unused', 'Nothing uses it yet')}
            </p>
          </Card>
        ) : (
          <Card radius="inner" className="overflow-hidden">
            <UsedByRows usedBy={usedBy} />
          </Card>
        )}
      </CanvasPanelSection>
      {inputs.length === 0 ? null : (
        <CanvasPanelSection
          look="plain"
          title={t('aliasEditor.details.reads', 'Reads')}
          aside={String(inputs.length)}
        >
          <Card radius="inner" className="overflow-hidden">
            {inputs.map((input) => (
              <PanelRow
                key={input.entityId}
                size="panel"
                icon={
                  <AppIcon
                    id={
                      input.isPresent
                        ? domainIcon(house.entityOf(input.entityId)?.domain ?? '')
                        : 'triangle-alert'
                    }
                  />
                }
                title={input.isPresent ? input.name : input.entityId}
                note={
                  input.isPresent
                    ? (input.areaName ?? undefined)
                    : t('aliasEditor.issue.gone', 'Not in this house')
                }
              />
            ))}
          </Card>
        </CanvasPanelSection>
      )}
      {targets.length === 0 ? null : (
        <CanvasPanelSection
          look="plain"
          title={t('aliasEditor.details.commands', 'Its actions command')}
          aside={String(targets.length)}
        >
          <Card radius="inner" className="overflow-hidden">
            {targets.map((target) => (
              <PanelRow
                key={`${target.kind}:${target.id}`}
                size="panel"
                icon={
                  <AppIcon id={target.isPresent ? TARGET_ICONS[target.kind] : 'triangle-alert'} />
                }
                title={target.isPresent ? target.name : target.id}
                {...(target.isPresent
                  ? {}
                  : { note: t('aliasEditor.issue.gone', 'Not in this house') })}
              />
            ))}
          </Card>
        </CanvasPanelSection>
      )}
      <p className="px-4.5 pb-4.5 text-caption text-foreground-subtle">
        {t('aliasEditor.details.created', 'Created {{when}}', {
          when: absoluteTime(alias.createdAt),
        })}
      </p>
    </>
  );
}
