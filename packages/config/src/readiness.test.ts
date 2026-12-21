import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { notifyReady } from './readiness.js';

describe('notifyReady', () => {
  it('makes the file its run script named, and nothing where none is', () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'nebula-ready-'));
    const file = path.join(folder, 'hub');

    notifyReady({});
    expect(existsSync(file)).toBe(false);

    notifyReady({ NEBULA_READY_FILE: file });
    expect(existsSync(file)).toBe(true);

    // A folder that is not there never ends the service.
    expect(() => {
      notifyReady({ NEBULA_READY_FILE: path.join(folder, 'gone', 'hub') });
    }).not.toThrow();

    rmSync(folder, { recursive: true, force: true });
  });
});
