/**
 * The files of an integration's cards (ROOT PLAN_INTEGRATIONS_V2.md §5.11): public, of the build
 * the hub has, from the folder the hub names, never outside it.
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildTestServer, emptyDatabase, stopHub, vendorUis } from '../testing/hub-harness.js';

let server: FastifyInstance;
let root: string;

/** Where the printer vendor's card files are served under the build the hub has. */
const BASE = '/api/v1/integrations/vendors/bambu-lab/ui/dev-abc';

describe("an integration's card files", () => {
  beforeAll(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'nebula-vendor-ui-'));
    await mkdir(path.join(root, 'ui', 'cards'), { recursive: true });
    await writeFile(path.join(root, 'ui', 'cards', 'clock.js'), 'export default {};');
    await writeFile(path.join(root, 'ui', 'notes.txt'), 'not served');
    await writeFile(path.join(root, 'secret.js'), 'outside the folder');
    vendorUis.set('bambu-lab', { build: 'dev-abc', root: path.join(root, 'ui') });
    server = await buildTestServer(true, emptyDatabase());
  });

  afterAll(async () => {
    stopHub();
    vendorUis.clear();
    await server.close();
    await rm(root, { recursive: true, force: true });
  });

  it('serves a file of the build the hub has to anyone, cached for good', async () => {
    const response = await server.inject({ method: 'GET', url: `${BASE}/cards/clock.js` });

    expect(response.statusCode).toBe(200);
    expect(response.body).toBe('export default {};');
    expect(response.headers['content-type']).toBe('text/javascript; charset=utf-8');
    expect(response.headers['cache-control']).toBe('public, max-age=31536000, immutable');
  });

  it('serves nothing of another build, of a vendor without cards, or of a type it does not serve', async () => {
    const statuses = await Promise.all(
      [
        '/api/v1/integrations/vendors/bambu-lab/ui/dev-old/cards/clock.js',
        '/api/v1/integrations/vendors/acme/ui/dev-abc/cards/clock.js',
        `${BASE}/notes.txt`,
      ].map(async (url) => (await server.inject({ method: 'GET', url })).statusCode),
    );

    expect(statuses).toEqual([404, 404, 404]);
  });

  it('never serves a file outside the folder', async () => {
    const response = await server.inject({ method: 'GET', url: `${BASE}/..%2Fsecret.js` });

    expect(response.statusCode).toBe(404);
    expect(response.body).not.toContain('outside the folder');
  });
});
