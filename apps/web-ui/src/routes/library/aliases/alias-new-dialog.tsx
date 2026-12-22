/**
 * New alias: what it is made of first - some devices, a value it keeps, or one worked out by a
 * formula or by code - then what it becomes, what it is called and where it is. What the devices
 * suggest is filled in and can be changed; the foot says what the alias would say now.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';

import {
  ALIAS_RULES_BY_KIND,
  ALIAS_SOURCES_BY_KIND,
  ALIAS_TYPE_GROUPS,
  ALIAS_TYPES,
  aliasCodeExpectation,
  aliasExpressionNames,
  aliasExpressionProblem,
  aliasScalarFromState,
  evaluateAliasExpression,
  functionTemplate,
  type AliasBinding,
  type AliasDeviceInput,
  type AliasPartConfig,
  type AliasPartDef,
  type AliasRule,
  type AliasTypeId,
  type EntityView,
} from '@nebulahome/contracts';
import {
  AppIcon,
  Button,
  Card,
  CheckRow,
  FormMessage,
  Modal,
  SearchField,
  Segmented,
  SelectField,
  toast,
  useIsPhone,
  type SelectOption,
} from '@nebulahome/ui';

import { useInstalledPackages } from '@/extensions/use-packages';
import { defineMessage, text, type Message } from '@/i18n/messages';
import { toMessage } from '@/lib/error-message';
import { matchesQuery } from '@/lib/search-text';
import { signalled } from '@/lib/signalled';
import {
  aliasDefs,
  formatPartValue,
  groupLabel,
  typeLabel,
  typeOf,
  uiIcon,
} from '@/library/alias-model';
import {
  canFollow,
  mainPart,
  partsFrom,
  sharedRoom,
  suggestedTypes,
  typeFor,
  type AliasWay,
} from '@/library/alias-new';
import { RULE_LABELS } from '@/library/alias-words';
import { createAlias, fetchAliasDevices, fetchDevices, LIBRARY_QUERY_KEYS } from '@/library/api';
import { readingOf } from '@/library/entity-reading';
import { useLive } from '@/live/live-store';
import { AliasMark } from '@/routes/library/aliases/alias-mark';
import { EntityField } from '@/routes/library/entity-field';
import { EntityFormulaInput } from '@/routes/library/entity-formula-input';
import { useEntityDirectory } from '@/routes/library/entity-picker/use-entity-directory';
import { NameIconField } from '@/routes/library/name-icon-field';
import { RoomPicker } from '@/routes/library/room-picker';
import { countWords, domainIcon, domainLabel } from '@/routes/library/targets/target-words';

/** The virtual devices an alias can go on. */
const ALIAS_DEVICES_KEY = [...LIBRARY_QUERY_KEYS.aliases, 'devices'] as const;

/** What stands for a device still to be made. */
const NEW_DEVICE = 'new';

/** How many devices the list shows before it asks for a search. */
const SHOWN_DEVICES = 60;

/** How tall the lists of types and devices get. */
const LIST_HEIGHT = 340;

/** A formula to show in an empty field: code, never translated. */
const FORMULA_EXAMPLE = 'max(sensor.solar_power - sensor.house_power, 0)';

/**
 * The ways in, in words, and in one word where there is no room for more: a formula and code are
 * one, told apart under it.
 */
const WAY_LABELS: Readonly<
  Record<'devices' | 'stored' | 'worked', { readonly label: Message; readonly short: Message }>
> = {
  devices: {
    label: defineMessage('aliasEditor.new.fromDevices', 'From devices'),
    short: defineMessage('aliasEditor.new.devicesShort', 'Devices'),
  },
  stored: {
    label: defineMessage('library.aliasSources.stored', 'Stored value'),
    short: defineMessage('aliasEditor.new.storedShort', 'Stored'),
  },
  worked: {
    label: defineMessage('aliasEditor.new.workedOut', 'Formula or code'),
    short: defineMessage('library.aliasSources.formula', 'Formula'),
  },
};

/**
 * The device the alias is on: the one all aliases share, one of its own, or one of the house, which
 * then lists it with its own entities.
 *
 * @param props - The choice.
 * @param props.value - The device's id, or `new`; blank for the shared one.
 * @param props.onChange - Called with the new choice.
 * @returns The field.
 */
function DeviceField(props: {
  readonly value: string;
  readonly onChange: (value: string) => void;
}) {
  const { t } = useTranslation();
  const virtual = useQuery({
    queryKey: ALIAS_DEVICES_KEY,
    queryFn: signalled(fetchAliasDevices),
  });
  const devices = useQuery({
    queryKey: LIBRARY_QUERY_KEYS.devices,
    queryFn: signalled(fetchDevices),
  });
  const own = t('aliasEditor.new.ofAliases', 'For aliases');
  const options: SelectOption[] = [
    {
      value: '',
      label: virtual.data?.find((device) => device.isShared)?.name ?? t('nav.aliases', 'Aliases'),
      note: t('aliasEditor.new.shared', 'The one all aliases share'),
      group: own,
      leading: <AppIcon id="layers" size={15} />,
    },
    ...(virtual.data ?? [])
      .filter((device) => !device.isShared)
      .map((device) => ({
        value: device.id,
        label: device.name,
        group: own,
        leading: <AppIcon id="layers" size={15} />,
      })),
    {
      value: NEW_DEVICE,
      label: t('aliasEditor.new.itsOwn', 'A new one'),
      note: t('aliasEditor.new.itsOwnNote', 'With the alias’s name'),
      group: own,
      leading: <AppIcon id="plus" size={15} />,
    },
    ...(devices.data ?? [])
      // The virtual ones are the aliases' own.
      .filter((device) => device.origin !== 'virtual')
      .toSorted((left, right) => left.name.localeCompare(right.name))
      .map((device) => ({
        value: device.id,
        label: device.name,
        group: t('aliasEditor.new.ofTheHouse', 'In the house'),
        leading: <AppIcon id="cpu" size={15} />,
      })),
  ];

  return (
    <SelectField
      label={t('library.aliases.device', 'Device')}
      listMaxHeight={LIST_HEIGHT}
      options={options}
      value={props.value}
      onChange={props.onChange}
    />
  );
}

/** What the dialog needs. */
type NewAliasDialogProps = {
  readonly isOpen: boolean;
  readonly onClose: () => void;

  /** Opens Import instead. */
  readonly onImport: () => void;
};

/**
 * Renders the dialog, with nothing of the last time in it.
 *
 * @param props - See {@link NewAliasDialogProps}.
 * @returns The dialog.
 */
export function NewAliasDialog(props: NewAliasDialogProps) {
  return props.isOpen ? <NewAlias {...props} /> : null;
}

/**
 * What several devices say together now.
 *
 * @param def - The value.
 * @param entities - The devices.
 * @param rule - How they are taken together.
 * @returns The words, or null when only the house can work it out.
 */
function together(
  def: AliasPartDef,
  entities: readonly EntityView[],
  rule: AliasRule,
): string | null {
  const scalars = entities.map((entity) =>
    entity.state === null ? undefined : aliasScalarFromState(entity.state),
  );
  const numbers = scalars.filter((value) => typeof value === 'number');
  const flags = scalars.filter((value) => typeof value === 'boolean');
  const [first] = entities;

  if (def.kind === 'boolean' && flags.length > 0) {
    return formatPartValue(
      def,
      rule === 'all' ? flags.every((flag) => flag) : flags.some((flag) => flag),
    );
  }

  if (def.kind !== 'number' || numbers.length === 0) {
    return null;
  }

  const sum = numbers.reduce((total, number) => total + number, 0);
  const value =
    rule === 'sum'
      ? sum
      : rule === 'min'
        ? Math.min(...numbers)
        : rule === 'max'
          ? Math.max(...numbers)
          : sum / numbers.length;

  return formatPartValue(def, value, {
    deviceClass: first?.deviceClass ?? null,
    unitOfMeasurement: first?.unitOfMeasurement ?? null,
  });
}

/**
 * The dialog, while it is open.
 *
 * @param props - See {@link NewAliasDialogProps}.
 * @returns The dialog.
 */
function NewAlias(props: NewAliasDialogProps) {
  const { onClose, onImport } = props;
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const isPhone = useIsPhone();
  const { packages } = useInstalledPackages();
  const { entities } = useEntityDirectory(false);
  const readings = useLive((state) => state.readings);
  const [way, setWay] = useState<AliasWay>('devices');
  const [chosen, setChosen] = useState<readonly string[]>([]);
  const [picked, setPicked] = useState<AliasTypeId | null>(null);
  const [rule, setRule] = useState<AliasRule | null>(null);
  const [formula, setFormula] = useState('');
  const [named, setNamed] = useState<string | null>(null);
  const [icon, setIcon] = useState<string | null>(null);
  const [placed, setPlaced] = useState<{ readonly area: string | null } | null>(null);
  const [custom, setCustom] = useState('');
  const [picture, setPicture] = useState('');
  const [deviceId, setDeviceId] = useState('');
  const devices = useQuery({
    queryKey: LIBRARY_QUERY_KEYS.devices,
    queryFn: signalled(fetchDevices),
  });
  const members = chosen.flatMap((id) => entities.find((entity) => entity.entityId === id) ?? []);
  const isWorked = way === 'formula' || way === 'code';
  const suggested = suggestedTypes(way, members);
  const typeId = typeFor(picked, suggested);
  const type = typeId === null ? null : typeOf(typeId);
  const customTypes = packages.flatMap((each) =>
    each.entityTypes.map((entityType) => ({
      value: `${each.id}/${entityType.id}`,
      label: `${entityType.name} · ${each.name}`,
      fields: entityType.state,
      packageId: each.id,
      type: entityType.id,
    })),
  );
  const chosenCustom = customTypes.find((each) => each.value === custom);
  const defs = typeId === null ? [] : aliasDefs(typeId, chosenCustom?.fields);
  const main = mainPart(defs);
  const rules =
    main === undefined || members.length < 2 || way !== 'devices'
      ? []
      : ALIAS_RULES_BY_KIND[main.kind];
  const shownRule = rules.find((each) => each === rule) ?? rules[0];
  const [first] = members;
  const name =
    named ??
    (way !== 'devices' || first === undefined
      ? ''
      : members.length === 1
        ? first.name
        : countWords(members.length, first.domain));
  const area = placed === null ? sharedRoom(members) : placed.area;
  // One on a device of the house is in its room.
  const owner = devices.data?.find((each) => each.id === deviceId && each.origin !== 'virtual');
  const canWorkOut =
    main !== undefined &&
    ALIAS_SOURCES_BY_KIND[main.kind].includes(way === 'code' ? 'code' : 'formula');

  /**
   * The setup the alias starts with.
   *
   * @returns Its parts, and its code when it has some.
   */
  const setupOf = (): {
    readonly parts: Record<string, AliasPartConfig>;
    readonly code: string;
  } => {
    const parts = { ...partsFrom(defs, way === 'devices' ? members : [], shownRule) };

    if (typeId === 'image' && picture !== '') {
      const entity = entities.find((each) => each.entityId === picture);

      if (entity !== undefined) {
        parts['picture'] = { from: 'entity', entity: entity.entityId };
      }
    }

    if (main === undefined || !isWorked || !canWorkOut) {
      return { parts, code: '' };
    }

    if (way === 'formula') {
      return { parts: { ...parts, [main.key]: { from: 'formula', formula } }, code: '' };
    }

    const config: AliasPartConfig = { from: 'code', function: main.key };

    return {
      parts: { ...parts, [main.key]: config },
      code: functionTemplate(main.key, aliasCodeExpectation(main, config)),
    };
  };

  /**
   * What the alias would say now.
   *
   * @returns The words, or null while nothing can be said.
   */
  const nowWords = (): string | null => {
    if (main === undefined) {
      return null;
    }

    if (way === 'devices') {
      return first === undefined
        ? null
        : members.length === 1
          ? readingOf(first, readings[first.entityId]).text
          : shownRule === undefined
            ? null
            : together(
                main,
                members.map((entity) => ({
                  ...entity,
                  state: readings[entity.entityId]?.state ?? entity.state,
                })),
                shownRule,
              );
    }

    if (way !== 'formula' || aliasExpressionProblem(formula) !== null) {
      return null;
    }

    const answer = evaluateAliasExpression(
      formula,
      new Map(
        aliasExpressionNames(formula).map((read): [string, AliasBinding] => {
          const entity = entities.find((each) => each.entityId === read);
          const state = readings[read]?.state ?? entity?.state ?? null;

          return [read, state === null ? null : (aliasScalarFromState(state) ?? null)];
        }),
      ),
    );

    return answer.ok ? formatPartValue(main, answer.value) : null;
  };

  const create = useMutation({
    /**
     * Creates the alias.
     *
     * @returns The alias.
     */
    mutationFn: async () => {
      const setup = setupOf();
      const device: AliasDeviceInput =
        deviceId === ''
          ? { kind: 'shared' }
          : deviceId === NEW_DEVICE
            ? { kind: 'new', name: name.trim() }
            : { kind: 'device', deviceId };

      return createAlias({
        name: name.trim(),
        icon,
        area: owner === undefined ? area : null,
        behavesAs: typeId ?? 'sensor',
        customType:
          chosenCustom === undefined
            ? null
            : { packageId: chosenCustom.packageId, type: chosenCustom.type },
        device,
        parts: setup.parts,
        code: setup.code,
        ...(type?.display === undefined || way !== 'devices' || first === undefined
          ? {}
          : {
              display: {
                deviceClass: first.deviceClass,
                unit: type.display === 'numeric' ? first.unitOfMeasurement : null,
                precision: null,
              },
            }),
      });
    },

    /**
     * Opens the new alias, on its code when that is what is left to write.
     *
     * @param view - The alias.
     */
    onSuccess: async (view) => {
      await queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEYS.aliases });
      toast.success({
        title: t('library.aliases.created', '{{name}} created', { name: view.name }),
      });
      onClose();
      await navigate(`/aliases/${view.id}${way === 'code' ? '?tab=code' : ''}`);
    },
  });

  const missing =
    way === 'devices' && members.length === 0
      ? t('aliasEditor.new.chooseDevices', 'Choose what it is made of')
      : typeId === null
        ? t('aliasEditor.new.chooseType', 'Choose what it becomes')
        : isWorked && !canWorkOut
          ? t('aliasEditor.new.cannotWorkOut', 'This cannot be worked out: choose another')
          : way === 'formula' && aliasExpressionProblem(formula) !== null
            ? t('aliasEditor.new.writeFormula', 'Write the formula')
            : typeId === 'custom' && chosenCustom === undefined
              ? t('library.aliases.customNeeded', 'Pick the package type it behaves as')
              : typeId === 'image' && picture === '' && way !== 'devices'
                ? t('library.aliases.pictureNeeded', 'Pick the entity its picture comes from')
                : name.trim() === ''
                  ? t('library.aliases.nameNeeded', 'Give it a name')
                  : null;
  const now = missing === null ? nowWords() : null;
  const typeOptions: SelectOption[] = [
    ...suggested.map((id) => ({ id, group: t('aliasEditor.new.suggested', 'Suggested') })),
    ...ALIAS_TYPE_GROUPS.flatMap((family) =>
      ALIAS_TYPES.filter((each) => each.group === family && !suggested.includes(each.id)).map(
        (each) => ({ id: each.id, group: groupLabel(family) }),
      ),
    ),
  ].map(({ id, group }) => ({
    value: id,
    label: typeLabel(typeOf(id)),
    group,
    leading: <AppIcon id={uiIcon(typeOf(id).icon)} size={15} />,
  }));

  return (
    <Modal
      isOpen
      size="large"
      layout="card"
      lead={<AliasMark />}
      title={t('library.aliases.newAlias', 'New alias')}
      description={t('aliasEditor.new.note', 'One entity of your own, made from what you have.')}
      onClose={onClose}
      footer={
        <>
          <span className="flex min-w-0 items-center gap-2 text-ui text-foreground-muted">
            {create.isError ? (
              <FormMessage tone="danger">{toMessage(create.error)}</FormMessage>
            ) : now === null ? (
              missing
            ) : (
              <span className="truncate">
                {t('aliasEditor.new.now', 'Now it would be')}{' '}
                <b className="font-medium text-foreground">{now}</b>
              </span>
            )}
          </span>
          <span className="flex shrink-0 items-center gap-2">
            <Button variant="bare" onClick={onImport}>
              <AppIcon id="upload" size={15} />
              {t('library.aliases.importFile', 'Import a file')}
            </Button>
            <Button
              isBusy={create.isPending}
              disabled={missing !== null}
              onClick={() => {
                create.mutate();
              }}
            >
              <AppIcon id="check" size={15} />
              {t('library.aliases.create', 'Create')}
            </Button>
          </span>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <Segmented
          label={t('aliasEditor.new.madeOf', 'What it is made of')}
          isFilled
          options={(['devices', 'stored', 'worked'] as const).map((value) => ({
            value,
            label: text(isPhone ? WAY_LABELS[value].short : WAY_LABELS[value].label),
          }))}
          value={isWorked ? 'worked' : way}
          onChange={(next) => {
            setWay(next === 'worked' ? 'formula' : next);
            setPicked(null);
          }}
        />
        {way === 'devices' ? (
          <DeviceList entities={entities} chosen={chosen} onChange={setChosen} />
        ) : way === 'stored' ? (
          <p className="text-ui text-foreground-muted">
            {t(
              'aliasEditor.new.storedNote',
              'It stays as you leave it. You, scenes and automations can change it, and it can start actions when they do.',
            )}
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            <Segmented
              label={t('aliasEditor.new.workedOutBy', 'Worked out by')}
              size="compact"
              className="self-start"
              options={[
                { value: 'formula', label: t('library.aliasSources.formula', 'Formula') },
                { value: 'code', label: t('library.aliasSources.code', 'Code') },
              ]}
              value={way}
              onChange={setWay}
            />
            {way === 'formula' ? (
              <EntityFormulaInput
                label={t('library.aliasSources.formula', 'Formula')}
                value={formula}
                placeholder={FORMULA_EXAMPLE}
                onChange={setFormula}
              />
            ) : (
              <p className="text-ui text-foreground-muted">
                {t(
                  'aliasEditor.new.codeNote',
                  'You get a function that returns a value. The code opens as soon as you create it.',
                )}
              </p>
            )}
          </div>
        )}
        {shownRule === undefined || rules.length < 2 ? null : (
          <div className="flex flex-col gap-1.5">
            <span className="text-ui-sm text-foreground-muted">
              {t('aliasEditor.input.together', 'Together they show')}
            </span>
            <Segmented
              label={t('aliasEditor.input.together', 'Together they show')}
              size="compact"
              isFilled
              options={rules.map((each) => ({ value: each, label: text(RULE_LABELS[each]) }))}
              value={shownRule}
              onChange={setRule}
            />
          </div>
        )}
        <div className="flex flex-col gap-4 border-t border-border pt-5">
          <NameIconField
            value={name}
            maxLength={120}
            onChange={setNamed}
            icon={icon}
            fallback={uiIcon(type?.icon, 'sigma')}
            onIconChange={(next) => {
              setIcon(next.id);
            }}
            required
          />
          <div className="grid items-start gap-3 sm:grid-cols-3">
            <SelectField
              label={t('aliasEditor.new.becomes', 'Becomes')}
              placeholder={t('aliasEditor.new.choose', 'Choose')}
              listMaxHeight={LIST_HEIGHT}
              options={typeOptions}
              value={typeId ?? ''}
              onChange={(value) => {
                setPicked(ALIAS_TYPES.find((each) => each.id === value)?.id ?? null);
              }}
            />
            <RoomPicker
              by="key"
              size="medium"
              label={t('library.aliases.room', 'Room')}
              none={t('sceneEditor.details.noArea', 'None')}
              canPickHouse
              canPickFloors
              disabled={owner !== undefined}
              value={owner === undefined ? area : owner.areaKey}
              onChange={(next) => {
                setPlaced({ area: next });
              }}
            />
            <DeviceField value={deviceId} onChange={setDeviceId} />
          </div>
          {typeId === 'custom' ? (
            <SelectField
              label={t('library.aliases.packageType', 'Package type')}
              placeholder={t('library.aliases.choosePackageType', 'Choose a package type…')}
              options={customTypes.map(({ value, label }) => ({ value, label }))}
              value={custom}
              onChange={setCustom}
            />
          ) : null}
          {typeId === 'image' && way !== 'devices' ? (
            <EntityField
              label={t('library.aliases.pictureFrom', 'Picture from')}
              value={picture}
              onChange={setPicture}
              accept={(entity) => main !== undefined && canFollow(main, entity)}
            />
          ) : null}
        </div>
      </div>
    </Modal>
  );
}

/**
 * The devices of the house to make the alias from, picked in place: a dialog of its own would
 * stand over this one.
 *
 * @param props - The devices.
 * @param props.entities - Every one.
 * @param props.chosen - The ones picked, in the order they were.
 * @param props.onChange - Called with them.
 * @returns The list.
 */
function DeviceList(props: {
  readonly entities: readonly EntityView[];
  readonly chosen: readonly string[];
  readonly onChange: (chosen: readonly string[]) => void;
}) {
  const { entities, chosen, onChange } = props;
  const { t } = useTranslation();
  const readings = useLive((state) => state.readings);
  const [query, setQuery] = useState('');
  const picked = new Set(chosen);
  const found = entities.filter((entity) =>
    matchesQuery(
      [entity.name, entity.entityId, entity.areaName, domainLabel(entity.domain)],
      query,
    ),
  );
  const listed = found.slice(0, SHOWN_DEVICES);
  // A row stays where it is when it is ticked; one the search leaves out is kept over the others.
  const shown = [
    ...entities.filter((entity) => picked.has(entity.entityId) && !listed.includes(entity)),
    ...listed,
  ];

  return (
    <Card radius="inner" className="overflow-hidden">
      <div className="border-b border-border p-2">
        <SearchField
          placeholder={t('aliasEditor.new.search', 'Search your devices')}
          look="box"
          size="medium"
          isAutoFocused
          value={query}
          onChange={setQuery}
        />
      </div>
      <div className="max-h-64 overflow-y-auto">
        {shown.length === 0 ? (
          <p className="px-4 py-6 text-center text-ui text-foreground-subtle">
            {t('aliasEditor.new.nothing', 'Nothing matches. Try fewer words.')}
          </p>
        ) : (
          shown.map((entity) => (
            <CheckRow
              key={entity.entityId}
              state={picked.has(entity.entityId)}
              label={entity.name}
              lead={
                <AppIcon
                  id={domainIcon(entity.domain)}
                  size={16}
                  className="text-foreground-subtle"
                />
              }
              title={entity.name}
              subtitle={entity.areaName ?? entity.entityId}
              trailing={
                <span className="max-w-40 truncate pr-2.5 text-ui-sm text-foreground-muted">
                  {readingOf(entity, readings[entity.entityId]).text}
                </span>
              }
              onToggle={() => {
                onChange(
                  picked.has(entity.entityId)
                    ? chosen.filter((id) => id !== entity.entityId)
                    : [...chosen, entity.entityId],
                );
              }}
            />
          ))
        )}
        {found.length > listed.length ? (
          <p className="border-t border-border px-4 py-2.5 text-caption text-foreground-subtle">
            {t('aliasEditor.new.more', '{{count}} more: search to find them.', {
              count: found.length - listed.length,
            })}
          </p>
        ) : null}
      </div>
    </Card>
  );
}
