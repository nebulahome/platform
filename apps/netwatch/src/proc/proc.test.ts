import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { inRanges, parseFibTrie, parseInet6, parseRoutes, rangeSet, readHome } from './home.js';
import { ownerOf, parseFdListing, parseProcNet, procAddress, readSocketInodes } from './sockets.js';

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

describe('/proc/net', () => {
  it('reads addresses in the machine’s byte order', () => {
    expect(procAddress('0100007F')).toBe('127.0.0.1');
    expect(procAddress('0A01A8C0')).toBe('192.168.1.10');
    expect(procAddress('B80D0120000000000000000001000000')).toBe('2001:db8::1');
    expect(procAddress('zz')).toBeNull();
  });

  it('reads the socket tables', () => {
    const text = [
      '  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode',
      '   0: 00000000:20FB 00000000:0000 0A 00000000:00000000 00:00000000 00000000     0        0 4242 1 0 100 0 0 10 0',
      '   1: 0A01A8C0:C738 067952C8:01BB 01 00000000:00000000 00:00000000 00000000  1000        0 4343 1 0 20 4 30 10 -1',
    ].join('\n');
    expect(parseProcNet(text, 'tcp')).toEqual([
      {
        protocol: 'tcp',
        local: '0.0.0.0',
        localPort: 8443,
        remote: '0.0.0.0',
        remotePort: 0,
        state: '0A',
        inode: 4242,
      },
      {
        protocol: 'tcp',
        local: '192.168.1.10',
        localPort: 51000,
        remote: '200.82.121.6',
        remotePort: 443,
        state: '01',
        inode: 4343,
      },
    ]);
  });

  it('reads your network', () => {
    expect(
      parseRoutes(
        'Iface\tDestination\tGateway \tFlags\tRefCnt\tUse\tMetric\tMask\t\tMTU\tWindow\tIRTT\n' +
          'eth0\t00000000\t0101A8C0\t0003\t0\t0\t0\t00000000\t0\t0\t0\n' +
          'eth0\t0001A8C0\t00000000\t0001\t0\t0\t0\t00FFFFFF\t0\t0\t0\n' +
          // A VPN that splits the default route in halves: not the house.
          'tun0\t00000080\t00000000\t0001\t0\t0\t0\t00000080\t0\t0\t0\n',
      ),
    ).toEqual(['192.168.1.0/24']);
    expect(parseInet6('2a0e0001000200030000000000000010 02 40 00 80 eth0\n')).toEqual({
      addresses: ['2a0e:1:2:3::10'],
      networks: ['2a0e:1:2:3::/64'],
    });
    expect(
      parseFibTrie(
        'Local:\n  +-- 0.0.0.0/0 3 0 5\n     |-- 192.168.1.10\n        /32 host LOCAL\n     |-- 192.168.1.255\n        /32 link BROADCAST\n',
      ),
    ).toEqual(['192.168.1.10']);
    const home = rangeSet(['192.168.1.0/24', '2a0e:1:2:3::/64']);
    expect(inRanges(home, '192.168.1.77')).toBe(true);
    expect(inRanges(home, '2a0e:1:2:3::99')).toBe(true);
    expect(inRanges(home, '8.8.8.8')).toBe(false);
  });

  it('reads a fake /proc whole', async () => {
    const proc = await mkdtemp(join(tmpdir(), 'netwatch-proc-'));
    dirs.push(proc);
    await mkdir(join(proc, 'net'));
    await writeFile(join(proc, 'net', 'route'), 'Iface\tDestination\tGateway\n');
    await writeFile(join(proc, 'net', 'fib_trie'), '     |-- 10.0.0.2\n        /32 host LOCAL\n');
    const home = await readHome(proc);
    expect(home.local).toEqual(['10.0.0.2']);
    expect(home.ranges).toContain('100.64.0.0/10');
  });
});

describe('who owns a socket', () => {
  it('finds the inode among the descriptors and the service among the ancestors', async () => {
    const proc = await mkdtemp(join(tmpdir(), 'netwatch-proc-'));
    dirs.push(proc);
    const process = async (pid: number, ppid: number, argv: string[], sockets: number[] = []) => {
      await mkdir(join(proc, String(pid), 'fd'), { recursive: true });
      await writeFile(
        join(proc, String(pid), 'stat'),
        `${String(pid)} (some (odd) name) S ${String(ppid)} 1 1`,
      );
      await writeFile(join(proc, String(pid), 'cmdline'), `${argv.join('\0')}\0`);
      await Promise.all(
        sockets.map((inode, fd) =>
          symlink(`socket:[${String(inode)}]`, join(proc, String(pid), 'fd', String(fd))).catch(
            () => undefined,
          ),
        ),
      );
    };
    await process(50, 1, ['s6-supervise', 'hub']);
    await process(51, 50, ['node', 'dist/main.js'], [9001]);
    await process(60, 1, ['s6-supervise', 'packet-manager']);
    await process(61, 60, ['node', '/app/runner.js', '/data/packages/music/dist/index.js'], [9002]);

    const inodes = await readSocketInodes(proc);
    // Windows without the right to make symbolic links: the descriptors can't be faked there.
    if (inodes.size > 0) {
      expect(inodes.get(9001)).toBe(51);
    }
    expect(await ownerOf(proc, 51)).toBe('hub');
    expect(await ownerOf(proc, 61)).toBe('package:music');
    expect(await ownerOf(proc, 999)).toBeNull();
  });
});

describe('parseFdListing', () => {
  it('reads the sockets of a listing made as another user', () => {
    const text = [
      '/proc/651/fd:',
      'total 0',
      'lr-x------    1 nebula   nebula          64 Nov 30 11:50 0 -> /dev/null',
      'lrwx------    1 nebula   nebula          64 Nov 30 11:50 21 -> socket:[26731]',
      '',
      '/proc/660/fd:',
      'lrwx------    1 nebula-a nebula-a        64 Nov 30 11:50 3 -> socket:[30001]',
      'lrwx------    1 nebula-a nebula-a        64 Nov 30 11:50 4 -> anon_inode:[eventpoll]',
    ].join('\n');
    expect(parseFdListing(text)).toEqual(
      new Map([
        [26731, 651],
        [30001, 660],
      ]),
    );
    expect(parseFdListing('ls: /proc/9/fd: Permission denied')).toEqual(new Map());
  });
});
