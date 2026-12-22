/**
 * The front door: the page's files with the cache headers their names allow, the page for the
 * single-page app's own routes, and `/api` passed to `api` as it came.
 */
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import http2 from 'node:http2';
import https from 'node:https';
import net, { type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { brotliCompressSync, gunzipSync } from 'node:zlib';

import Fastify, { type FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { buildProxyServer } from './server.js';

/** A script large enough to be worth compressing. */
const SCRIPT = `console.log(${JSON.stringify('x'.repeat(4096))});`;

/** The same script as the build compresses it beside the file. */
const BROTLI = brotliCompressSync(SCRIPT);

describe('buildProxyServer', () => {
  let webRoot = '';
  let upstream: FastifyInstance;
  let proxy: FastifyInstance;

  beforeAll(async () => {
    webRoot = mkdtempSync(path.join(tmpdir(), 'nebula-proxy-'));
    mkdirSync(path.join(webRoot, 'assets'));
    writeFileSync(path.join(webRoot, 'index.html'), '<!doctype html><title>Nebula Home</title>');
    writeFileSync(path.join(webRoot, 'assets', 'index-abc123.js'), SCRIPT);
    writeFileSync(path.join(webRoot, 'assets', 'x.js'), SCRIPT);
    writeFileSync(path.join(webRoot, 'assets', 'x.js.br'), BROTLI);

    upstream = Fastify();
    upstream.get('/api/v1/meta', (request) => ({
      path: request.url,
      forwardedFor: request.headers['x-forwarded-for'],
      payload: 'y'.repeat(4096),
    }));
    // A container's page, which api serves under a policy of its own.
    upstream.get('/api/ingress/nebulahome-zigbee2mqtt/', (request, reply) =>
      reply
        .header('content-security-policy', "frame-ancestors 'self'")
        .type('text/html')
        .send('<p>Zigbee2MQTT</p>'),
    );
    // api's own refusal on a page's path, under the policy api gives every answer there.
    upstream.get('/api/ingress/nebulahome-gone/', (request, reply) =>
      reply
        .code(503)
        .header('content-security-policy', "frame-ancestors 'self'")
        .send({
          error: { code: 'DEVICE_UNAVAILABLE', message: "The container's page does not answer" },
        }),
    );
    await upstream.listen({ host: '127.0.0.1', port: 0 });

    const address = upstream.server.address();
    const port = typeof address === 'object' && address !== null ? address.port : 0;

    proxy = await buildProxyServer({ webRoot, upstream: `http://127.0.0.1:${String(port)}` });
  });

  afterAll(async () => {
    await proxy.close();
    await upstream.close();
    rmSync(webRoot, { recursive: true, force: true });
  });

  it('serves the page, never from a cache, under a policy that keeps it to its own origin', async () => {
    const response = await proxy.inject({ method: 'GET', url: '/' });

    expect(response.statusCode).toBe(200);
    expect(response.body).toContain('Nebula Home');
    expect(response.headers['cache-control']).toBe('no-cache');
    expect(response.headers['content-security-policy']).toContain("default-src 'self'");
    expect(response.headers['strict-transport-security']).toBeUndefined();
  });

  it('keeps a hashed asset for a year, compressed', async () => {
    const response = await proxy.inject({
      method: 'GET',
      url: '/assets/index-abc123.js',
      headers: { 'accept-encoding': 'gzip' },
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toContain('immutable');
    expect(response.headers['content-encoding']).toBe('gzip');
  });

  it('answers a range of an asset with the whole of it, compressed as always', async () => {
    const response = await proxy.inject({
      method: 'GET',
      url: '/assets/index-abc123.js',
      headers: { 'accept-encoding': 'gzip', range: 'bytes=100-' },
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-range']).toBeUndefined();
    expect(response.headers['content-encoding']).toBe('gzip');
  });

  it('sends the compressed twin the build wrote as it is, to a browser that takes it', async () => {
    const response = await proxy.inject({
      method: 'GET',
      url: '/assets/x.js',
      headers: { 'accept-encoding': 'gzip, deflate, br' },
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-encoding']).toBe('br');
    expect(response.headers['content-type']).toContain('javascript');
    expect(response.headers['cache-control']).toContain('immutable');
    expect(response.headers.vary).toContain('accept-encoding');
    expect(response.rawPayload.equals(BROTLI)).toBe(true);
  });

  it('compresses the file itself for a browser without brotli, and sends it bare to one without either', async () => {
    const gzipped = await proxy.inject({
      method: 'GET',
      url: '/assets/x.js',
      headers: { 'accept-encoding': 'gzip' },
    });
    const bare = await proxy.inject({
      method: 'GET',
      url: '/assets/x.js',
      headers: { 'accept-encoding': 'identity' },
    });

    expect(gzipped.headers['content-encoding']).toBe('gzip');
    expect(gunzipSync(gzipped.rawPayload).toString()).toBe(SCRIPT);
    expect(bare.headers['content-encoding']).toBeUndefined();
    expect(bare.body).toBe(SCRIPT);
  });

  it('says a build’s file is gone, rather than answering with the page', async () => {
    const response = await proxy.inject({ method: 'GET', url: '/assets/index-gone00.css' });

    expect(response.statusCode).toBe(404);
    expect(response.body).not.toContain('Nebula Home');
  });

  it('answers one of the page’s own routes with the page', async () => {
    const response = await proxy.inject({ method: 'GET', url: '/settings/backup' });

    expect(response.statusCode).toBe(200);
    expect(response.body).toContain('Nebula Home');
    expect(response.headers['cache-control']).toBe('no-cache');
  });

  it('passes the API to api as it came, uncompressed', async () => {
    const response = await proxy.inject({
      method: 'GET',
      url: '/api/v1/meta?x=1',
      headers: { 'accept-encoding': 'gzip' },
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-encoding']).toBeUndefined();
    expect(response.json<{ path: string }>().path).toBe('/api/v1/meta?x=1');
  });

  it('tells api the address on the socket after the ones a caller wrote', async () => {
    const response = await proxy.inject({
      method: 'GET',
      url: '/api/v1/meta',
      headers: { 'x-forwarded-for': '192.168.1.10' },
      remoteAddress: '203.0.113.7',
    });

    expect(response.json<{ forwardedFor: string }>().forwardedFor).toBe(
      '192.168.1.10, 203.0.113.7',
    );
  });

  it("keeps a container page's own policy in place of the page's, so the page may frame it", async () => {
    const response = await proxy.inject({
      method: 'GET',
      url: '/api/ingress/nebulahome-zigbee2mqtt/',
    });

    expect(response.body).toBe('<p>Zigbee2MQTT</p>');
    expect(response.headers['content-security-policy']).toBe("frame-ancestors 'self'");
    expect(response.headers['x-frame-options']).toBe('SAMEORIGIN');
  });

  it("keeps api's policy on its own error under a page's path, so the page's frame shows it", async () => {
    const response = await proxy.inject({
      method: 'GET',
      url: '/api/ingress/nebulahome-gone/',
    });

    expect(response.statusCode).toBe(503);
    expect(response.headers['content-security-policy']).toBe("frame-ancestors 'self'");
  });

  it('does not answer an unknown API path with the page', async () => {
    const response = await proxy.inject({ method: 'POST', url: '/nowhere' });

    expect(response.statusCode).toBe(404);
    expect(response.body).not.toContain('Nebula Home');
  });

  it('says it is alive', async () => {
    const response = await proxy.inject({ method: 'GET', url: '/healthz' });

    expect(response.json()).toEqual({ status: 'ok' });
  });
});

describe('buildProxyServer with a slow api', () => {
  let webRoot = '';
  let upstream: FastifyInstance;
  let proxy: FastifyInstance;

  beforeAll(async () => {
    webRoot = mkdtempSync(path.join(tmpdir(), 'nebula-proxy-'));
    writeFileSync(path.join(webRoot, 'index.html'), '<!doctype html><title>Nebula Home</title>');

    /**
     * Answers after a while, as api does while it stages a backup or writes one to a share.
     *
     * @returns The answer.
     */
    const slowly = async (): Promise<{ ok: boolean }> =>
      new Promise((resolve) => {
        // undici checks its timeouts on a coarse clock: well past the 200 ms the proxy allows.
        setTimeout(() => {
          resolve({ ok: true });
        }, 2500);
      });

    upstream = Fastify();
    upstream.get('/api/v1/meta', slowly);
    upstream.get('/api/v1/backup/downloads/ticket', slowly);
    await upstream.listen({ host: '127.0.0.1', port: 0 });

    const address = upstream.server.address();
    const port = typeof address === 'object' && address !== null ? address.port : 0;

    proxy = await buildProxyServer({
      webRoot,
      upstream: `http://127.0.0.1:${String(port)}`,
      apiTimeoutMs: 200,
    });
  });

  afterAll(async () => {
    await proxy.close();
    await upstream.close();
    rmSync(webRoot, { recursive: true, force: true });
  });

  it('gives up on api past its timeout', async () => {
    const response = await proxy.inject({ method: 'GET', url: '/api/v1/meta' });

    expect(response.statusCode).toBeGreaterThanOrEqual(500);
  });

  it('waits for the backups, however long they take', async () => {
    const response = await proxy.inject({ method: 'GET', url: '/api/v1/backup/downloads/ticket' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ ok: true });
  });
});

describe('buildProxyServer with an upload', () => {
  /** Enough that the answer comes long before the browser has sent it all. */
  const SIZE = 16 * 1024 * 1024;
  let webRoot = '';
  let upstream: FastifyInstance;
  let proxy: FastifyInstance;
  let port = 0;

  /** How each body that reached api ended: its bytes, or why it stopped. */
  let received: (number | string)[] = [];

  beforeAll(async () => {
    webRoot = mkdtempSync(path.join(tmpdir(), 'nebula-proxy-'));
    writeFileSync(path.join(webRoot, 'index.html'), '<!doctype html><title>Nebula Home</title>');

    upstream = Fastify();
    upstream.removeAllContentTypeParsers();
    upstream.addContentTypeParser('application/octet-stream', (request, payload, done) => {
      done(null, payload);
    });
    upstream.put('/api/v1/backup/refused', async (request, reply) =>
      reply.code(409).send({ reason: 'no-room-here' }),
    );
    upstream.put('/api/v1/backup/taken', async (request) => {
      let bytes = 0;

      try {
        for await (const piece of request.body as AsyncIterable<Buffer>) {
          bytes += piece.length;
        }
      } catch (error: unknown) {
        received.push('stopped');

        throw error;
      }

      received.push(bytes);

      return { bytes };
    });
    await upstream.listen({ host: '127.0.0.1', port: 0 });

    const address = upstream.server.address();

    proxy = await buildProxyServer({
      webRoot,
      upstream: `http://127.0.0.1:${String(typeof address === 'object' ? address?.port : 0)}`,
    });
    await proxy.listen({ host: '127.0.0.1', port: 0 });

    const own = proxy.server.address();

    port = typeof own === 'object' && own !== null ? own.port : 0;
  });

  afterAll(async () => {
    await proxy.close();
    await upstream.close();
    rmSync(webRoot, { recursive: true, force: true });
  });

  beforeEach(() => {
    received = [];
  });

  /**
   * Sends a body over HTTP/1.1, as a browser without TLS does.
   *
   * @param name - The route.
   * @param bytes - How much of it is sent before the browser goes away; all of it when absent.
   * @returns The answer's status, or what the connection failed with.
   */
  async function put(name: string, bytes = SIZE): Promise<number | string> {
    return new Promise((resolve) => {
      const sent = http.request(
        {
          host: '127.0.0.1',
          port,
          method: 'PUT',
          path: `/api/v1/backup/${name}`,
          headers: { 'content-type': 'application/octet-stream', 'content-length': SIZE },
        },
        (response) => {
          response.resume();
          response.once('end', () => {
            resolve(response.statusCode ?? 0);
            // Node's client sends no more once it was answered, and would hold the connection open.
            sent.destroy();
          });
        },
      );

      sent.once('error', (error) => {
        resolve('code' in error ? String(error.code) : error.message);
      });
      Readable.from(
        Array.from({ length: bytes / 65_536 }, () => Buffer.alloc(65_536)),
        { objectMode: false },
      ).pipe(sent, { end: bytes === SIZE });

      if (bytes < SIZE) {
        setTimeout(() => {
          sent.destroy();
          resolve('gone');
        }, 200);
      }
    });
  }

  it('gives the browser the refusal, not a dropped connection', async () => {
    const answers = [];

    for (let round = 0; round < 5; round += 1) {
      answers.push(await put('refused'));
    }

    expect(answers).toEqual([409, 409, 409, 409, 409]);
  });

  it('passes all of it on', async () => {
    expect(await put('taken')).toBe(200);
    expect(received).toEqual([SIZE]);
  });

  it('tells api when the browser went away in the middle', async () => {
    expect(await put('taken', SIZE / 4)).toBe('gone');
    await expect.poll(() => received).toEqual(['stopped']);
  });
});

describe('buildProxyServer with a WebSocket upgrade', () => {
  let webRoot = '';
  let upstream: http.Server;
  let proxy: FastifyInstance;
  let port = 0;
  const forwardedFor: (string | undefined)[] = [];

  beforeAll(async () => {
    webRoot = mkdtempSync(path.join(tmpdir(), 'nebula-proxy-ws-'));
    writeFileSync(path.join(webRoot, 'index.html'), '<!doctype html><title>Nebula Home</title>');

    // Records what the upgrade arrived with, then refuses it: the headers are all this asks.
    upstream = http.createServer();
    upstream.on('upgrade', (request, socket) => {
      forwardedFor.push(request.headers['x-forwarded-for'] as string | undefined);
      socket.end('HTTP/1.1 403 Forbidden\r\nconnection: close\r\n\r\n');
    });
    await new Promise<void>((resolve) => {
      upstream.listen(0, '127.0.0.1', resolve);
    });

    const address = upstream.address();
    const upstreamPort = typeof address === 'object' && address !== null ? address.port : 0;

    proxy = await buildProxyServer({
      webRoot,
      upstream: `http://127.0.0.1:${String(upstreamPort)}`,
    });
    await proxy.listen({ host: '127.0.0.1', port: 0 });

    const listening = proxy.server.address();

    port = typeof listening === 'object' && listening !== null ? listening.port : 0;
  });

  afterAll(async () => {
    await proxy.close();
    await new Promise((resolve) => upstream.close(resolve));
    rmSync(webRoot, { recursive: true, force: true });
  });

  it('tells api the address on the socket after the ones a caller wrote', async () => {
    const request = http.request({
      host: '127.0.0.1',
      port,
      path: '/api/v1/ws',
      headers: {
        connection: 'Upgrade',
        upgrade: 'websocket',
        'sec-websocket-key': Buffer.from('a sixteen bytes!').toString('base64'),
        'sec-websocket-version': '13',
        'x-forwarded-for': '192.168.1.10',
      },
    });

    request.on('upgrade', (response, socket) => {
      socket.destroy();
    });
    request.on('error', () => undefined);
    request.end();

    const deadline = Date.now() + 5000;

    while (forwardedFor.length === 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }

    request.destroy();

    expect(forwardedFor).toEqual(['192.168.1.10, 127.0.0.1']);
  });
});

/**
 * Sends one GET over a real socket.
 *
 * @param url - Where to.
 * @returns The status and the location header.
 */
function get(url: string): Promise<{ status: number; location: string | undefined }> {
  const client = url.startsWith('https:') ? https : http;

  return new Promise((resolve, reject) => {
    client
      .get(url, { rejectUnauthorized: false }, (response) => {
        response.resume();
        resolve({ status: response.statusCode ?? 0, location: response.headers.location });
      })
      .on('error', reject);
  });
}

/**
 * Sends one GET over HTTP/2.
 *
 * @param origin - The server.
 * @param target - The path asked for.
 * @param headers - Headers to send besides.
 * @returns The protocol the two agreed on and the status.
 */
async function getOverHttp2(
  origin: string,
  target: string,
  headers: Record<string, string> = {},
): Promise<{ protocol: string | undefined; status: number | undefined }> {
  const session = http2.connect(origin, { rejectUnauthorized: false });

  try {
    return await new Promise((resolve, reject) => {
      const request = session.request({ ':path': target, ...headers });
      let status: number | undefined;

      request.on('response', (response) => {
        status = response[':status'];
      });
      request.on('end', () => {
        resolve({ protocol: session.alpnProtocol, status });
      });
      request.on('error', reject);
      request.resume();
      request.end();
    });
  } finally {
    session.close();
  }
}

describe('buildProxyServer over TLS', () => {
  let webRoot = '';
  let upstream: http.Server;
  let proxy: FastifyInstance;
  let port = 0;
  const forwardedFor: (string | undefined)[] = [];

  beforeAll(async () => {
    webRoot = mkdtempSync(path.join(tmpdir(), 'nebula-proxy-tls-'));
    writeFileSync(path.join(webRoot, 'index.html'), '<!doctype html><title>Nebula Home</title>');

    // Records who `api` is told called, on a request and an upgrade alike; refuses the upgrade.
    upstream = http.createServer((request, response) => {
      forwardedFor.push(request.headers['x-forwarded-for'] as string | undefined);
      response.end('{}');
    });
    upstream.on('upgrade', (request, socket) => {
      forwardedFor.push(request.headers['x-forwarded-for'] as string | undefined);
      socket.end('HTTP/1.1 403 Forbidden\r\nconnection: close\r\n\r\n');
    });
    await new Promise<void>((resolve) => {
      upstream.listen(0, '127.0.0.1', resolve);
    });

    const upstreamAddress = upstream.address();
    const upstreamPort =
      typeof upstreamAddress === 'object' && upstreamAddress !== null ? upstreamAddress.port : 0;
    const fixtures = path.join(import.meta.dirname, 'fixtures');

    proxy = await buildProxyServer({
      webRoot,
      upstream: `http://127.0.0.1:${String(upstreamPort)}`,
      https: {
        cert: readFileSync(path.join(fixtures, 'localhost.crt')),
        key: readFileSync(path.join(fixtures, 'localhost.key')),
      },
    });
    await proxy.listen({ host: '127.0.0.1', port: 0 });

    const address = proxy.server.address();
    port = typeof address === 'object' && address !== null ? address.port : 0;
  });

  afterAll(async () => {
    await proxy.close();
    await new Promise((resolve) => upstream.close(resolve));
    rmSync(webRoot, { recursive: true, force: true });
  });

  it('serves the page over TLS to a client that speaks only HTTP/1.1', async () => {
    expect((await get(`https://127.0.0.1:${String(port)}/`)).status).toBe(200);
  });

  it('speaks HTTP/2 to a client that offers it: the whole page on one connection', async () => {
    expect(await getOverHttp2(`https://127.0.0.1:${String(port)}`, '/')).toEqual({
      protocol: 'h2',
      status: 200,
    });
  });

  it('passes the API on over HTTP/2, telling api the address on the socket', async () => {
    forwardedFor.length = 0;

    const response = await getOverHttp2(`https://127.0.0.1:${String(port)}`, '/api/v1/meta', {
      'x-forwarded-for': '192.168.1.10',
    });

    expect(response.status).toBe(200);
    expect(forwardedFor).toEqual(['192.168.1.10, 127.0.0.1']);
  });

  it('passes a WebSocket upgrade on to api over TLS', async () => {
    forwardedFor.length = 0;

    const request = https.request({
      host: '127.0.0.1',
      port,
      path: '/api/v1/ws',
      rejectUnauthorized: false,
      headers: {
        connection: 'Upgrade',
        upgrade: 'websocket',
        'sec-websocket-key': Buffer.from('a sixteen bytes!').toString('base64'),
        'sec-websocket-version': '13',
      },
    });

    request.on('upgrade', (response, socket) => {
      socket.destroy();
    });
    request.on('error', () => undefined);
    request.end();

    const deadline = Date.now() + 5000;

    while (forwardedFor.length === 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }

    request.destroy();

    expect(forwardedFor).toEqual(['127.0.0.1']);
  });

  it('redirects plain HTTP on its port to HTTPS on the same host and port', async () => {
    const response = await get(`http://127.0.0.1:${String(port)}/settings?tab=1`);

    expect(response.status).toBe(301);
    expect(response.location).toBe(`https://127.0.0.1:${String(port)}/settings?tab=1`);
  });

  it('still serves TLS after a plain request', async () => {
    await get(`http://127.0.0.1:${String(port)}/`);

    expect((await get(`https://127.0.0.1:${String(port)}/healthz`)).status).toBe(200);
  });
});

describe('closing the server', () => {
  let webRoot = '';
  const fixtures = path.join(import.meta.dirname, 'fixtures');

  beforeAll(() => {
    webRoot = mkdtempSync(path.join(tmpdir(), 'nebula-proxy-close-'));
    writeFileSync(path.join(webRoot, 'index.html'), '<!doctype html><title>Nebula Home</title>');
  });

  afterAll(() => {
    rmSync(webRoot, { recursive: true, force: true });
  });

  /**
   * Builds the server before an `api` that streams without an end, answers late, and takes every
   * WebSocket; has a client connect, and closes the server under it.
   *
   * @param isSecure - Whether it is the HTTPS server.
   * @param open - Connects the client to a port, and settles once it is connected; given when `api`
   *   was asked something, too.
   */
  async function closeUnder(
    isSecure: boolean,
    open: (port: number, asked: Promise<unknown>) => Promise<unknown>,
  ): Promise<void> {
    const upstream = http.createServer((request, response) => {
      if (request.url === '/api/late') {
        setTimeout(() => response.end('late'), 300);
      } else {
        response.write('a frame');
      }
    });

    upstream.on('upgrade', (request, socket) => {
      const accept = createHash('sha1')
        .update(
          `${String(request.headers['sec-websocket-key'])}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`,
        )
        .digest('base64');

      socket.on('error', () => undefined);
      socket.write(
        `HTTP/1.1 101 Switching Protocols\r\nupgrade: websocket\r\nconnection: upgrade\r\nsec-websocket-accept: ${accept}\r\n\r\n`,
      );
    });
    await new Promise<void>((resolve) => {
      upstream.listen(0, '127.0.0.1', resolve);
    });

    const server = await buildProxyServer({
      webRoot,
      upstream: `http://127.0.0.1:${String((upstream.address() as AddressInfo).port)}`,
      ...(isSecure
        ? {
            https: {
              cert: readFileSync(path.join(fixtures, 'localhost.crt')),
              key: readFileSync(path.join(fixtures, 'localhost.key')),
            },
          }
        : {}),
    });

    await server.listen({ host: '127.0.0.1', port: 0 });
    await open((server.server.address() as AddressInfo).port, once(upstream, 'request'));
    await server.close();
    upstream.closeAllConnections();
    upstream.close();
  }

  /**
   * Connects, sends something, and then says and answers nothing more.
   *
   * @param port - Where.
   * @param text - What to send; nothing when empty.
   * @returns A promise that settles once connected, and answered when something was sent.
   */
  function connectAndSleep(port: number, text = ''): Promise<void> {
    return new Promise((resolve) => {
      const socket = net.connect(port, '127.0.0.1', () => {
        if (text === '') {
          resolve();
        } else {
          socket.write(text);
        }
      });

      socket.on('error', () => undefined);
      socket.once('data', () => {
        resolve();
      });
    });
  }

  it.concurrent('cuts a connection a browser opened ahead and never used', async () => {
    await closeUnder(false, async (port) => connectAndSleep(port));
  });

  it.concurrent('cuts a WebSocket whose page went to sleep', async () => {
    await closeUnder(false, async (port) =>
      connectAndSleep(
        port,
        'GET /api/v1/ws HTTP/1.1\r\nhost: hub\r\nupgrade: websocket\r\nconnection: upgrade\r\nsec-websocket-version: 13\r\nsec-websocket-key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n',
      ),
    );
  });

  it.concurrent('cuts a stream that has no end', async () => {
    await closeUnder(false, async (port) =>
      connectAndSleep(port, 'GET /api/stream HTTP/1.1\r\nhost: hub\r\n\r\n'),
    );
  });

  it.concurrent('cuts a stream that has no end over HTTP/2', async () => {
    await closeUnder(
      true,
      (port) =>
        new Promise((resolve) => {
          const session = http2.connect(`https://127.0.0.1:${String(port)}`, {
            rejectUnauthorized: false,
          });
          const request = session.request({ ':path': '/api/stream' });

          session.on('error', () => undefined);
          request.on('error', () => undefined);
          request.once('data', resolve);
        }),
    );
  });

  it.concurrent('does not wait for a page open over HTTP/2 that asks nothing', async () => {
    let closedAt = 0;
    const startedAt = Date.now();

    await closeUnder(true, async (port) => {
      const session = http2.connect(`https://127.0.0.1:${String(port)}`, {
        rejectUnauthorized: false,
      });
      const request = session.request({ ':path': '/' });

      request.resume();
      await once(request, 'end');
      session.once('close', () => {
        closedAt = Date.now();
      });
    });

    // Told to end, not cut after the grace.
    expect(closedAt - startedAt).toBeLessThan(1500);
  });

  it.concurrent('lets an answer under way finish', async () => {
    let answer: Promise<string> = Promise.resolve('');

    await closeUnder(false, async (port, asked) => {
      const request = http.get({ host: '127.0.0.1', port, path: '/api/late' });

      answer = new Promise((resolve, reject) => {
        request.on('error', reject);
        request.on('response', (response) => {
          response.setEncoding('utf8').on('data', resolve);
        });
      });
      await asked;
    });

    await expect(answer).resolves.toBe('late');
  });
});
