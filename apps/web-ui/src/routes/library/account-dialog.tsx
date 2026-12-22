/**
 * Signing in to a vendor's account, one step at a time.
 *
 * The cloud decides how signing in goes, so this is a conversation rather than a form: the
 * vendor's own fields first (`account.json`), then whatever the hub answers - a question, such as
 * the code the cloud just emailed; a page of the cloud's to approve on, which is asked about
 * again on its own until it is; or the account, connected. A failure says why, under the field it
 * blames when it blames one, and the form keeps what was typed so only that is corrected.
 *
 * The flow itself lives in the hub, under the id each step carries (a pairing flow, ROOT
 * PLAN_INTEGRATIONS_V2.md §5.7); shutting the dialog midway cancels it, and nothing typed here is
 * kept in the browser once it shuts.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { IntegrationAccountView, IntegrationVendorView } from '@nebulahome/contracts';
import { AppIcon, Button, FormMessage, Modal, ModalActions } from '@nebulahome/ui';

import { beginAccountSignIn } from '@/library/api';
import { initialDraft, toValues, type DraftValue, type SetupDraft } from '@/library/setup-values';
import { PairingSteps } from '@/routes/library/pairing/pairing-steps';
import { usePairing } from '@/routes/library/pairing/use-pairing';
import { SetupForm } from '@/routes/library/setup-form';
import { VendorLogo } from '@/routes/library/vendor-logo';

/** What the dialog needs. */
export type AccountDialogProps = {
  /** The vendor, with its account; the dialog is shut while it is null. */
  readonly vendor: IntegrationVendorView | null;

  /** The account signed in to again, whose name the form starts from; absent for a new one. */
  readonly again?: IntegrationAccountView;

  /** Called to shut it. */
  readonly onClose: () => void;

  /** Called once the account is connected. */
  readonly onConnected: (account: IntegrationAccountView) => void;
};

/**
 * Renders the dialog.
 *
 * Mounted fresh each time it opens - the page gives it a key - so it starts at the form.
 *
 * @param props - See {@link AccountDialogProps}.
 * @returns The dialog.
 */
export function AccountDialog(props: AccountDialogProps) {
  const { t } = useTranslation();

  const { vendor, again, onClose, onConnected } = props;
  const account = vendor?.account ?? null;
  const fields = account?.fields ?? { constants: {}, fields: [] };
  const vendorId = vendor?.id ?? '';

  const pairing = usePairing({
    /**
     * Moves on once the flow is connected.
     *
     * @param result - What it ended in.
     */
    onConnected: (result) => {
      // A sign-in ends in its account; no other result comes of an account's flow.
      if (result.type === 'account') {
        onConnected(result.account);
      }
    },
  });
  const { stage } = pairing;
  const [draft, setDraft] = useState<SetupDraft>(() => ({
    ...initialDraft(fields),
    ...(again === undefined || account === null ? {} : { [account.identity]: again.label }),
  }));
  const [formErrors, setFormErrors] = useState<Readonly<Record<string, string>>>({});
  // The form, which still holds what was typed: after a failure only what is wrong is corrected.
  const isForm = stage.kind === 'idle' || stage.kind === 'failed';
  const blamed =
    stage.kind === 'failed' &&
    stage.field !== undefined &&
    fields.fields.some((field) => field.key === stage.field);
  // What went wrong last time is not said while it is tried again.
  const problem = pairing.isBusy
    ? null
    : stage.kind === 'failed' && !blamed
      ? stage.message
      : isForm
        ? pairing.problem
        : null;

  /** Reads what is on screen and sends it, when nothing is wrong. */
  const submit = (): void => {
    if (stage.kind === 'ask') {
      pairing.answer();

      return;
    }

    const reading = toValues(fields, draft, 'complete');

    setFormErrors(reading.errors);

    if (Object.keys(reading.errors).length === 0) {
      pairing.begin(async () => beginAccountSignIn(vendorId, reading.values));
    }
  };

  /**
   * Changes one field of the form.
   *
   * @param key - The field.
   * @param value - What it now holds.
   */
  const change = (key: string, value: DraftValue): void => {
    setDraft((current) => ({ ...current, [key]: value }));
  };

  /** Shuts the dialog, cancelling a flow still waiting so the hub forgets what it holds. */
  const close = (): void => {
    pairing.reset();
    onClose();
  };

  const name = account?.name ?? 'account';

  return (
    <Modal
      isOpen={vendor !== null}
      onClose={close}
      layout="card"
      size="form"
      isSheetOnPhone
      lead={vendor === null ? undefined : <VendorLogo vendor={vendor} size={40} />}
      title={
        again === undefined
          ? t('library.accountDialog.signInToYour', 'Sign in to your {{name}}', { name })
          : t('library.accountDialog.signInToLabel', 'Sign in to {{label}} again', {
              label: again.label,
            })
      }
      footer={
        stage.kind === 'connected' ? (
          <ModalActions>
            <Button onClick={onClose}>{t('common.done', 'Done')}</Button>
          </ModalActions>
        ) : (
          <ModalActions
            start={
              <Button variant="ghost" onClick={close}>
                {t('common.cancel', 'Cancel')}
              </Button>
            }
          >
            {stage.kind === 'link' ? null : (
              <Button
                isBusy={pairing.isBusy && pairing.busyAction === null}
                disabled={pairing.isBusy}
                onClick={submit}
              >
                {stage.kind === 'ask'
                  ? t('common.confirm', 'Confirm')
                  : t('library.accountDialog.signIn', 'Sign in')}
              </Button>
            )}
          </ModalActions>
        )
      }
    >
      <div className="flex flex-col gap-4">
        {isForm && account?.help !== undefined ? (
          <p className="text-ui text-foreground-muted">{account.help}</p>
        ) : null}
        {isForm ? (
          <fieldset disabled={pairing.isBusy} className="contents">
            <SetupForm
              group={fields}
              draft={draft}
              errors={{ ...pairing.errors, ...formErrors }}
              kept={[]}
              onChange={change}
            />
          </fieldset>
        ) : null}

        <PairingSteps pairing={pairing} />

        {stage.kind === 'connected' && stage.result.type === 'account' ? (
          <p role="status" className="flex items-center gap-2.5 text-ui text-foreground">
            <AppIcon id="check" size={16} className="text-success" />
            {t(
              'library.accountDialog.signedInAsLabel',
              'Signed in as {{label}}. The devices on it are added in a moment.',
              { label: stage.result.account.label },
            )}
          </p>
        ) : null}

        {problem === null ? null : <FormMessage>{problem}</FormMessage>}
      </div>
    </Modal>
  );
}
