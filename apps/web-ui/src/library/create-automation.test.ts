/**
 * An automation created at a key nobody has: the one asked for, or the next free `_2`, `_3`.
 */
import { describe, expect, it, vi } from 'vitest';

import type { AutomationCreate, AutomationView } from '@nebulahome/contracts';

import { ApiError } from '@/lib/api-error';

import { createWithFreeKey } from './create-automation';

const BODY = {
  key: 'goodnight',
  name: 'Goodnight',
  description: '',
  icon: null,
  definition: { triggers: [{ type: 'manual' }], then: [{ type: 'stop' }] },
  mode: 'single',
  maxRuntimeMs: 300_000,
  isEnabled: false,
} as unknown as AutomationCreate;

/**
 * The API's answer to a key that is taken.
 *
 * @returns The error.
 */
const taken = (): ApiError =>
  new ApiError({ code: 'conflict', status: 409, message: 'An automation already has that key' });

describe('createWithFreeKey', () => {
  it('steps the key past those taken', async () => {
    const create = vi
      .fn<(body: AutomationCreate) => Promise<AutomationView>>()
      .mockRejectedValueOnce(taken())
      .mockRejectedValueOnce(taken())
      .mockImplementation((body) =>
        Promise.resolve({ key: body.key } as unknown as AutomationView),
      );

    await expect(createWithFreeKey(BODY, create)).resolves.toEqual({ key: 'goodnight_3' });
    expect(create.mock.calls.map(([body]) => body.key)).toEqual([
      'goodnight',
      'goodnight_2',
      'goodnight_3',
    ]);
  });

  it('gives up at once on any other refusal', async () => {
    const create = vi
      .fn<(body: AutomationCreate) => Promise<AutomationView>>()
      .mockRejectedValue(new Error('Nope'));

    await expect(createWithFreeKey(BODY, create)).rejects.toThrow('Nope');
    expect(create).toHaveBeenCalledTimes(1);
  });
});
