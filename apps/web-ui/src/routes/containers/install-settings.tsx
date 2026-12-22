/**
 * How a container is run, as the form it is installed from: its name and tag, the ports it
 * publishes, the folders it keeps, its variables, its devices, its network. What the image declares
 * is filled in and the owner's to change; until it has been read, those parts wait.
 */
import { useEffect, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import {
  INSTALL_NETWORKS,
  RESTART_POLICIES,
  type InstallNetwork,
  type RestartPolicy,
} from '@nebulahome/contracts';
import { Segmented, Section, SelectField, Switch, TextField } from '@nebulahome/ui';

import type { InstallDraft, VolumeKind } from '@/containers/install-form';
import { defineMessage, text, withLabels, type Message } from '@/i18n/messages';
import { RowsField } from '@/routes/containers/rows-field';

/** How the networks read. */
const NETWORK_LABELS: Readonly<Record<InstallNetwork, Message | string>> = {
  platform: 'NebulaHome',
  host: defineMessage('containers.installContainerDialog.host', 'Host'),
  bridge: defineMessage('containers.installContainerDialog.bridge', 'Bridge'),
};

/** How the restart policies read. */
const RESTART_LABELS: Readonly<Record<RestartPolicy, Message>> = {
  no: defineMessage('containers.installContainerDialog.never', 'Never'),
  always: defineMessage('containers.installContainerDialog.always', 'Always'),
  'unless-stopped': defineMessage(
    'containers.installContainerDialog.unlessStopped',
    'Unless stopped',
  ),
  'on-failure': defineMessage('containers.installContainerDialog.whenItFails', 'When it fails'),
};

/** How the kinds of folder read. */
const VOLUME_KINDS: readonly { readonly value: VolumeKind; readonly label: Message }[] = [
  {
    value: 'data',
    label: defineMessage('containers.installContainerDialog.nebulahomeData', 'NebulaHome data'),
  },
  {
    value: 'volume',
    label: defineMessage('containers.installContainerDialog.dockerVolume', 'Docker volume'),
  },
  {
    value: 'bind',
    label: defineMessage('containers.installContainerDialog.machineFolder', 'Machine folder'),
  },
];

/** How the protocols read. */
const PROTOCOLS = [
  { value: 'tcp', label: 'TCP' },
  { value: 'udp', label: 'UDP' },
] as const;

/** How many devices a container may be handed. */
const MAX_DEVICES = 8;

/** What the form needs. */
export type InstallSettingsProps = {
  readonly draft: InstallDraft;

  /** What is wrong, by the field's path: `name`, `ports.0.host`. */
  readonly errors: Readonly<Record<string, string>>;

  /** The tags the registry lists. */
  readonly tags: readonly string[];

  /** Said in place of the ports, the folders and the variables while the image is being read. */
  readonly pending: ReactNode;

  /** Changes some of it. */
  readonly onEdit: (change: Partial<InstallDraft>) => void;

  /** Installs it: Enter in a field. */
  readonly onSubmit: () => void;
};

/**
 * Renders the form.
 *
 * @param props - See {@link InstallSettingsProps}.
 * @returns The form.
 */
export function InstallSettings(props: InstallSettingsProps) {
  const { t } = useTranslation();
  const { draft, errors, tags, pending, onEdit, onSubmit } = props;
  const form = useRef<HTMLFormElement>(null);
  const isHost = draft.network === 'host';
  const name = t('containers.installContainerDialog.name', 'Name');
  const onTheMachine = t('containers.installContainerDialog.onTheMachine', 'On the machine');
  const inTheContainer = t('containers.installContainerDialog.inTheContainer', 'In the container');
  const readOnly = t('containers.installContainerDialog.readOnly', 'Read only');

  // The button is beside the form, which scrolls: without this what is wrong could be out of sight.
  useEffect(() => {
    if (Object.keys(errors).length > 0) {
      form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    }
  }, [errors]);

  return (
    <form
      ref={form}
      className="flex flex-col gap-7"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      {/* Enter in a field installs it; the button to press is beside the form. */}
      <button type="submit" hidden />

      <Section title={t('containers.installContainerDialog.general', 'General')}>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField
            label={name}
            value={draft.name}
            error={errors['name']}
            className="font-mono"
            onChange={(event) => {
              onEdit({ name: event.target.value });
            }}
          />
          <SelectField
            label={t('containers.installContainerDialog.tag', 'Tag')}
            options={[...new Set([draft.tag, ...tags])].map((tag) => ({ value: tag, label: tag }))}
            value={draft.tag}
            error={errors['tag']}
            onChange={(tag) => {
              onEdit({ tag });
            }}
          />
          <SelectField
            label={t('containers.installContainerDialog.restart', 'Restart')}
            options={RESTART_POLICIES.map((policy) => ({
              value: policy,
              label: text(RESTART_LABELS[policy]),
            }))}
            value={draft.restartPolicy}
            onChange={(chosen) => {
              onEdit({
                restartPolicy:
                  RESTART_POLICIES.find((policy) => policy === chosen) ?? 'unless-stopped',
              });
            }}
          />
        </div>
      </Section>

      {pending ?? (
        <>
          {isHost ? (
            <Section
              title={t('containers.installContainerDialog.ports', 'Ports')}
              note={t(
                'containers.installContainerDialog.onTheMachineS',
                "On the machine's own network: every port it opens is the machine's.",
              )}
            >
              {null}
            </Section>
          ) : (
            <RowsField
              title={t('containers.installContainerDialog.ports', 'Ports')}
              note={
                draft.ports.length === 0
                  ? t(
                      'containers.installContainerDialog.nonePublishedOnlyOther',
                      'None published: only other containers reach it.',
                    )
                  : t(
                      'containers.installContainerDialog.publishedOnTheMachine',
                      'Published on the machine, as the image declares them.',
                    )
              }
              rows={draft.ports}
              blank={(key) => ({ key, host: '', container: '', protocol: 'tcp' as const })}
              addLabel={t('containers.installContainerDialog.addPort', 'Add port')}
              removeLabel={t('containers.installContainerDialog.removeThePort', 'Remove the port')}
              columns="grid-cols-[minmax(0,1fr)_minmax(0,1fr)_6rem]"
              onChange={(ports) => {
                onEdit({ ports });
              }}
            >
              {(port, index, change) => (
                <>
                  <TextField
                    label={onTheMachine}
                    isLabelHidden={index > 0}
                    inputMode="numeric"
                    size="compact"
                    value={port.host}
                    error={errors[`ports.${String(index)}.host`]}
                    onChange={(event) => {
                      change({ host: event.target.value });
                    }}
                  />
                  <TextField
                    label={inTheContainer}
                    isLabelHidden={index > 0}
                    inputMode="numeric"
                    size="compact"
                    value={port.container}
                    error={errors[`ports.${String(index)}.container`]}
                    onChange={(event) => {
                      change({ container: event.target.value });
                    }}
                  />
                  <SelectField
                    label={t('containers.installContainerDialog.protocol', 'Protocol')}
                    isLabelHidden={index > 0}
                    size="compact"
                    options={PROTOCOLS}
                    value={port.protocol}
                    onChange={(protocol) => {
                      change({ protocol: protocol === 'udp' ? 'udp' : 'tcp' });
                    }}
                  />
                </>
              )}
            </RowsField>
          )}

          <RowsField
            title={t('containers.installContainerDialog.storage', 'Storage')}
            note={
              draft.volumes.length === 0
                ? t(
                    'containers.installContainerDialog.nothingKeptWhatIt',
                    'Nothing kept: what it writes goes when the container does.',
                  )
                : t(
                    'containers.installContainerDialog.folderInNebulahomeS',
                    "A folder in NebulaHome's data is backed up with the rest.",
                  )
            }
            rows={draft.volumes}
            blank={(key) => ({
              key,
              kind: 'data' as const,
              source: '',
              target: '',
              isReadOnly: false,
            })}
            addLabel={t('containers.installContainerDialog.addFolder', 'Add folder')}
            removeLabel={t(
              'containers.installContainerDialog.removeTheFolder',
              'Remove the folder',
            )}
            columns="grid-cols-2 sm:grid-cols-[10.5rem_minmax(0,1fr)_minmax(0,1fr)_4.25rem]"
            onChange={(volumes) => {
              onEdit({ volumes });
            }}
          >
            {(volume, index, change) => (
              <>
                <SelectField
                  label={t('containers.installContainerDialog.keptIn', 'Kept in')}
                  isLabelHidden={index > 0}
                  size="compact"
                  options={withLabels(VOLUME_KINDS)}
                  value={volume.kind}
                  onChange={(kind) => {
                    change({
                      kind: VOLUME_KINDS.find((option) => option.value === kind)?.value ?? 'data',
                    });
                  }}
                />
                <TextField
                  label={
                    volume.kind === 'bind'
                      ? t('containers.installContainerDialog.machinePath', 'Machine path')
                      : name
                  }
                  isLabelHidden={index > 0}
                  size="compact"
                  className="font-mono"
                  placeholder={
                    volume.kind === 'bind'
                      ? t('containers.installContainerDialog.mntMedia', '/mnt/media')
                      : t('containers.installContainerDialog.config', 'config')
                  }
                  value={volume.source}
                  error={errors[`volumes.${String(index)}.source`]}
                  onChange={(event) => {
                    change({ source: event.target.value });
                  }}
                />
                <TextField
                  label={inTheContainer}
                  isLabelHidden={index > 0}
                  size="compact"
                  className="font-mono"
                  placeholder={t('containers.installContainerDialog.config2', '/config')}
                  value={volume.target}
                  error={errors[`volumes.${String(index)}.target`]}
                  onChange={(event) => {
                    change({ target: event.target.value });
                  }}
                />
                <span className="flex flex-col gap-2 pb-1">
                  {index > 0 ? null : (
                    <span
                      aria-hidden="true"
                      className="text-caption font-medium whitespace-nowrap text-foreground-muted"
                    >
                      {readOnly}
                    </span>
                  )}
                  <Switch
                    label={readOnly}
                    isOn={volume.isReadOnly}
                    onChange={(isReadOnly) => {
                      change({ isReadOnly });
                    }}
                  />
                </span>
              </>
            )}
          </RowsField>

          <RowsField
            title={t('containers.installContainerDialog.environment', 'Environment')}
            note={
              draft.env.length === 0
                ? t('containers.installContainerDialog.noVariableIsSet', 'No variable is set.')
                : undefined
            }
            rows={draft.env}
            blank={(key) => ({ key, name: '', value: '' })}
            addLabel={t('containers.installContainerDialog.addVariable', 'Add variable')}
            removeLabel={t(
              'containers.installContainerDialog.removeTheVariable',
              'Remove the variable',
            )}
            columns="grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]"
            onChange={(env) => {
              onEdit({ env });
            }}
          >
            {(entry, index, change) => (
              <>
                <TextField
                  label={name}
                  isLabelHidden={index > 0}
                  size="compact"
                  className="font-mono"
                  value={entry.name}
                  error={errors[`env.${String(index)}.name`]}
                  onChange={(event) => {
                    change({ name: event.target.value });
                  }}
                />
                <TextField
                  label={t('containers.installContainerDialog.value', 'Value')}
                  isLabelHidden={index > 0}
                  size="compact"
                  className="font-mono"
                  value={entry.value}
                  onChange={(event) => {
                    change({ value: event.target.value });
                  }}
                />
              </>
            )}
          </RowsField>
        </>
      )}

      <RowsField
        title={t('containers.installContainerDialog.devices', 'Devices')}
        note={
          draft.devices.length === 0
            ? t(
                'containers.installContainerDialog.noneHandedOverA',
                'None handed over: a USB stick or a radio of the machine, such as /dev/ttyUSB0.',
              )
            : t(
                'containers.installContainerDialog.handedToTheContainer',
                'Handed to the container as they are.',
              )
        }
        rows={draft.devices}
        blank={(key) => ({ key, host: '', container: '' })}
        addLabel={t('containers.installContainerDialog.addDevice', 'Add device')}
        removeLabel={t('containers.installContainerDialog.removeTheDevice', 'Remove the device')}
        max={MAX_DEVICES}
        columns="grid-cols-2"
        onChange={(devices) => {
          onEdit({ devices });
        }}
      >
        {(device, index, change) => (
          <>
            <TextField
              label={onTheMachine}
              isLabelHidden={index > 0}
              size="compact"
              className="font-mono"
              placeholder={t('containers.installContainerDialog.devTtyusb0', '/dev/ttyUSB0')}
              value={device.host}
              error={errors[`devices.${String(index)}.host`]}
              onChange={(event) => {
                change({ host: event.target.value });
              }}
            />
            <TextField
              label={inTheContainer}
              isLabelHidden={index > 0}
              size="compact"
              className="font-mono"
              placeholder={t('containers.installContainerDialog.samePath', 'The same path')}
              value={device.container}
              error={errors[`devices.${String(index)}.container`]}
              onChange={(event) => {
                change({ container: event.target.value });
              }}
            />
          </>
        )}
      </RowsField>

      <Section
        title={t('containers.installContainerDialog.network', 'Network')}
        note={
          draft.network === 'platform'
            ? t(
                'containers.installContainerDialog.besideNebulahomeAndThe',
                'Beside NebulaHome and the containers integrations run: they reach it by its name.',
              )
            : isHost
              ? t(
                  'containers.installContainerDialog.onTheMachineS',
                  "On the machine's own network: every port it opens is the machine's.",
                )
              : t(
                  'containers.installContainerDialog.dockerSOwnNetwork',
                  "Docker's own network: only the ports published reach it.",
                )
        }
      >
        <Segmented
          label={t('containers.installContainerDialog.network', 'Network')}
          size="compact"
          className="self-start"
          options={INSTALL_NETWORKS.map((network) => {
            const label = NETWORK_LABELS[network];

            return { value: network, label: typeof label === 'string' ? label : text(label) };
          })}
          value={draft.network}
          onChange={(network) => {
            onEdit({ network });
          }}
        />
      </Section>
    </form>
  );
}
