/**
 * Asking the owner whether to run code nobody reviewed (ROOT PLAN_INTEGRATIONS_V2.md §5.12), when
 * the API refused an install or update with `trust-required`: one question, two ways out, and the
 * same request sent again with `trustPublisher: true` after a yes. The API decides when it is
 * asked; nothing here guesses.
 *
 * An install dialog shows the question as a view of its own; a page that updates something shows it
 * in a dialog ({@link useTrustPrompt}'s `prompt`). The words are the same.
 */
import { useState, type ReactNode } from 'react';

import { AppIcon, ConfirmDialog, ModalMark } from '@nebulahome/ui';

import { translate } from '@/i18n/messages';
import { listed } from '@/lib/install-effects';
import { trustRequiredOf, type TrustRequired } from '@/lib/trust';

/** What is installed or updated, as the question names it. */
export type TrustSubject = {
  readonly kind: 'integration' | 'package';

  /** Its id, which tells it from the packages that go in with it. */
  readonly id: string;
  readonly name: string;

  /** Who publishes it; null when it is not known. */
  readonly publisher: string | null;

  /** Whether it is installed already, so the request updates or reinstalls it. */
  readonly isUpdate: boolean;
};

/** The question, as a dialog says it. */
export type TrustQuestion = {
  readonly title: string;
  readonly description: string;
  readonly body: ReactNode;

  /** The words on the button that goes on. */
  readonly confirmLabel: string;

  /** Goes on: the request is sent again. */
  readonly onConfirm: () => void;

  /** Leaves things as they are. */
  readonly onBack: () => void;
};

/**
 * What is said of the code: whose it is, and that nobody reviewed it.
 *
 * @param subject - What is installed or updated.
 * @param trust - Why the API asks.
 * @returns The first paragraph.
 */
function whoseCode(subject: TrustSubject, trust: TrustRequired): string {
  const others = trust.packages.filter((each) => each.id !== subject.id).map((each) => each.name);

  // It is not the one asked for: something it needs, which goes in with it.
  if (others.length > 0 && !trust.packages.some((each) => each.id === subject.id)) {
    return translate(
      'catalogue.trust.needs',
      'It needs {{names}}, which the Nebula Home team does not publish: nobody has reviewed their code.',
      { names: listed(others) },
    );
  }

  const own = !trust.reasons.includes('code')
    ? translate(
        'catalogue.trust.cards',
        'This release adds cards for the dashboards: code nobody has reviewed, which runs in every browser that shows them.',
      )
    : subject.kind === 'package'
      ? translate(
          'catalogue.trust.package',
          'The Nebula Home team does not publish this package, and nobody has reviewed its code.',
        )
      : translate(
          'catalogue.trust.integration',
          'The Nebula Home team does not publish this integration, and nobody has reviewed its code.',
        );

  return others.length === 0
    ? own
    : `${own} ${translate('catalogue.trust.alsoInstalls', 'It also installs {{names}}, not reviewed either.', { names: listed(others) })}`;
}

/**
 * Words the question.
 *
 * @param subject - What is installed or updated.
 * @param trust - Why the API asks, and for which release.
 * @returns What its dialog says.
 */
function wordsOf(
  subject: TrustSubject,
  trust: TrustRequired,
): Omit<TrustQuestion, 'onConfirm' | 'onBack'> {
  const { name, publisher, isUpdate } = subject;

  return {
    title: isUpdate
      ? translate('catalogue.trust.updateTitle', 'Update {{name}} to {{version}}?', {
          name,
          version: trust.version,
        })
      : translate('catalogue.trust.installTitle', 'Install {{name}}?', { name }),
    description:
      publisher === null
        ? translate('catalogue.trust.notReviewed', 'Not reviewed by the Nebula Home team')
        : translate('catalogue.byOwner', 'by {{owner}}', { owner: publisher }),
    body: (
      <div className="flex flex-col gap-3 text-ui leading-relaxed text-foreground-muted">
        <p>{whoseCode(subject, trust)}</p>
        <p>
          {translate(
            'catalogue.trust.reach',
            'Once installed it runs inside Nebula Home and can do everything the platform can, including controlling the devices of the house.',
          )}
        </p>
      </div>
    ),
    confirmLabel: isUpdate
      ? translate('catalogue.trust.updateAnyway', 'Update anyway')
      : translate('catalogue.trust.installAnyway', 'Install anyway'),
  };
}

/** A refusal the question is open for, and how to send the request again. */
type Asked = {
  readonly subject: TrustSubject;
  readonly trust: TrustRequired;
  readonly retry: () => void;
};

/**
 * The question as a flow uses it: hand it a failed request's error, and it opens when the API asked
 * for trust, sending the request again once the owner says to go on.
 *
 * @returns `ask`, which says whether the error opened it; the question, for a dialog with a view for
 *   it; and the same as a dialog of its own, to render where there is none.
 */
export function useTrustPrompt(): {
  readonly ask: (error: unknown, subject: TrustSubject, retry: () => void) => boolean;
  readonly question: TrustQuestion | null;
  readonly prompt: ReactNode;
} {
  const [asked, setAsked] = useState<Asked | null>(null);

  /**
   * Opens the question when the error is the API asking for trust.
   *
   * @param error - What the request threw.
   * @param subject - What it installs or updates.
   * @param retry - Sends the same request with `trustPublisher: true`.
   * @returns True when it opened.
   */
  const ask = (error: unknown, subject: TrustSubject, retry: () => void): boolean => {
    const trust = trustRequiredOf(error);

    if (trust !== null) {
      setAsked({ subject, trust, retry });
    }

    return trust !== null;
  };

  const question: TrustQuestion | null =
    asked === null
      ? null
      : {
          ...wordsOf(asked.subject, asked.trust),

          /** Shuts the question and sends the request again. */
          onConfirm: () => {
            setAsked(null);
            asked.retry();
          },

          /** Shuts the question: nothing changes. */
          onBack: () => {
            setAsked(null);
          },
        };

  return { ask, question, prompt: question === null ? null : <TrustPrompt question={question} /> };
}

/** What the question's own dialog needs. */
export type TrustPromptProps = {
  readonly question: TrustQuestion;
};

/**
 * Renders the question in a dialog of its own.
 *
 * @param props - See {@link TrustPromptProps}.
 * @returns The dialog.
 */
export function TrustPrompt(props: TrustPromptProps) {
  const { title, description, body, confirmLabel, onConfirm, onBack } = props.question;

  return (
    <ConfirmDialog
      isOpen
      layout="card"
      size="medium"
      tone="primary"
      lead={
        <ModalMark tone="warning">
          <AppIcon id="shield-alert" size={20} />
        </ModalMark>
      }
      title={title}
      description={description}
      confirmLabel={confirmLabel}
      onConfirm={onConfirm}
      onClose={onBack}
    >
      {body}
    </ConfirmDialog>
  );
}
