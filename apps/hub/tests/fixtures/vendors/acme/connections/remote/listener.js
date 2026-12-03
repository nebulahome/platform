/**
 * Lists one plug per account signed in to, again whenever the hub asks to look now.
 *
 * @returns The listener.
 */
export default () => {
  let wake = () => undefined;

  return {
    scan: () => {
      wake();
    },
    listen: async function* listen(signal, context) {
      while (!signal.aborted) {
        // One listing at a time, then a wait for the next look.
        // eslint-disable-next-line no-await-in-loop -- see above
        for (const account of await context.accounts()) {
          yield {
            config: { account: account.id },
            payload: {
              externalId: `cloud-${account.id}`,
              modelCode: 'acme_plug',
              name: 'Cloud plug',
            },
          };
        }

        // eslint-disable-next-line no-await-in-loop -- see above
        await new Promise((resolve) => {
          wake = resolve;
          signal.addEventListener('abort', resolve, { once: true });
        });
      }
    },
  };
};
