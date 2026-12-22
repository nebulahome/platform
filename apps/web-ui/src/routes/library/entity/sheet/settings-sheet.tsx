/**
 * The entity dialog's settings: a sheet that rises over the controls, as the Nebula canvas draws
 * it - the icon and the name, what it is shown as and the way it is read when it has those, the
 * unit and decimals of a number, the tags, whether it is enabled, its address and its device. An entity has no room of its own: it
 * is where its device is.
 *
 * The fields are the platform's own: the name with the icon picker, the tags with their colours.
 * What is saved is the difference from what was opened - a rename alone sends a name - so the
 * audit trail says what changed, and a sheet saved untouched asks the server for nothing. Someone
 * who may look but not change sees the fields read-only and no Save; a reading linked across two
 * ways can be unlinked from here, by whoever may change its device.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  displayUnitsOf,
  integrationIdSchema,
  numericReadingOf,
  shownAsOptions,
  type EntityUpdate,
  type EntityView,
  type IconView,
  type ShownAs,
} from '@nebulahome/contracts';
import { AppIcon, Button, CopyButton, Segmented, SelectField, Switch } from '@nebulahome/ui';

import { capabilityStateOf } from '@/library/entity-control';
import { entityKindOf } from '@/library/entity-kind';
import { formatReading, houseUnits, type ReadingEntity } from '@/library/reading-format';
import { timeCapabilityOf } from '@/library/time-values';
import { CalendarMark } from '@/routes/calendar/model-token';
import { useCalendars } from '@/routes/calendar/use-calendars';
import { DecimalsField } from '@/routes/library/decimals-field';
import { useCatalogueIcons } from '@/routes/library/device-icon';
import { useEntityWays } from '@/routes/library/entity/entity-ways';
import { RaisedHead } from '@/routes/library/entity/sheet/parts/sheet-parts';
import { NameIconField } from '@/routes/library/name-icon-field';
import { TagField } from '@/routes/library/tag-field';

/** What a save asks for. */
export type SheetSettingsChange = {
  /** What the entity endpoint takes today: name, icon, tags, shown as, transport; null for none. */
  readonly update: EntityUpdate | null;

  /** Whether it is enabled; undefined when it did not change. Not saved by the API yet. */
  readonly isEnabled?: boolean;
};

/** What the sheet needs. */
export type SettingsSheetProps = {
  /** The entity. */
  readonly entity: EntityView;

  /** The name of its device, for the link at the foot; null for an entity without one. */
  readonly deviceName: string | null;

  /** Called with what changed when Save is pressed. */
  readonly onSave: (change: SheetSettingsChange) => void;

  /** Called when the sheet is put away, saved or not. */
  readonly onClose: () => void;

  /** Called when the device's row is pressed. */
  readonly onOpenDevice?: () => void;

  /** Whether the person may change anything; false shows the settings read-only. */
  readonly canEdit?: boolean;

  /** Whether the person may make a tag from the field. */
  readonly canCreateTags?: boolean;

  /** Called when Unlink is pressed, for a linked reading; without it there is no Unlink. */
  readonly onUnlink?: () => void;
};

/**
 * The key a kind is chosen by in the field.
 *
 * @param kind - A domain and a class.
 * @param kind.domain - The domain.
 * @param kind.deviceClass - The class.
 * @returns `light:` or `binary_sensor:presence`.
 */
export function kindKey(kind: {
  readonly domain: string;
  readonly deviceClass: string | null;
}): string {
  return `${kind.domain}:${kind.deviceClass ?? ''}`;
}

/**
 * What an entity is shown as, as the field holds it.
 *
 * @param entity - The entity.
 * @returns Its kind's key, or empty when it is shown as its integration says.
 */
export function shownKeyOf(entity: EntityView): string {
  return entity.original === null ? '' : kindKey(entity);
}

/**
 * Works out what a save should send: only what differs from what was opened.
 *
 * @param opened - The entity as it was opened.
 * @param name - The name as typed.
 * @param icon - The icon as picked.
 * @param tagIds - The tags as they now stand.
 * @param transport - The way read first, as chosen; null to follow the device.
 * @param shown - What it is shown as, from the field: a kind's key, empty for as it is.
 * @param choices - The kinds it may be shown as, by key.
 * @returns The change, or null when there is none.
 */
export function diffOf(
  opened: EntityView,
  name: string,
  icon: string | null,
  tagIds: readonly string[],
  transport: string | null,
  shown = shownKeyOf(opened),
  choices: ReadonlyMap<string, ShownAs> = new Map(),
): EntityUpdate | null {
  const trimmed = name.trim();
  const sameTags =
    tagIds.length === opened.tagIds.length && tagIds.every((id, at) => id === opened.tagIds[at]);
  const change = {
    ...(trimmed === opened.name ? {} : { name: trimmed }),
    ...(icon === opened.icon ? {} : { icon }),
    ...(sameTags ? {} : { tagIds: [...tagIds] }),
    ...(opened.linked == null || transport === opened.linked.transport
      ? {}
      : { transport: transport === null ? null : integrationIdSchema.parse(transport) }),
    ...(shown === shownKeyOf(opened) ? {} : { shownAs: choices.get(shown) ?? null }),
  };

  return Object.keys(change).length === 0 ? null : change;
}

/**
 * Renders the sheet's head, fields and foot.
 *
 * @param props - See {@link SettingsSheetProps}.
 * @returns The sheet's content.
 */
export function SettingsSheet(props: SettingsSheetProps) {
  const { t } = useTranslation();
  const { entity, deviceName, onSave, onClose, onOpenDevice, onUnlink } = props;
  const canEdit = props.canEdit ?? true;
  const ways = useEntityWays(entity);

  const [name, setName] = useState(entity.name);
  const [icon, setIcon] = useState<string | null>(entity.icon);
  const [tagIds, setTagIds] = useState<readonly string[]>(entity.tagIds);
  const [transport, setTransport] = useState<string | null>(entity.linked?.transport ?? null);
  const [isEnabled, setIsEnabled] = useState(entity.isEnabled);
  const [calendarId, setCalendarId] = useState<string | null>(entity.calendarId ?? null);
  const calendars = useCalendars();
  const shownCalendars = (calendars.data ?? []).filter((calendar) => calendar.kind !== 'holidays');
  const calendarIcons = useCatalogueIcons(shownCalendars.map((calendar) => calendar.icon));

  // What it may be shown as, besides what its integration says: never an alias.
  const original = entity.original ?? { domain: entity.domain, deviceClass: entity.deviceClass };
  const choices = new Map(
    (entity.entityId.startsWith('alias.')
      ? []
      : shownAsOptions(
          original,
          entity.capabilities.map((each) => each.capability),
        )
    ).map((kind) => [kindKey(kind), kind] as const),
  );
  const [shown, setShown] = useState(shownKeyOf(entity));

  // How its number is written. An alias's decimals are on its own page.
  const [displayUnit, setDisplayUnit] = useState(entity.displayUnit ?? null);
  const [displayDecimals, setDisplayDecimals] = useState(entity.displayDecimals ?? null);
  const isNumeric = entity.capabilities.some((each) => each.capability === 'sensor_numeric');
  const isAlias = entity.entityId.startsWith('alias.');
  const deviceClass = (choices.get(shown) ?? original).deviceClass;
  const units = isNumeric
    ? displayUnitsOf(deviceClass, entity.unitOfMeasurement, houseUnits().system)
    : [];
  const number = isNumeric ? numericReadingOf(capabilityStateOf(entity, undefined)) : undefined;

  /**
   * The reading as a choice would write it, with the other choice as it now stands.
   *
   * @param choice - The unit or the decimals to try.
   * @returns The reading, or undefined before the first one.
   */
  const preview = (choice: Pick<ReadingEntity, 'displayUnit' | 'displayDecimals'>) =>
    number === undefined
      ? undefined
      : formatReading(number, {
          ...entity,
          deviceClass,
          displayUnit,
          displayDecimals,
          ...choice,
        });
  const asDeclared = t('entity.sheet.settings.asDeclared', 'As its integration says');
  // Its decimals were said of its unit: in another, they are the usual ones.
  const declared = entity.declaredDisplay;
  const hasDeclaredDecimals =
    declared?.decimals !== undefined &&
    (declared.unit === undefined || declared.unit === preview({ displayDecimals: null })?.unit);

  /** Hands what changed over, and puts the sheet away. */
  const save = (): void => {
    const update = diffOf(entity, name, icon, tagIds, transport, shown, choices);

    // Show in calendar, the unit and the decimals travel with the rest of the entity's change.
    const more: EntityUpdate = {
      ...(calendarId === (entity.calendarId ?? null) ? {} : { calendarId }),
      ...(displayUnit === (entity.displayUnit ?? null) ? {} : { displayUnit }),
      ...(displayDecimals === (entity.displayDecimals ?? null) ? {} : { displayDecimals }),
    };

    onSave({
      update: Object.keys(more).length === 0 ? update : { ...update, ...more },
      ...(isEnabled === entity.isEnabled ? {} : { isEnabled }),
    });
    onClose();
  };

  return (
    <>
      <RaisedHead
        title={t('entity.sheet.settings.title', 'Settings')}
        sub={entity.name}
        closeLabel={t('entity.sheet.settings.close', 'Close settings')}
        onClose={onClose}
      />

      {/* The fields and the facts each rise in turn: the read-only fieldset sits between. */}
      <div className="entity-stagger-deep flex min-h-0 grow flex-col gap-4.5 overflow-auto px-5 pt-1 pb-5">
        <fieldset disabled={!canEdit} className="flex min-w-0 flex-col gap-4.5">
          <NameIconField
            label={t('entity.sheet.settings.iconAndName', 'Icon and name')}
            value={name}
            onChange={setName}
            icon={icon}
            fallback={entityKindOf({ ...entity, ...(choices.get(shown) ?? original) }).icon}
            onIconChange={(view: IconView) => {
              setIcon(view.id);
            }}
            required
          />

          {choices.size === 0 ? null : (
            <SelectField
              label={t('entity.entitySettingsDialog.shownAs', 'Shown as')}
              options={[
                {
                  value: '',
                  label: t(
                    'entity.entitySettingsDialog.asItIs',
                    '{{kind}}, as its integration says',
                    {
                      kind: entityKindOf({ ...entity, ...original }).label,
                    },
                  ),
                },
                ...[...choices].map(([value, kind]) => ({
                  value,
                  label: entityKindOf({ ...entity, ...kind }).label,
                })),
              ]}
              value={shown}
              onChange={(value) => {
                setShown(value);
                setIcon(null);
                // Another kind may be read in other units.
                setDisplayUnit(null);
              }}
            />
          )}

          {ways === null ? null : (
            <div className="flex flex-col gap-2">
              <span aria-hidden="true" className="text-caption font-medium text-foreground-muted">
                {t('entity.entitySettingsDialog.transport', 'Transport')}
              </span>
              <Segmented
                label={t('entity.entitySettingsDialog.transport', 'Transport')}
                options={[
                  {
                    value: '',
                    label: t('entity.entitySettingsDialog.fromTheDevice', 'From the device'),
                  },
                  ...ways.sources.map((each) => ({
                    value: each.source.deviceId,
                    label: each.name,
                  })),
                ]}
                value={transport ?? ''}
                onChange={(value) => {
                  setTransport(value === '' ? null : value);
                }}
                isFilled
              />
            </div>
          )}

          {units.length === 0 ? null : (
            <SelectField
              label={t('entity.sheet.settings.unit', 'Unit')}
              options={[
                {
                  value: '',
                  label: t('entity.sheet.settings.auto', 'Auto'),
                  note:
                    entity.declaredDisplay?.unit === undefined
                      ? t('entity.sheet.settings.unitAutoNote', 'The closest to the value')
                      : asDeclared,
                  meta: preview({ displayUnit: null })?.text ?? '',
                },
                ...units.map((unit) => ({
                  value: unit,
                  label: unit,
                  meta: preview({ displayUnit: unit })?.figure ?? '',
                })),
              ]}
              value={displayUnit !== null && units.includes(displayUnit) ? displayUnit : ''}
              onChange={(value) => {
                setDisplayUnit(value === '' ? null : value);
              }}
            />
          )}

          {!isNumeric || isAlias ? null : (
            <DecimalsField
              label={t('entity.sheet.settings.decimals', 'Decimals')}
              autoLabel={t('entity.sheet.settings.auto', 'Auto')}
              autoNote={
                hasDeclaredDecimals
                  ? asDeclared
                  : t('entity.sheet.settings.decimalsAutoNote', 'The usual ones for this reading')
              }
              value={displayDecimals}
              onChange={setDisplayDecimals}
              preview={(decimals) => preview({ displayDecimals: decimals })?.figure}
            />
          )}

          <TagField
            label={t('entity.sheet.settings.tags', 'Tags')}
            value={tagIds}
            onChange={setTagIds}
            counts="entities"
            disabled={!canEdit}
            canCreate={canEdit && (props.canCreateTags ?? true)}
          />

          <div className="flex flex-col rounded-inner border border-border bg-well">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5 px-4 py-3.5">
              <div className="flex min-w-0 flex-[1_1_200px] flex-col gap-0.75">
                <span className="text-ui">{t('entity.sheet.settings.enabled', 'Enabled')}</span>
                <span className="text-caption text-foreground-subtle">
                  {isEnabled
                    ? t(
                        'entity.sheet.settings.enabledHint',
                        'Shows up when you pick entities, and its states are recorded.',
                      )
                    : t(
                        'entity.sheet.settings.disabledHint',
                        'Hidden when you pick entities, and its states are no longer recorded.',
                      )}
                </span>
              </div>
              <Switch
                label={t('entity.sheet.settings.enabled', 'Enabled')}
                isOn={isEnabled}
                onChange={setIsEnabled}
              />
            </div>
            {timeCapabilityOf(entity) === null ? null : (
              <div className="flex flex-col gap-3 border-t border-border px-4 py-3.5">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
                  <div className="flex min-w-0 flex-[1_1_200px] flex-col gap-0.75">
                    <span className="text-ui">
                      {t('entity.sheet.settings.showInCalendar', 'Show in calendar')}
                    </span>
                    <span className="text-caption text-foreground-subtle">
                      {t(
                        'entity.sheet.settings.showInCalendarHint',
                        'The value becomes an event to look at, not to edit.',
                      )}
                    </span>
                  </div>
                  <Switch
                    label={t('entity.sheet.settings.showInCalendar', 'Show in calendar')}
                    isOn={calendarId !== null}
                    // No calendar to put it in: none is read yet, or none may be. It can be taken out.
                    disabled={calendarId === null && shownCalendars.length === 0}
                    onChange={(isOn) => {
                      setCalendarId(
                        isOn
                          ? (shownCalendars.find((calendar) => calendar.kind === 'house')?.id ??
                              shownCalendars[0]?.id ??
                              null)
                          : null,
                      );
                    }}
                  />
                </div>
                {calendarId === null ? null : (
                  <SelectField
                    label={t('entity.sheet.settings.calendar', 'Calendar')}
                    isLabelHidden
                    options={shownCalendars.map((calendar) => ({
                      value: calendar.id,
                      label: calendar.name,
                      leading: (
                        <CalendarMark
                          name={calendar.name}
                          color={calendar.color}
                          icon={calendarIcons.get(calendar.icon ?? '')}
                          isPerson={calendar.kind === 'personal'}
                        />
                      ),
                    }))}
                    value={calendarId}
                    onChange={setCalendarId}
                  />
                )}
              </div>
            )}
          </div>
        </fieldset>

        <div className="flex flex-col">
          <div className="flex items-center justify-between gap-3 border-b border-border py-1.5">
            <span className="shrink-0 text-ui-sm whitespace-nowrap text-foreground-subtle">
              {t('entity.sheet.settings.entityId', 'Entity id')}
            </span>
            <span className="flex min-w-0 items-center gap-1">
              <span
                title={entity.entityId}
                className="truncate font-mono text-mono-caption text-foreground select-text"
              >
                {entity.entityId}
              </span>
              <CopyButton value={entity.entityId} isCompact className="-mr-1.5" />
            </span>
          </div>
          {deviceName === null ? null : (
            <button
              type="button"
              onClick={onOpenDevice}
              className="flex cursor-pointer items-center justify-between gap-3 py-3 text-left"
            >
              <span className="text-ui-sm text-foreground-subtle">
                {t('entity.sheet.settings.device', 'Device')}
              </span>
              <span className="inline-flex items-center gap-1.5 text-ui-sm text-foreground">
                {deviceName}
                <AppIcon id="chevron-right" size={14} className="text-foreground-subtle" />
              </span>
            </button>
          )}
          {onUnlink === undefined || ways === null ? null : (
            <button
              type="button"
              onClick={onUnlink}
              className="flex cursor-pointer items-center justify-between gap-3 border-t border-border py-3 text-left text-danger"
            >
              <span className="text-ui-sm">{t('entity.sheet.settings.unlink', 'Unlink…')}</span>
              <AppIcon id="unlink-2" size={15} />
            </button>
          )}
        </div>
      </div>

      <div className="flex justify-end gap-2 border-t border-border px-5 py-3.5">
        <Button variant="ghost" onClick={onClose}>
          {t('common.cancel', 'Cancel')}
        </Button>
        {canEdit ? <Button onClick={save}>{t('common.save', 'Save')}</Button> : null}
      </div>
    </>
  );
}
