import { describe, expect, it } from 'vitest';

import { looksSecret, maskText, maskValue } from './masking.js';

describe('maskValue', () => {
  it('takes out a secret by its name, at any depth and in any spelling', () => {
    const line = {
      password: 'hunter2',
      connection: { options: { apiKey: 'k-1', access_token: 't-1' } },
      people: [{ userPassword: 'p-1' }],
    };
    const masked = JSON.stringify(maskValue(line));

    for (const secret of ['hunter2', 'k-1', 't-1', 'p-1']) {
      expect(masked).not.toContain(secret);
    }
  });

  it('keeps what is not one, and what says there is none', () => {
    const line = {
      host: '192.168.1.60',
      attempt: 41,
      isOn: true,
      nothing: null,
      hasPassword: false,
      password: null,
      token: '',
    };

    expect(maskValue(line)).toEqual(line);
  });
});

describe('maskText', () => {
  it.each([
    ['a header', 'sent Authorization: Bearer abc.def-123456', 'abc.def-123456'],
    ['a signed token', 'got eyJhbGciOi.eyJzdWIiOi.c2lnbmF0dXJl back', 'eyJzdWIiOi'],
    ['an address', 'connecting to nats://nebula:s3cret@127.0.0.1:4223', 's3cret'],
    ['an assignment', 'login failed: password=hunter2, trying again', 'hunter2'],
    ['a piece of JSON', '{"access_token": "t-1", "expires": 3600}', 't-1'],
    ['a refused row', 'DETAIL: Failing row contains (1, marta, $argon2id$x).', 'argon2id'],
  ])('takes a secret out of %s and keeps the rest', (...[, text, secret]) => {
    const masked = maskText(text);

    expect(masked).not.toContain(secret);
    expect(masked).toContain('[redacted]');
    expect(masked.length).toBeGreaterThan('[redacted]'.length);
  });

  it.each([
    'Socket did not open',
    'http://192.168.1.60/rpc',
    'The token was not accepted',
    'Basic information about the house',
    'Opening rtsp://192.168.1.70:554/stream1',
    'Plaintext passwords detected, use nkeys or bcrypt',
  ])('leaves an ordinary sentence alone: %s', (text) => {
    expect(maskText(text)).toBe(text);
  });
});

describe('looksSecret', () => {
  it('knows the names, not the words that merely look alike', () => {
    expect(looksSecret('clientSecret')).toBe(true);
    expect(looksSecret('keyframe')).toBe(false);
  });
});
