/**
 * Starting, stopping and restarting a container or a whole compose project, from wherever it is
 * offered - its page, its tile: the request, what is said of it, and the containers read again.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';

import type { ContainerAction, ContainerSummary } from '@nebulahome/contracts';
import { toast } from '@nebulahome/ui';

import { CONTAINER_QUERY_KEYS, controlCompose, controlContainer } from '@/containers/api';
import { translate } from '@/i18n/messages';
import { toMessage } from '@/lib/error-message';

/** What is done to which container. */
export type ContainerControl = {
  readonly container: Pick<ContainerSummary, 'name' | 'displayName'>;
  readonly action: ContainerAction;
};

/**
 * Controls a container.
 *
 * @param onDone - Called with what was done, once it was.
 * @returns The mutation: the container's page and its tile say whether it is busy from it.
 */
export function useContainerControl(onDone?: (done: ContainerControl) => void) {
  const queryClient = useQueryClient();

  return useMutation({
    /**
     * Starts, stops or restarts it.
     *
     * @param control - Which, and what to do.
     * @returns The container as it now is.
     */
    mutationFn: async (control: ContainerControl) =>
      controlContainer(control.container.name, control.action),

    /**
     * Says what it did, and reads again.
     *
     * @param unused - The container as it now is.
     * @param control - What was done.
     */
    onSuccess: (unused, control) => {
      const name = control.container.displayName;

      toast.success({
        title:
          control.action === 'start'
            ? translate('containers.containerPage.started', '{{name}} started', { name })
            : control.action === 'stop'
              ? translate('containers.containerPage.stopped', '{{name}} stopped', { name })
              : translate('containers.containerPage.restarted', '{{name}} restarted', { name }),
      });
      void queryClient.invalidateQueries({ queryKey: CONTAINER_QUERY_KEYS.all });
      onDone?.(control);
    },

    /**
     * Says why it did not work.
     *
     * @param error - What the server answered.
     * @param control - What was asked.
     */
    onError: (error, control) => {
      toast.error({
        title: translate('containers.containerPage.controlFailed', 'Couldn’t control {{name}}', {
          name: control.container.displayName,
        }),
        message: toMessage(error),
      });
    },
  });
}

/** What is done to which compose project. */
export type ComposeControl = {
  readonly project: string;
  readonly action: 'start' | 'stop' | 'pull';
};

/**
 * Controls a compose project. The server answers at once: how it goes is the project's operation,
 * in the list.
 *
 * @returns The mutation.
 */
export function useComposeControl() {
  const queryClient = useQueryClient();

  return useMutation({
    /**
     * Starts, stops, or pulls newer images for the whole project.
     *
     * @param control - Which, and what to do.
     * @returns Once it is under way.
     */
    mutationFn: async (control: ComposeControl) => controlCompose(control.project, control.action),

    /**
     * Says it is under way, and reads the list again: the operation shows there.
     *
     * @param unused - The server's answer.
     * @param control - What was asked.
     */
    onSuccess: (unused, control) => {
      const { project, action } = control;

      toast.info({
        title:
          action === 'start'
            ? translate('containers.composePage.starting', '{{project}} is starting', { project })
            : action === 'stop'
              ? translate('containers.composePage.stopping', '{{project}} is stopping', { project })
              : translate('containers.composePage.pulling', '{{project}} is pulling newer images', {
                  project,
                }),
      });
      void queryClient.invalidateQueries({ queryKey: CONTAINER_QUERY_KEYS.list });
    },

    /**
     * Says why it did not start.
     *
     * @param error - What the server answered.
     * @param control - What was asked.
     */
    onError: (error, control) => {
      toast.error({
        title: translate('containers.composePage.controlFailed', 'Couldn’t control {{project}}', {
          project: control.project,
        }),
        message: toMessage(error),
      });
    },
  });
}
