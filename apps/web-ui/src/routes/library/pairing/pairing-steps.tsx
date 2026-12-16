/**
 * What a pairing flow shows while the hub leads it (ROOT PLAN_INTEGRATIONS_V2.md §5.7): the
 * question it asks, or what it waits for. The Add device wizard, the change of a connection and
 * the account sign-in all draw their flow with this; what comes before (the caller's form) and
 * after (`connected`, `failed`) is the caller's.
 */
import { useTranslation } from 'react-i18next';

import { AppIcon, Button, FormMessage } from '@nebulahome/ui';

import { InsetList, InsetRow } from '@/routes/library/inset-list';
import type { Pairing } from '@/routes/library/pairing/use-pairing';
import { SetupForm } from '@/routes/library/setup-form';

/** What the steps need. */
export type PairingStepsProps = {
  /** The flow, from `usePairing`. */
  readonly pairing: Pairing;

  /**
   * The address the hub reached, shown ticked above a question or a wait; absent when there is
   * none to show (a cloud sign-in).
   */
  readonly reached?: string;
};

/**
 * One line of the status list: done, waiting or a key the owner must give.
 *
 * @param props - The line.
 * @param props.state - How it stands.
 * @param props.children - What it says.
 * @returns The line.
 */
function StatusLine(props: {
  readonly state: 'done' | 'waiting' | 'needs';
  readonly children: string;
}) {
  return (
    <InsetRow>
      {props.state === 'done' ? (
        <AppIcon id="circle-check" size={16} className="shrink-0 text-success" />
      ) : props.state === 'needs' ? (
        <AppIcon id="key" size={16} className="shrink-0 text-warning" />
      ) : (
        <AppIcon id="loader-circle" size={16} className="shrink-0 animate-spin text-primary" />
      )}
      <span className="text-ui text-foreground">{props.children}</span>
    </InsetRow>
  );
}

/**
 * Draws the flow's question, or what it waits for; nothing at any other stage.
 *
 * @param props - See {@link PairingStepsProps}.
 * @returns The step, or null.
 */
export function PairingSteps(props: PairingStepsProps) {
  const { t } = useTranslation();
  const { pairing, reached } = props;
  const { stage } = pairing;

  if (stage.kind === 'ask') {
    return (
      <div className="flex flex-col gap-4">
        <InsetList>
          {reached === undefined ? null : (
            <StatusLine state="done">
              {t('library.pairing.reachedAddress', 'Reached {{address}}', { address: reached })}
            </StatusLine>
          )}
          <StatusLine state="needs">{stage.message}</StatusLine>
        </InsetList>
        <fieldset disabled={pairing.isBusy} className="contents">
          <SetupForm
            group={stage.group}
            draft={pairing.answers}
            errors={pairing.errors}
            kept={[]}
            onChange={pairing.changeAnswer}
          />
          {stage.actions.length === 0 ? null : (
            <div className="flex flex-wrap gap-2">
              {stage.actions.map((action) => (
                <Button
                  key={action.id}
                  variant="ghost"
                  size="compact"
                  isBusy={pairing.busyAction === action.id}
                  onClick={() => {
                    pairing.act(action.id);
                  }}
                >
                  {action.label}
                </Button>
              ))}
            </div>
          )}
        </fieldset>
        {pairing.problem === null ? null : <FormMessage>{pairing.problem}</FormMessage>}
      </div>
    );
  }

  if (stage.kind === 'link') {
    // Something to press or approve in the house, when there is no page to open and no code.
    const isAtTheDevice = stage.url === undefined && stage.code === undefined;

    return (
      <div className="flex flex-col gap-4">
        {isAtTheDevice ? (
          <div
            aria-hidden="true"
            className="relative flex h-44 items-center justify-center overflow-hidden rounded-inner border border-border bg-canvas"
          >
            <span className="absolute size-36 rounded-full border border-border" />
            <span className="absolute size-24 animate-ping rounded-full border border-primary/40 [animation-duration:2.4s]" />
            <span className="absolute size-16 rounded-full border border-border-strong" />
            <AppIcon id="circle-dot" size={22} className="text-primary" />
          </div>
        ) : null}

        <p className="text-ui leading-relaxed text-foreground">{stage.message}</p>

        {stage.code === undefined ? null : (
          <p className="self-start rounded-field border border-border bg-surface-raised px-3 py-2 font-mono text-title tracking-widest text-foreground">
            {stage.code}
          </p>
        )}

        {stage.url === undefined ? null : (
          <a
            href={stage.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 self-start text-ui text-primary underline-offset-2 hover:underline"
          >
            {t('library.pairing.openThePage', 'Open the page')}
            <AppIcon id="external-link" size={14} />
          </a>
        )}

        <div role="status">
          <InsetList>
            {reached === undefined ? null : (
              <StatusLine state="done">
                {t('library.pairing.reachedAddress', 'Reached {{address}}', { address: reached })}
              </StatusLine>
            )}
            <StatusLine state="waiting">
              {isAtTheDevice
                ? t('library.pairing.waitingForTheDevice', 'Waiting for the device')
                : t('library.pairing.waitingForApproval', 'Waiting for it to be approved')}
            </StatusLine>
          </InsetList>
        </div>
      </div>
    );
  }

  return null;
}
