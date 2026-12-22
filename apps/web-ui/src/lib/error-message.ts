/**
 * Turning a caught failure into a line a person can read.
 *
 * One function, used by every form in the interface, and the reason it is one is that the
 * fallbacks have to agree. A component that wrote its own would eventually say "Unknown error"
 * where another said "Nebula Home is not responding", for the same unreachable server.
 *
 * The API's own message is passed through rather than rewritten. It is the only thing that knows
 * what actually went wrong, and a second sentence composed here from the code alone would be a
 * worse guess than the server's first-hand account. It is in English, as the server writes it
 * (RULES.md 1); what this interface says itself - an unreachable server, a failure with no answer
 * at all - it says in the language the person reads.
 */
import { toast, type ToastMessage } from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { translate } from '@/i18n/messages';
import { isApiError } from '@/lib/api-error';
import { openPath } from '@/lib/open-path';

/**
 * Reads a failure as a sentence.
 *
 * @param error - Whatever was thrown.
 * @returns The message to show.
 */
export function toMessage(error: unknown): string {
  if (isApiError(error)) {
    return error.code === 'NETWORK'
      ? translate(
          'errors.network',
          'Nebula Home is not responding. Check that the server is running.',
        )
      : error.message;
  }

  return translate('errors.unknown', 'Something went wrong. Try again.');
}

/**
 * Why something did not happen, for a toast: the reason and, for who may read the log, the way to
 * what the platform wrote about it.
 *
 * @param error - Whatever was thrown.
 * @returns The toast's message and its action.
 */
export function whyFailed(error: unknown): Pick<ToastMessage, 'message' | 'action'> {
  const trace = isApiError(error) ? error.traceId : '';

  return {
    message: toMessage(error),
    ...(trace === '' || !useSession.getState().can('logs:read')
      ? {}
      : {
          action: {
            label: translate('logs.see', 'See the log'),

            /** Opens every line of the request that failed. */
            onSelect: () => {
              openPath(`/settings/system/logs?view=lines&trace=${encodeURIComponent(trace)}`);
            },
          },
        }),
  };
}

/**
 * A mutation's failure handler that says why something did not happen, in a toast.
 *
 * @param title - What did not happen.
 * @returns The handler.
 */
export function toastFailure(title: string): (error: Error) => void {
  return (error) => {
    toast.error({ title, ...whyFailed(error) });
  };
}
