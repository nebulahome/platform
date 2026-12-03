/**
 * Signs in with the password `hunter2`, whoever asks.
 *
 * @param sdk - What the hub hands the module.
 * @returns The sign-in.
 */
export default (sdk) =>
  sdk.defineAccount({
    signIn: async (values) =>
      values.password === 'hunter2'
        ? {
            kind: 'connected',
            identity: { id: `acme-${values.email}`, label: values.email },
            session: { token: 'fixture-token' },
          }
        : { kind: 'failed', message: 'The password was not taken', field: 'password' },
    answer: async () => ({ kind: 'failed', message: 'Nothing was asked' }),
  });
