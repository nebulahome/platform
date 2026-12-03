/**
 * The bridge at any address: it names itself after the address, and is a plug's model.
 *
 * @param sdk - What the hub hands the module.
 * @returns The recognition.
 */
export default (sdk) =>
  sdk.defineConnection({
    identify: async (values) => ({
      kind: 'connected',
      devices: [{ externalId: `mesh-${values.host}`, modelCode: 'acme_plug', name: 'Acme mesh' }],
    }),
    answer: async () => ({ kind: 'failed', message: 'Nothing was asked', canAddAnyway: false }),
  });
