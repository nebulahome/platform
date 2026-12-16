/**
 * The fields of a connection, as the Add device wizard and the change of a connection ask them
 * (ROOT PLAN_INTEGRATIONS_V2.md §5.6, D26).
 *
 * - The address (`use: host`) is a combobox: the vendor's devices heard on this connection and not
 *   added yet open under it, newest first, and picking one fills the fields from what was heard.
 * - A field the account can fill (`fromAccount`) offers "Type it" or "From my <account>"; taken
 *   from the account, the hub fills it and nothing is typed here.
 * - A latitude and a longitude (a weather place) offer the house's own location first, when the
 *   house has one, or another one typed.
 * - Everything else is the house form.
 */
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type {
  ConnectionView,
  DiscoveredDevice,
  IntegrationVendorView,
  SetupField,
  SetupGroup,
} from '@nebulahome/contracts';
import { AppIcon, ChoiceCard, FieldShell, Segmented } from '@nebulahome/ui';

import { relativeTime } from '@/lib/format-time';
import { signalled } from '@/lib/signalled';
import { fetchDiscovered, LIBRARY_QUERY_KEYS } from '@/library/api';
import type { DraftValue, SetupDraft } from '@/library/setup-values';
import { translatedFields } from '@/library/standard-field-words';
import { Combobox, type ComboboxOption } from '@/routes/library/add-device/combobox';
import { DEVICE_GLYPH, DeviceIcon, useCatalogueIcons } from '@/routes/library/device-icon';
import { SetupForm } from '@/routes/library/setup-form';
import { useAreas } from '@/routes/library/use-areas';

/** What the fields need. */
export type ConnectionFieldsProps = {
  readonly vendor: IntegrationVendorView;
  readonly connection: ConnectionView;

  /** What is typed, by field key. */
  readonly draft: SetupDraft;

  /** What is wrong, by field key. */
  readonly errors: Readonly<Record<string, string>>;

  /**
   * Called when a field changes.
   *
   * @param key - The field.
   * @param value - What it now holds.
   */
  readonly onChange: (key: string, value: DraftValue) => void;

  /** The fields taken from an account, field key to account id. */
  readonly fromAccount: Readonly<Record<string, string>>;

  /**
   * Called when a field is switched between typed and taken from an account. Absent where it can
   * only be typed - a change of connection - and the switch is then not offered.
   *
   * @param key - The field.
   * @param accountId - The account it is taken from, or null to type it.
   */
  readonly onFromAccountChange?: (key: string, accountId: string | null) => void;

  /** Secrets the device already has, which a blank leaves as they are: a change of connection. */
  readonly kept?: readonly string[];

  /** Whether the address suggests the devices heard on the network: adding, not changing. */
  readonly hasSuggestions?: boolean;
};

/**
 * Whether a candidate's model or address starts with, or contains, what is typed.
 *
 * @param candidate - The device heard.
 * @param typed - What is typed.
 * @returns Whether it is still suggested.
 */
const isSuggested = (candidate: DiscoveredDevice, typed: string): boolean => {
  const query = typed.trim().toLowerCase();

  return (
    query === '' ||
    candidate.address.toLowerCase().startsWith(query) ||
    (candidate.model ?? candidate.name ?? '').toLowerCase().includes(query)
  );
};

/**
 * Renders the fields.
 *
 * @param props - See {@link ConnectionFieldsProps}.
 * @returns The fields.
 */
export function ConnectionFields(props: ConnectionFieldsProps) {
  const { t } = useTranslation();
  const { vendor, connection, draft, errors, onChange, fromAccount, onFromAccountChange } = props;
  const hasSuggestions = props.hasSuggestions ?? false;
  const fields = useMemo(() => translatedFields(connection.fields), [connection.fields]);
  const host = fields.find((field) => field.use === 'host' && field.type === 'text');
  const accounts = vendor.accounts.filter((account) => account.status === 'connected');
  const accountName = vendor.account?.name ?? t('library.addDevice.account', 'account');
  const latitude = fields.find((field) => field.use === 'latitude');
  const longitude = fields.find((field) => field.use === 'longitude');
  const { areas } = useAreas();
  const house = areas.find((area) => area.kind === 'house');
  const housePosition =
    latitude === undefined ||
    longitude === undefined ||
    house?.latitude == null ||
    house.longitude == null
      ? null
      : { latitude: house.latitude, longitude: house.longitude, name: house.name };
  // Null until one of the two is picked: a place that already has coordinates is where they say,
  // and one being added starts at the house.
  const [pickedElsewhere, setElsewhere] = useState<boolean | null>(null);
  const [startsAt] = useState(() => ({
    latitude: String(latitude === undefined ? '' : (draft[latitude.key] ?? '')),
    longitude: String(longitude === undefined ? '' : (draft[longitude.key] ?? '')),
  }));
  const isElsewhere =
    pickedElsewhere ??
    ((startsAt.latitude !== '' || startsAt.longitude !== '') &&
      (startsAt.latitude !== String(housePosition?.latitude) ||
        startsAt.longitude !== String(housePosition?.longitude)));
  const isAtHouse = housePosition !== null && !isElsewhere;

  // The house's location arrives with the areas: it fills the two fields while it is the one picked.
  useEffect(() => {
    if (isAtHouse && latitude !== undefined && longitude !== undefined) {
      onChange(latitude.key, String(housePosition.latitude));
      onChange(longitude.key, String(housePosition.longitude));
    }
    // `onChange` is the caller's setter of the draft.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- see above
  }, [isAtHouse, housePosition?.latitude, housePosition?.longitude]);

  const discovered = useQuery({
    queryKey: LIBRARY_QUERY_KEYS.discovered,
    queryFn: signalled(fetchDiscovered),
    enabled: hasSuggestions && host !== undefined,
  });
  const heard = useMemo(
    () =>
      (discovered.data ?? [])
        .filter(
          (candidate) =>
            candidate.vendorId === vendor.id &&
            candidate.connectionId === connection.id &&
            candidate.origin === 'listen' &&
            !candidate.isDismissed &&
            candidate.movedFrom === null,
        )
        .sort((a, b) => b.lastSeenAt.getTime() - a.lastSeenAt.getTime()),
    [discovered.data, vendor.id, connection.id],
  );
  const icons = useCatalogueIcons(vendor.drivers.map((driver) => driver.defaultIcon ?? null));

  const typedHost = host === undefined ? '' : String(draft[host.key] ?? '');
  const suggested = heard.filter((candidate) => isSuggested(candidate, typedHost));
  const options: ComboboxOption[] = suggested.map((candidate) => {
    const icon = vendor.drivers.find((driver) => driver.id === candidate.kind)?.defaultIcon;

    return {
      id: candidate.id,
      label: candidate.model ?? candidate.name ?? candidate.address,
      detail: t('library.addDevice.heardAt', '{{address}} · heard {{when}}', {
        address: candidate.address,
        when: relativeTime(candidate.lastSeenAt),
      }),
      lead: (
        <DeviceIcon
          icon={icons.get(icon ?? '')}
          fallback={icon === undefined ? DEVICE_GLYPH : undefined}
          size={15}
        />
      ),
    };
  });

  /**
   * Fills the fields from a device heard on the network.
   *
   * @param option - The suggestion picked.
   */
  const pick = (option: ComboboxOption): void => {
    const candidate = heard.find((each) => each.id === option.id);

    if (candidate === undefined || host === undefined) {
      return;
    }

    onChange(host.key, candidate.address);

    for (const field of fields) {
      const heardValue = candidate.transportConfig[field.key];

      if (
        field.key !== host.key &&
        (typeof heardValue === 'string' || typeof heardValue === 'boolean')
      ) {
        onChange(field.key, heardValue);
      } else if (field.key !== host.key && typeof heardValue === 'number') {
        onChange(field.key, String(heardValue));
      }
    }
  };

  // The account fills a field taken from it: the form asks only the rest.
  const rest: SetupGroup = {
    constants: {},
    fields: fields.filter(
      (field) =>
        field !== host &&
        fromAccount[field.key] === undefined &&
        !(isAtHouse && (field === latitude || field === longitude)),
    ),
  };
  const fillable =
    accounts.length === 0 || onFromAccountChange === undefined
      ? []
      : fields.filter((field) => field.fromAccount === true);

  return (
    <div className="flex flex-col gap-4">
      {host === undefined ? null : (
        <Combobox
          label={host.label}
          value={typedHost}
          onChange={(value) => {
            onChange(host.key, value);
          }}
          options={hasSuggestions ? options : []}
          onPick={pick}
          listTitle={t('library.addDevice.foundOnYourNetwork', 'Found on your network')}
          listCount={
            typedHost.trim() === ''
              ? t('library.addDevice.notAddedYet', '{{total}} not added yet', {
                  total: heard.length,
                })
              : t('library.addDevice.someOf', '{{shown}} of {{total}}', {
                  shown: suggested.length,
                  total: heard.length,
                })
          }
          listHint={t(
            'library.addDevice.typeToFilter',
            'Type to filter, or pick one to fill the address.',
          )}
          placeholder={t('library.addDevice.addressPlaceholder', 'IP address or name')}
          hint={host.help}
          error={errors[host.key]}
          required={host.isRequired}
          isMono
        />
      )}

      {housePosition === null ? null : (
        <div role="radiogroup" className="flex flex-col gap-2">
          <ChoiceCard
            isChosen={isAtHouse}
            onSelect={() => {
              setElsewhere(false);
            }}
          >
            <span className="flex size-8 shrink-0 items-center justify-center rounded-field border border-border text-foreground-muted">
              <AppIcon id="house" size={15} />
            </span>
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="text-ui font-medium text-foreground">
                {t('library.addDevice.housesLocation', 'The house’s location')}
              </span>
              <span className="truncate text-ui-sm text-foreground-muted">
                {t(
                  'library.addDevice.houseAt',
                  '{{house}} · {{latitude}}, {{longitude}} · set in Settings',
                  {
                    house: housePosition.name,
                    latitude: housePosition.latitude.toFixed(4),
                    longitude: housePosition.longitude.toFixed(4),
                  },
                )}
              </span>
            </span>
          </ChoiceCard>
          <ChoiceCard
            isChosen={!isAtHouse}
            onSelect={() => {
              setElsewhere(true);
            }}
          >
            <span className="flex size-8 shrink-0 items-center justify-center rounded-field border border-border text-foreground-muted">
              <AppIcon id="map-pin" size={15} />
            </span>
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="text-ui font-medium text-foreground">
                {t('library.addDevice.anotherLocation', 'Another location')}
              </span>
              <span className="text-ui-sm text-foreground-muted">
                {t('library.addDevice.typeItsCoordinates', 'Type its coordinates.')}
              </span>
            </span>
          </ChoiceCard>
        </div>
      )}

      {fillable.map((field: SetupField) => (
        <FieldShell key={field.key} label={field.label}>
          {() => (
            <Segmented
              label={field.label}
              options={[
                { value: '', label: t('library.addDevice.typeIt', 'Type it') },
                {
                  value: accounts[0]?.id ?? '',
                  label: t('library.addDevice.fromMyAccount', 'From my {{account}}', {
                    account: accountName,
                  }),
                },
              ]}
              value={fromAccount[field.key] ?? ''}
              onChange={(value) => {
                onFromAccountChange?.(field.key, value === '' ? null : value);
              }}
              isFilled
            />
          )}
        </FieldShell>
      ))}

      {rest.fields.length === 0 ? null : (
        <SetupForm
          group={rest}
          draft={draft}
          errors={errors}
          kept={props.kept ?? []}
          onChange={onChange}
        />
      )}
    </div>
  );
}
