import type { IncomingMessage } from 'node:http';

import { describe, expect, it } from 'vitest';

import { lastForwardedFor, TrustedProxies } from './trusted-proxies.js';

/**
 * A call as Node hands it over.
 *
 * @param socket - The address on its socket.
 * @param headers - Its headers.
 * @returns The call.
 */
function call(socket: string, headers: Record<string, string>): IncomingMessage {
  const peer: Partial<IncomingMessage['socket']> = { remoteAddress: socket };
  const raw: Partial<IncomingMessage> = { socket: peer as IncomingMessage['socket'], headers };
  return raw as IncomingMessage;
}

describe('TrustedProxies', () => {
  it('trusts Nebula’s proxy on loopback, and only as the socket', () => {
    const proxies = new TrustedProxies();
    expect(proxies.trusts('127.0.0.1', 0)).toBe(true);
    expect(proxies.trusts('::ffff:127.0.0.1', 0)).toBe(true);
    // A caller writing 127.0.0.1 in its own list is not the proxy.
    expect(proxies.trusts('127.0.0.1', 1)).toBe(false);
    expect(proxies.trusts('192.168.1.5', 1)).toBe(false);
  });

  it('trusts the proxy when a host rule makes it come from one of the machine’s own addresses', () => {
    // A bare `POSTROUTING -j MASQUERADE` on the host rewrites loopback to the machine's main address.
    const proxies = new TrustedProxies(() => ['127.0.0.1', '192.168.178.79', 'fe80::1']);
    expect(proxies.trusts('192.168.178.79', 0)).toBe(true);
    expect(proxies.trusts('::ffff:192.168.178.79', 0)).toBe(true);
    // Only as the socket, and never another machine of the network.
    expect(proxies.trusts('192.168.178.79', 1)).toBe(false);
    expect(proxies.trusts('192.168.178.83', 0)).toBe(false);

    const counted = new TrustedProxies(() => ['192.168.178.79']);
    for (let i = 0; i < 30; i += 1) {
      counted.prepare(
        call('192.168.178.79', { 'x-forwarded-for': '192.168.178.80, 192.168.178.83' }),
      );
    }
    // The proxy's list was read: the machine behind it is counted for the suggestion, not the host.
    expect(counted.suggestion()?.address).toBe('192.168.178.83');
  });

  it('trusts the machines the owner added, an address or a range', () => {
    const proxies = new TrustedProxies();
    proxies.set([
      { address: '192.168.1.5', header: 'x-forwarded-for', name: 'nginx on the NAS' },
      { address: '173.245.48.0/20', header: 'cf-connecting-ip', name: 'Cloudflare' },
    ]);
    expect(proxies.trusts('192.168.1.5', 1)).toBe(true);
    expect(proxies.trusts('173.245.50.1', 1)).toBe(true);
    expect(proxies.trusts('192.168.1.6', 1)).toBe(false);
  });

  it('reads CF-Connecting-IP and Forwarded only from a tunnel trusted for them', () => {
    const proxies = new TrustedProxies();
    proxies.set([
      { address: '192.168.1.5', header: 'cf-connecting-ip', name: 'cloudflared' },
      { address: '192.168.1.6', header: 'forwarded', name: 'traefik' },
    ]);
    const cf = call('127.0.0.1', {
      'x-forwarded-for': '192.168.1.5',
      'cf-connecting-ip': '203.0.113.7',
    });
    proxies.prepare(cf);
    expect(cf.headers['x-forwarded-for']).toBe('203.0.113.7, 192.168.1.5');

    const forwarded = call('127.0.0.1', {
      'x-forwarded-for': '6.6.6.6, 192.168.1.6',
      forwarded: 'for=6.6.6.6, for="[2001:db8::7]:4711"',
    });
    proxies.prepare(forwarded);
    expect(forwarded.headers['x-forwarded-for']).toBe('2001:db8::7, 192.168.1.6');

    // From an address that is no trusted tunnel, the header a caller wrote is left alone.
    const spoof = call('127.0.0.1', {
      'x-forwarded-for': '203.0.113.9',
      'cf-connecting-ip': '192.168.1.20',
    });
    proxies.prepare(spoof);
    expect(spoof.headers['x-forwarded-for']).toBe('203.0.113.9');
  });

  it('suggests a machine of your network whose calls nearly all say who is behind them', () => {
    const proxies = new TrustedProxies();
    for (let i = 0; i < 25; i += 1) {
      proxies.prepare(
        call('127.0.0.1', { 'x-forwarded-for': `203.0.113.${String(i)}, 192.168.1.5` }),
      );
    }
    proxies.prepare(call('127.0.0.1', { 'x-forwarded-for': '192.168.1.20' }));
    expect(proxies.suggestion()).toMatchObject({
      address: '192.168.1.5',
      header: 'x-forwarded-for',
      requests: 25,
    });
    proxies.set([{ address: '192.168.1.5', header: 'x-forwarded-for', name: 'nginx' }]);
    expect(proxies.suggestion()).toBeNull();
  });
});

describe('lastForwardedFor', () => {
  it('reads the last for= of a Forwarded header', () => {
    expect(lastForwardedFor('for=192.0.2.60;proto=http;by=203.0.113.43')).toBe('192.0.2.60');
    expect(lastForwardedFor('for=192.0.2.43, for="[2001:db8:cafe::17]:4711"')).toBe(
      '2001:db8:cafe::17',
    );
    expect(lastForwardedFor('for=unknown')).toBeNull();
    expect(lastForwardedFor('')).toBeNull();
  });
});
