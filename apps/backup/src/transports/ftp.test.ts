/**
 * Signing in to an FTP location, against a server on this machine that speaks just enough FTP:
 * the greeting, USER and PASS, and the commands a session sets itself up with.
 */
import { createServer, type Server, type Socket } from 'node:net';
import { Readable } from 'node:stream';

import { afterEach, describe, expect, it } from 'vitest';

import { openFtp, type FtpTarget } from './ftp.js';

let server: Server | null = null;

/** What the server was sent, line by line. */
let received: string[] = [];

afterEach(async () => {
  const open = server;

  server = null;
  await new Promise<void>((resolve) => {
    if (open === null) {
      resolve();
    } else {
      open.close(() => {
        resolve();
      });
    }
  });
});

/**
 * Answers one command the way a plain FTP server would.
 *
 * @param socket - The control connection.
 * @param line - The command.
 * @param password - The password it accepts.
 */
function answer(socket: Socket, line: string, password: string): void {
  const [command = '', ...rest] = line.split(' ');
  const argument = rest.join(' ');

  switch (command.toUpperCase()) {
    case 'USER':
      socket.write('331 Password please\r\n');
      break;
    case 'PASS':
      socket.write(argument === password ? '230 Welcome\r\n' : '530 Login incorrect\r\n');
      break;
    case 'FEAT':
      socket.write('211-Features:\r\n UTF8\r\n211 End\r\n');
      break;
    case 'PWD':
      socket.write('257 "/" is the current directory\r\n');
      break;
    case 'QUIT':
      socket.write('221 Bye\r\n');
      break;
    default:
      socket.write('200 Done\r\n');
  }
}

/**
 * Starts the fake server.
 *
 * @param password - The password it accepts.
 * @returns A target that points at it.
 */
async function listen(password: string): Promise<FtpTarget> {
  received = [];
  server = createServer((socket) => {
    let pending = '';

    socket.write('220 Fake FTP\r\n');
    socket.on('data', (chunk) => {
      pending += chunk.toString('utf8');

      for (let end = pending.indexOf('\r\n'); end >= 0; end = pending.indexOf('\r\n')) {
        const line = pending.slice(0, end);

        pending = pending.slice(end + 2);
        received.push(line);
        answer(socket, line, password);
      }
    });
    socket.on('error', () => undefined);
  });

  await new Promise<void>((resolve) => {
    server?.listen(0, '127.0.0.1', resolve);
  });

  const address = server.address();

  return {
    host: '127.0.0.1',
    port: typeof address === 'object' && address !== null ? address.port : 0,
    security: 'none',
    allowSelfSigned: false,
    path: '',
    username: 'robin',
    password,
  };
}

describe('openFtp', () => {
  it('signs in with the user and password it is given', async () => {
    const target = await listen('s3cret');
    const session = await openFtp(target, 2000);

    await session.close();

    expect(received).toContain('USER robin');
    expect(received).toContain('PASS s3cret');
  });

  it('says the user or password was turned down, and what the server said', async () => {
    const target = await listen('s3cret');

    await expect(openFtp({ ...target, password: 'wrong' }, 2000)).rejects.toThrow(
      /turned down the user or password.*Login incorrect/u,
    );
  });

  it('sends an empty password as it is for a user, and signs a guest in as anonymous', async () => {
    const empty = await listen('');

    await (await openFtp({ ...empty, password: '' }, 2000)).close();
    expect(received).toContain('PASS ');

    const guest = await listen('anonymous@');

    await (await openFtp({ ...guest, username: '', password: '' }, 2000)).close();
    expect(received).toContain('USER anonymous');
    expect(received).toContain('PASS anonymous@');
  });

  it('sends nothing for a run that was cancelled before the write began', async () => {
    const session = await openFtp(await listen('s3cret'), 2000);

    received = [];
    await expect(
      session.write(
        'nebulahome-20261201T030000Z-aaaaaaaa.nhbk',
        Readable.from([Buffer.from('sealed')]),
        AbortSignal.abort(),
      ),
    ).rejects.toThrow(/aborted/u);
    expect(received).toEqual([]);
    await session.close();
  });

  it('says so when nothing answers on the port', async () => {
    const target = await listen('x');

    await new Promise<void>((resolve) => {
      server?.close(() => {
        resolve();
      });
    });
    server = null;

    await expect(openFtp(target, 2000)).rejects.toThrow(/ECONNREFUSED/u);
  });
});
