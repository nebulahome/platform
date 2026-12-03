/**
 * The bridge's children: none, until a test needs some.
 *
 * @returns The listener.
 */
export default () => ({
  listen: async function* listen(signal) {
    yield* [];
    await new Promise((resolve) => {
      signal.addEventListener('abort', resolve, { once: true });
    });
  },
});
