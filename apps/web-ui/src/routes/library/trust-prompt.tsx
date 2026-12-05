/**
 * Asking the owner to trust a publisher (board TRUST, ROOT PLAN_INTEGRATIONS_V2.md §5.12), when the
 * API refused an install or update with `trust-required`: what the release brings, the owner's
 * tick, and the same request sent again with `trustPublisher: true`. One prompt for integrations
 * and packages, installs and updates alike.
 */
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { Button, Callout, Checkbox, Modal, ModalActions } from '@nebulahome/ui';

import { trustRequiredOf, type TrustRequired } from '@/lib/trust';

/** What is installed or updated, as the prompt names it. */
export type TrustSubject = {
  readonly name: string;

  /** Who publishes it; null when it is not known. */
  readonly publisher: string | null;

  /** Whether it is installed already, so the request updates or reinstalls it. */
  readonly isUpdate: boolean;
};

/** What the prompt needs. */
export type TrustPromptProps = {
  readonly subject: TrustSubject;

  /** Why trust is asked, from the API's refusal. */
  readonly trust: TrustRequired;

  /** Called once the owner ticked the box and confirmed. */
  readonly onConfirm: () => void;

  /** Called on "Not now": nothing changes. */
  readonly onClose: () => void;
};

/**
 * Renders the prompt.
 *
 * @param props - See {@link TrustPromptProps}.
 * @returns The dialog.
 */
export function TrustPrompt(props: TrustPromptProps) {
  const { t } = useTranslation();
  const { subject, trust, onConfirm, onClose } = props;
  const [isTrusted, setTrusted] = useState(false);
  const { name, publisher, isUpdate } = subject;
  const isCardsOnly = !trust.reasons.includes('code');

  return (
    <Modal
      isOpen
      size="brief"
      layout="card"
      title={
        isUpdate
          ? t('library.trustPrompt.updateTitle', 'Update {{name}} to {{version}}', {
              name,
              version: trust.version,
            })
          : t('library.trustPrompt.installTitle', 'Install {{name}}', { name })
      }
      description={
        publisher === null
          ? t('library.trustPrompt.notReviewed', 'Not reviewed by the Nebula team')
          : t(
              'library.trustPrompt.byPublisher',
              'by {{publisher}} · not reviewed by the Nebula team',
              {
                publisher,
              },
            )
      }
      closeLabel={t('common.close', 'Close')}
      onClose={onClose}
      footer={
        <ModalActions>
          <Button variant="bare" onClick={onClose}>
            {t('library.trustPrompt.notNow', 'Not now')}
          </Button>
          <Button disabled={!isTrusted} onClick={onConfirm}>
            {isUpdate
              ? t('library.trustPrompt.update', 'Update')
              : t('library.trustPrompt.install', 'Install')}
          </Button>
        </ModalActions>
      }
    >
      <div className="flex flex-col gap-3">
        {isCardsOnly ? (
          <Callout
            tone="warning"
            icon="shield-alert"
            title={t(
              'library.trustPrompt.cardsTitle',
              'This update adds code that runs in browsers',
            )}
          >
            {t(
              'library.trustPrompt.cardsNote',
              'A card runs in every browser that shows it, so Nebula asks again.',
            )}
          </Callout>
        ) : (
          <Callout
            tone="warning"
            icon="shield-alert"
            title={t(
              'library.trustPrompt.codeTitle',
              'Install code only from publishers you trust',
            )}
          >
            {t(
              'library.trustPrompt.codeNote',
              "Nebula can't tell what this code does. The Nebula team reviews official integrations.",
            )}
          </Callout>
        )}
        <Checkbox
          label={
            publisher === null
              ? isCardsOnly
                ? t(
                    'library.trustPrompt.trustCardsUnnamed',
                    'I trust the publisher with dashboard cards as well',
                  )
                : t('library.trustPrompt.trustUnnamed', 'I trust the publisher')
              : isCardsOnly
                ? t(
                    'library.trustPrompt.trustCards',
                    'I trust {{publisher}} with dashboard cards as well',
                    {
                      publisher,
                    },
                  )
                : t('library.trustPrompt.trust', 'I trust {{publisher}}, the publisher', {
                    publisher,
                  })
          }
          isChecked={isTrusted}
          onChange={setTrusted}
        />
      </div>
    </Modal>
  );
}

/** A refusal the prompt is open for, and how to send the request again. */
type Asked = {
  readonly subject: TrustSubject;
  readonly trust: TrustRequired;
  readonly retry: () => void;
};

/**
 * The prompt as a flow uses it: hand it a failed request's error, and it opens when the API asked
 * for trust, sending the request again once the owner confirms.
 *
 * @returns `ask`, which says whether the error opened the prompt, and the prompt to render.
 */
export function useTrustPrompt(): {
  readonly ask: (error: unknown, subject: TrustSubject, retry: () => void) => boolean;
  readonly prompt: ReactNode;
} {
  const [asked, setAsked] = useState<Asked | null>(null);

  /**
   * Opens the prompt when the error is the API asking for trust.
   *
   * @param error - What the request threw.
   * @param subject - What it installs or updates.
   * @param retry - Sends the same request with `trustPublisher: true`.
   * @returns True when the prompt opened.
   */
  const ask = (error: unknown, subject: TrustSubject, retry: () => void): boolean => {
    const trust = trustRequiredOf(error);

    if (trust !== null) {
      setAsked({ subject, trust, retry });
    }

    return trust !== null;
  };

  return {
    ask,
    prompt:
      asked === null ? null : (
        <TrustPrompt
          subject={asked.subject}
          trust={asked.trust}
          onConfirm={() => {
            setAsked(null);
            asked.retry();
          }}
          onClose={() => {
            setAsked(null);
          }}
        />
      ),
  };
}
