/**
 * The interface's implementation of the interface contract's components (PACKAGES_DOCS.md 7.1),
 * which `@nebulahome/package-sdk/components` forwards to: the design system's own components, lent
 * to an extension as they are, and the catalogue's icons.
 *
 * {@link COMPONENTS_HOST} is checked against the contract's `ComponentsHost`: each facade's props
 * must be accepted by the component lent for it, so the SDK cannot promise a prop the interface
 * would ignore.
 */
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import type { EntityView } from '@nebulahome/contracts';
import type {
  ComponentsHost,
  DeviceFieldProps,
  EntityFieldProps,
  EntityPickerProps,
  IconProps,
  NameIconFieldProps,
} from '@nebulahome/package-sdk/components';
import type { EntityView as PackageEntityView } from '@nebulahome/package-sdk/ui';
import {
  Badge,
  Button,
  Calendar,
  CardHeading,
  CatalogueIcon,
  Checkbox,
  cn,
  DateField,
  Figure,
  Hint,
  IconButton,
  Modal,
  Panel,
  PanelNote,
  PanelRow,
  ProgressBar,
  RadioGroup,
  Segmented,
  SelectField,
  Slider,
  StatusDot,
  Stepper,
  Switch,
  TagChip,
  TextField,
  Tooltip,
} from '@nebulahome/ui';

import { viewOf } from '@/extensions/sdk-ui';
import { signalled } from '@/lib/signalled';
import { fetchDevices, LIBRARY_QUERY_KEYS } from '@/library/api';
import { useCatalogueIcons } from '@/routes/library/device-icon';
import { EntityField as HouseEntityField } from '@/routes/library/entity-field';
import { EntityPicker as HouseEntityPicker } from '@/routes/library/entity-picker/entity-picker';
import { IconField } from '@/routes/library/icon-field';
import { NameIconField as HouseNameIconField } from '@/routes/library/name-icon-field';

/**
 * What an extension's `domains`, `capabilities` and `accept` let be chosen.
 *
 * @param domains - The domains, or undefined for any.
 * @param capabilities - The capabilities an entity must all have, or undefined for any.
 * @param accept - The extension's own test, or undefined for none.
 * @returns The interface's `accept`, or undefined for every entity.
 */
function acceptOf(
  domains: readonly string[] | undefined,
  capabilities: readonly string[] | undefined,
  accept: ((entity: PackageEntityView) => boolean) | undefined,
): ((entity: EntityView) => boolean) | undefined {
  return domains === undefined && capabilities === undefined && accept === undefined
    ? undefined
    : (entity) =>
        (domains?.includes(entity.domain) ?? true) &&
        (capabilities?.every((name) =>
          entity.capabilities.some((declared) => declared.capability === name),
        ) ??
          true) &&
        (accept?.(viewOf(entity, undefined)) ?? true);
}

/**
 * One entity of the house, from the interface's entity picker.
 *
 * @param props - The SDK's props.
 * @returns The interface's field.
 */
function EntityField(props: EntityFieldProps) {
  const { domains, capabilities, accept, onChange, ...rest } = props;

  return (
    <HouseEntityField
      {...rest}
      accept={acceptOf(domains, capabilities, accept)}
      onChange={(entityId) => {
        onChange(entityId);
      }}
    />
  );
}

/**
 * The interface's entity picker, handing back addresses.
 *
 * @param props - The SDK's props.
 * @returns The interface's picker.
 */
function EntityPicker(props: EntityPickerProps) {
  const { domains, capabilities, accept, onChoose, ...rest } = props;

  return (
    <HouseEntityPicker
      {...rest}
      accept={acceptOf(domains, capabilities, accept)}
      onChoose={(entities) => {
        onChoose(entities.map((entity) => entity.entityId));
      }}
    />
  );
}

/**
 * One device of the house, from those of the vendor, drivers and models asked: a select of their
 * names, as the alias dialog picks an existing device.
 *
 * @param props - The contract's props.
 * @returns The field.
 */
function DeviceField(props: DeviceFieldProps) {
  const { t } = useTranslation();
  const { vendor, drivers, models, isOptional = false, value, ...rest } = props;
  const devices = useQuery({
    queryKey: LIBRARY_QUERY_KEYS.devices,
    queryFn: signalled(fetchDevices),
  });
  const matching = (devices.data ?? []).filter(
    (device) =>
      (vendor === undefined || device.vendorId === vendor) &&
      (drivers?.includes(device.driverId) ?? true) &&
      (models === undefined || (device.model !== null && models.includes(device.model))),
  );

  return (
    <SelectField
      {...rest}
      value={value}
      options={[
        ...(isOptional || value === ''
          ? [{ value: '', label: t('packages.sdkComponents.noDevice', 'No device') }]
          : []),
        ...matching.map((device) => ({ value: device.id, label: device.name })),
      ]}
    />
  );
}

/**
 * The interface's name-and-icon field, handing back the icon's id.
 *
 * @param props - The SDK's props.
 * @returns The interface's field.
 */
function NameIconField(props: NameIconFieldProps) {
  const { onIconChange, ...rest } = props;

  return (
    <HouseNameIconField
      {...rest}
      onIconChange={(icon) => {
        onIconChange(icon.id);
      }}
    />
  );
}

/**
 * A catalogue icon by its id: the drawing the owner gave it, the space it takes while it is read.
 *
 * @param props - Its id, its size, an svg's attributes.
 * @returns The icon.
 */
function Icon(props: IconProps) {
  const { id, size = 20, ...rest } = props;
  const icon = useCatalogueIcons([id]).get(id);

  return (
    <CatalogueIcon
      {...rest}
      node={icon?.node ?? []}
      frame={icon?.frame ?? { x: 0, y: 0, size: 24 }}
      size={size}
    />
  );
}

/** The interface's `@nebulahome/package-sdk/components`, as a package's build reads it. */
export const COMPONENTS_HOST = {
  Button,
  IconButton,
  Icon,
  Badge,
  Panel,
  PanelRow,
  PanelNote,
  CardHeading,
  Figure,
  StatusDot,
  ProgressBar,
  Hint,
  TextField,
  SelectField,
  Switch,
  Segmented,
  Slider,
  Stepper,
  TagChip,
  Modal,
  IconField,
  EntityField,
  EntityPicker,
  DeviceField,
  Checkbox,
  RadioGroup,
  Tooltip,
  Calendar,
  DateField,
  NameIconField,
  cn,
} satisfies ComponentsHost;
