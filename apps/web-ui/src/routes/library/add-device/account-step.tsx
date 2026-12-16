/**
 * The Account step of the Add device wizard (ROOT PLAN_INTEGRATIONS_V2.md D29): a cloud connection
 * always asks it, and so does a connection that needs an account or can use one (an API key, a
 * cloud login used for push). The person picks an account already signed in, or signs in to
 * another one right here: the sign-in is the same pairing flow as the account dialog's.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { IntegrationVendorView } from '@nebulahome/contracts';
import { AppIcon, ChoiceCard, ChoiceCards, FormMessage, IconWell } from '@nebulahome/ui';

import { beginAccountSignIn } from '@/library/api';
import { initialDraft, toValues, type SetupDraft } from '@/library/setup-values';
import {
  ContinueButton,
  StepFooter,
  StepHead,
  type StepHeadProps,
} from '@/routes/library/add-device/wizard-parts';
import { PairingSteps } from '@/routes/library/pairing/pairing-steps';
import { usePairing } from '@/routes/library/pairing/use-pairing';
import { SetupForm } from '@/routes/library/setup-form';

/**
 * What is picked: an account's id, `new` for a new sign-in, or `none` for an optional account left
 * out (account ids are never either word).
 */
type AccountPick = string;

/** What the step needs. */
export type AccountStepProps = {
  readonly vendor: IntegrationVendorView;

  /** Whether the device can do without an account: "Without an account" is offered. */
  readonly isOptional: boolean;

  /** The stepper and the step's title. */
  readonly head: StepHeadProps;

  /** The dialog's footer. */
  readonly footer: HTMLElement | null;

  /** Goes back; no Back when absent. */
  readonly onBack?: () => void;

  /**
   * Moves on with the account picked, or none.
   *
   * @param accountId - The account, or null when none is used.
   */
  readonly onContinue: (accountId: string | null) => void;
};

/**
 * Renders the step.
 *
 * @param props - See {@link AccountStepProps}.
 * @returns The step.
 */
export function AccountStep(props: AccountStepProps) {
  const { t } = useTranslation();
  const { vendor, isOptional, onContinue } = props;
  const account = vendor.account;
  const fields = account?.fields ?? { constants: {}, fields: [] };
  const signedIn = vendor.accounts.filter((each) => each.status === 'connected');
  const [pick, setPick] = useState<AccountPick>(() => signedIn[0]?.id ?? 'new');
  const [draft, setDraft] = useState<SetupDraft>(() => initialDraft(fields));
  const [formErrors, setFormErrors] = useState<Readonly<Record<string, string>>>({});
  const pairing = usePairing({
    /**
     * Moves on once the flow is connected.
     *
     * @param result - What it ended in.
     */
    onConnected: (result) => {
      if (result.type === 'account') {
        onContinue(result.account.id);
      }
    },
  });
  const { stage } = pairing;
  const isSigningIn = pick === 'new' && stage.kind !== 'idle' && stage.kind !== 'failed';

  /** Moves on, signing in first when a new account is picked. */
  const next = (): void => {
    if (pick === 'none') {
      onContinue(null);
    } else if (pick !== 'new') {
      onContinue(pick);
    } else if (stage.kind === 'ask') {
      pairing.answer();
    } else {
      const reading = toValues(fields, draft, 'complete');

      setFormErrors(reading.errors);

      if (Object.keys(reading.errors).length === 0) {
        pairing.begin(async () => beginAccountSignIn(vendor.id, reading.values));
      }
    }
  };

  // What went wrong last time is not said while it is tried again (`problem` is cleared by itself).
  const failure =
    stage.kind === 'failed' &&
    !pairing.isBusy &&
    (stage.field === undefined || !(stage.field in draft))
      ? stage.message
      : pairing.problem;

  return (
    <>
      <StepHead {...props.head} />

      {isSigningIn ? null : (
        <fieldset disabled={pairing.isBusy} className="contents">
          <ChoiceCards label={props.head.title}>
            {signedIn.map((each) => (
              <ChoiceCard
                key={each.id}
                isChosen={pick === each.id}
                onSelect={() => {
                  setPick(each.id);
                }}
              >
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="truncate text-ui font-medium text-foreground">{each.label}</span>
                  <span className="text-ui-sm text-foreground-muted">
                    {t('library.addDevice.signedIn', 'Signed in')}
                  </span>
                </span>
              </ChoiceCard>
            ))}
            <ChoiceCard
              isChosen={pick === 'new'}
              onSelect={() => {
                setPick('new');
              }}
              extra={
                pick === 'new' ? (
                  <div className="flex flex-col gap-4 px-4 pt-1 pb-4">
                    <SetupForm
                      group={fields}
                      draft={draft}
                      errors={{ ...pairing.errors, ...formErrors }}
                      kept={[]}
                      onChange={(key, value) => {
                        setDraft((current) => ({ ...current, [key]: value }));
                      }}
                    />
                  </div>
                ) : undefined
              }
            >
              <IconWell size={32}>
                <AppIcon id="plus" size={15} />
              </IconWell>
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="text-ui font-medium text-foreground">
                  {signedIn.length === 0
                    ? t('library.addDevice.signInToYour', 'Sign in to your {{account}}', {
                        account: account?.name ?? t('library.addDevice.account', 'account'),
                      })
                    : t('library.addDevice.signInToAnother', 'Sign in to another account')}
                </span>
                {account?.help === undefined ? null : (
                  <span className="text-ui-sm text-foreground-muted">{account.help}</span>
                )}
              </span>
            </ChoiceCard>
            {isOptional ? (
              <ChoiceCard
                isChosen={pick === 'none'}
                onSelect={() => {
                  setPick('none');
                }}
              >
                <span className="flex flex-col gap-0.5">
                  <span className="text-ui font-medium text-foreground">
                    {t('library.addDevice.withoutAnAccount', 'Without an account')}
                  </span>
                  <span className="text-ui-sm text-foreground-muted">
                    {t(
                      'library.addDevice.withoutAnAccountNote',
                      'The device works on its own; an account adds what only the cloud knows.',
                    )}
                  </span>
                </span>
              </ChoiceCard>
            ) : null}
          </ChoiceCards>
        </fieldset>
      )}

      <PairingSteps pairing={pairing} />
      {failure === null ? null : <FormMessage>{failure}</FormMessage>}

      <StepFooter
        host={props.footer}
        onBack={
          isSigningIn || pairing.isBusy
            ? () => {
                pairing.reset();
              }
            : props.onBack
        }
      >
        {stage.kind === 'link' ? null : (
          <ContinueButton
            onClick={next}
            isBusy={pairing.isBusy && pairing.busyAction === null}
            disabled={pairing.isBusy}
            {...(pick === 'new' && stage.kind !== 'ask'
              ? { label: t('library.addDevice.signIn', 'Sign in') }
              : {})}
          />
        )}
      </StepFooter>
    </>
  );
}
