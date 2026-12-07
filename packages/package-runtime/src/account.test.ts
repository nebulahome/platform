import { describe, expect, it } from 'vitest';

import { accountDeclarationSchema } from './account.js';

describe('accountDeclarationSchema', () => {
  const declared = {
    name: 'OpenWeather account',
    identity: 'label',
    module: './account/sign-in.js',
  };

  it('takes a standard field by its use, resolved as a connection takes it', () => {
    const account = accountDeclarationSchema.parse({
      ...declared,
      fields: {
        fields: [
          { key: 'label', type: 'text', label: 'Name' },
          { key: 'apiKey', use: 'apiKey', isRequired: true },
        ],
      },
    });

    expect(account.fields.fields[1]).toMatchObject({
      key: 'apiKey',
      type: 'secret',
      use: 'apiKey',
    });
  });

  it('still refuses two fields of one key, and a secret as what names the account', () => {
    const twice = accountDeclarationSchema.safeParse({
      ...declared,
      fields: {
        fields: [
          { key: 'label', type: 'text', label: 'Name' },
          { key: 'label', use: 'apiKey' },
        ],
      },
    });
    const secret = accountDeclarationSchema.safeParse({
      ...declared,
      identity: 'apiKey',
      fields: { fields: [{ key: 'apiKey', use: 'apiKey' }] },
    });

    expect(twice.success).toBe(false);
    expect(secret.success).toBe(false);
  });
});
