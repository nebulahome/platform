/**
 * Runs an automation now, as a trigger would, and says in a toast what became of it: started,
 * queued behind the run that is going, turned away, or refused. The list's Run now and the
 * editor's say it the same way.
 */
import { toast } from '@nebulahome/ui';

import { translate } from '@/i18n/messages';
import { toMessage } from '@/lib/error-message';
import { triggerAutomation } from '@/library/api';

/**
 * Runs it, and says what became of it.
 *
 * @param automationId - Which.
 */
export async function runNow(automationId: string): Promise<void> {
  try {
    const reply = await triggerAutomation(automationId);

    if (reply.outcome === 'started') {
      toast.success({
        title: translate('library.automationEditor.started', 'Started'),
        message: translate(
          'library.automationEditor.startedItShowsHere',
          'It shows in Last runs when it ends.',
        ),
      });
    } else if (reply.outcome === 'queued') {
      toast.info({
        title: translate('library.automationEditor.queued', 'Queued'),
        message: translate(
          'library.automationEditor.queuedBehindTheRun',
          'Queued behind the run that is going.',
        ),
      });
    } else {
      toast.warning({
        title: translate('library.automationEditor.notStartedTitle', 'Not started'),
        message:
          reply.reason ??
          translate('library.automationEditor.notStartedTurnedAway', 'It was turned away.'),
      });
    }
  } catch (error: unknown) {
    toast.error({
      title: translate('library.automationEditor.couldNotRun', 'It could not run'),
      message: toMessage(error),
    });
  }
}
