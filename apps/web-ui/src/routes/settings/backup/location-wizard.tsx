/**
 * Adding a backup location: Where · Connect · Keep.
 *
 * Where is the kind - a disk or folder of this machine, an SMB share, an NFS export, an FTP server
 * - one a container cannot mount shown but not chosen, with the way round it. Connect is its
 * fields, checked as they are filled in: a location is added only once it was reached, signed in
 * to and written to. Keep is its name, what it keeps, and whether backups go there.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { BackupFrequency, BackupStatusView } from '@nebulahome/contracts';
import {
  AppIcon,
  Button,
  ChoiceCard,
  ChoiceCards,
  FormMessage,
  IconWell,
  Modal,
  ModalActions,
  ModalMark,
  TextField,
  toast,
  type UiIconId,
} from '@nebulahome/ui';

import { BACKUP_QUERY_KEYS, createBackupLocation, scanLocation } from '@/backup/api';
import {
  defaultName,
  formOf,
  targetOf,
  type LocationForm,
  type UserKind,
} from '@/backup/location-form';
import { StepHead } from '@/components/wizard-parts';
import { defineMessage, text, type Message } from '@/i18n/messages';
import { toMessage } from '@/lib/error-message';
import { ConnectionCheck, useConnectionCheck } from '@/routes/settings/backup/connection-check';
import { addressOf, KeepFields, LocationFields } from '@/routes/settings/backup/location-fields';
import { kindName } from '@/routes/settings/backup-text';

/** Each kind, in the order offered, with its icon and what it is. */
const KINDS: readonly {
  readonly kind: UserKind;
  readonly icon: UiIconId;
  readonly title: Message;
  readonly note: Message;
}[] = [
  {
    kind: 'local',
    icon: 'usb',
    title: defineMessage('backup.where.local', 'Disk or folder on this machine'),
    note: defineMessage(
      'backup.where.localNote',
      'A USB disk or a second drive mounted on the host',
    ),
  },
  {
    kind: 'smb',
    icon: 'server',
    title: defineMessage('backup.where.smb', 'Network share (SMB)'),
    note: defineMessage('backup.where.smbNote', 'A NAS or a Windows shared folder'),
  },
  {
    kind: 'nfs',
    icon: 'network',
    title: defineMessage('backup.where.nfs', 'NFS export'),
    note: defineMessage('backup.where.nfsNote', 'A folder a NAS or a Linux server shares over NFS'),
  },
  {
    kind: 'ftp',
    icon: 'globe',
    title: defineMessage('backup.where.ftp', 'FTP server'),
    note: defineMessage(
      'backup.where.ftpNote',
      'Plain or over TLS. It cannot tell how much room is left',
    ),
  },
];

/** What the wizard needs. */
export type LocationWizardProps = {
  readonly isOpen: boolean;
  readonly status: BackupStatusView;
  readonly frequency: BackupFrequency;

  /** The size a backup is expected to have; null before anything is known. */
  readonly each: number | null;
  readonly onClose: () => void;
};

/**
 * Renders the wizard.
 *
 * @param props - See {@link LocationWizardProps}.
 * @returns The dialog.
 */
export function LocationWizard(props: LocationWizardProps) {
  const { t } = useTranslation();
  const { isOpen, status, frequency, each, onClose } = props;
  const queryClient = useQueryClient();
  const [step, setStep] = useState(0);
  const [form, setForm] = useState<LocationForm>(() => formOf(null));
  const [isNameTouched, setNameTouched] = useState(false);
  const check = useConnectionCheck(form, null, step === 1);
  const { mountProblem, nfsProblem } = status.capabilities;

  /**
   * Changes some fields.
   *
   * @param change - The fields.
   */
  const update = useCallback((change: Partial<LocationForm>): void => {
    setForm((current) => ({ ...current, ...change }));
  }, []);

  const add = useMutation({
    /**
     * Adds the location, then reads the backups already there into the catalog.
     *
     * @returns The location.
     */
    mutationFn: async () => {
      const location = await createBackupLocation({
        name: (isNameTouched ? form.name : defaultName(form)).trim(),
        target: targetOf(form),
        isEnabled: form.isEnabled,
        retention: { mode: form.retentionMode, value: form.retentionValue },
      });

      await scanLocation(location.id).catch(() => undefined);

      return location;
    },
    /**
     * Says so, and closes.
     *
     * @param location - The location added.
     * @returns Once the page has read it again.
     */
    onSuccess: async (location) => {
      toast.success({
        title: t('backup.location.added', '{{name}} added', { name: location.name }),
      });
      close();
      await queryClient.invalidateQueries({ queryKey: BACKUP_QUERY_KEYS.locations });
      await queryClient.invalidateQueries({ queryKey: BACKUP_QUERY_KEYS.archives });
    },
  });

  /** Closes, and starts over the next time. */
  function close(): void {
    setStep(0);
    setForm(formOf(null));
    setNameTouched(false);
    add.reset();
    onClose();
  }

  const kind = KINDS.find((each) => each.kind === form.kind) ?? KINDS[0];
  /**
   * Why a kind cannot be mounted here, if it cannot.
   *
   * @param each - The kind.
   * @returns The reason, or null.
   */
  const problemOf = (each: UserKind): string | null =>
    each === 'smb' ? mountProblem : each === 'nfs' ? nfsProblem : null;
  const steps = [
    t('backup.wizard.stepWhere', 'Where'),
    t('backup.wizard.stepConnect', 'Connect'),
    t('backup.wizard.stepKeep', 'Keep'),
  ];
  const result = check.result;
  const there = result?.archiveCount ?? 0;
  // The room its backups take already is theirs to use again, as they are removed.
  const slots =
    result?.freeBytes == null || each === null || each <= 0
      ? null
      : Math.floor(result.freeBytes / each) + there;

  return (
    <Modal
      isOpen={isOpen}
      onClose={close}
      layout="card"
      size="form"
      closesOnBackdrop={false}
      view={String(step)}
      // A phone gets the whole screen, Back and Continue at its foot, as Add device.
      className="max-sm:m-0 max-sm:h-dvh max-sm:max-h-none max-sm:w-full max-sm:max-w-none max-sm:rounded-none max-sm:border-0 max-sm:[&>div]:max-h-none"
      lead={
        <ModalMark tone="primary">
          <AppIcon id={step === 0 ? 'hard-drive' : (kind?.icon ?? 'hard-drive')} size={20} />
        </ModalMark>
      }
      title={t('backup.location.addTitle', 'Add a backup location')}
      description={
        step === 0
          ? t('backup.wizard.sub', 'Every backup is written here too')
          : step === 1
            ? kindName(form.kind)
            : `${kindName(form.kind)} · ${addressOf(form)}`
      }
      footer={
        <ModalActions
          start={
            step === 0 ? (
              <Button variant="ghost" onClick={close}>
                {t('common.cancel', 'Cancel')}
              </Button>
            ) : (
              <Button
                variant="ghost"
                onClick={() => {
                  setStep(step - 1);
                }}
              >
                <AppIcon id="chevron-left" size={15} />
                {t('common.back', 'Back')}
              </Button>
            )
          }
        >
          {step < 2 ? (
            <Button
              disabled={step === 1 && !check.isPassed}
              onClick={() => {
                setStep(step + 1);
              }}
            >
              {t('common.continue', 'Continue')}
              <AppIcon id="arrow-right" size={15} />
            </Button>
          ) : (
            <Button
              isBusy={add.isPending}
              disabled={(isNameTouched ? form.name : defaultName(form)).trim() === ''}
              onClick={() => {
                add.mutate();
              }}
            >
              <AppIcon id="plus" size={15} />
              {t('backup.addLocation', 'Add location')}
            </Button>
          )}
        </ModalActions>
      }
    >
      <div className="flex flex-col gap-5">
        <StepHead
          steps={steps}
          current={step}
          title={steps[step] ?? ''}
          {...(step === 0
            ? {
                description: t(
                  'backup.where.lead',
                  'Where the copies go. Another disk or another machine is what saves them when this one breaks.',
                ),
              }
            : {})}
        />

        {step === 0 ? (
          <div className="flex flex-col gap-3">
            <ChoiceCards label={t('backup.where.title', 'Where')}>
              {KINDS.map((each) => {
                const problem = problemOf(each.kind);

                return (
                  <ChoiceCard
                    key={each.kind}
                    isChosen={form.kind === each.kind}
                    isDisabled={problem !== null}
                    onSelect={() => {
                      // The same one again keeps what was typed for it.
                      if (each.kind !== form.kind) {
                        setForm(formOf(null, each.kind));
                      }
                    }}
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      <IconWell size={36}>
                        <AppIcon id={each.icon} size={18} />
                      </IconWell>
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <span className="text-ui font-medium text-foreground">
                          {text(each.title)}
                        </span>
                        <span className="text-ui-sm text-foreground-muted">
                          {problem === null
                            ? text(each.note)
                            : t('backup.where.cannotMount', 'Cannot be mounted on this machine')}
                        </span>
                      </span>
                    </span>
                  </ChoiceCard>
                );
              })}
            </ChoiceCards>
            {mountProblem === null && nfsProblem === null ? null : (
              <FormMessage tone="muted" icon={<AppIcon id="info" size={14} />}>
                {t(
                  'backup.where.mountWayRound',
                  'The container cannot mount shares: {{problem}}. Mount the share on the host and add it as a folder.',
                  { problem: mountProblem ?? nfsProblem },
                )}
              </FormMessage>
            )}
          </div>
        ) : null}

        {step === 1 ? (
          <div className="flex flex-col gap-4">
            <LocationFields
              form={form}
              onChange={update}
              location={null}
              passwordError={check.passwordError}
            />
            <ConnectionCheck form={form} check={check} each={each} />
          </div>
        ) : null}

        {step === 2 ? (
          <div className="flex flex-col gap-5">
            <TextField
              label={t('backup.location.name', 'Name')}
              size="medium"
              value={isNameTouched ? form.name : defaultName(form)}
              hint={t('backup.keep.nameHint', 'What the Backup page calls it.')}
              onChange={(event) => {
                setNameTouched(true);
                update({ name: event.target.value });
              }}
            />
            <KeepFields
              form={form}
              onChange={update}
              frequency={frequency}
              each={each}
              slots={slots}
              nextRunAt={status.schedule.nextRunAt}
              archiveCount={there}
              removed={
                form.retentionMode === 'count'
                  ? Math.max(0, there + 1 - form.retentionValue)
                  : there === 0
                    ? 0
                    : 'older'
              }
            />
            {add.isError ? <FormMessage>{toMessage(add.error)}</FormMessage> : null}
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
