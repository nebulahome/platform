/**
 * The first thing to try about a network location: whether anything answers on its port.
 *
 * A bare TCP connect, so "the server is off" and "the name is wrong" are told apart from "the
 * password is wrong" before a mount or a login is attempted - those take far longer to fail.
 */
import { connect } from 'node:net';

/** How long the server has to accept the connection. */
export const REACH_TIMEOUT_MS = 5000;

/** What a failed connect says in words, by the error's code. */
const REACH_PROBLEMS: readonly (readonly [RegExp, string])[] = [
  [
    /^(?:ENOTFOUND|EAI_AGAIN|EAI_NONAME)$/u,
    "The server's name could not be found; use its IP address.",
  ],
  [/^(?:ECONNREFUSED)$/u, 'The server refused the connection: nothing listens on that port.'],
  [/^(?:EHOSTUNREACH|ENETUNREACH|EHOSTDOWN)$/u, 'The server cannot be reached.'],
];

/**
 * Opens a TCP connection and closes it again.
 *
 * @param host - A name or an address.
 * @param port - The port.
 * @param timeoutMs - How long to wait for it to be accepted.
 * @returns How long it took, in milliseconds.
 * @throws {Error} When nothing answers, in words an owner can act on.
 */
export async function reachHost(
  host: string,
  port: number,
  timeoutMs: number = REACH_TIMEOUT_MS,
): Promise<number> {
  const startedAt = Date.now();

  return new Promise<number>((resolve, reject) => {
    const socket = connect({ host, port });

    socket.setTimeout(timeoutMs);
    socket.once('connect', () => {
      socket.destroy();
      resolve(Date.now() - startedAt);
    });
    socket.once('timeout', () => {
      socket.destroy();
      reject(
        new Error(`The server did not answer within ${String(Math.round(timeoutMs / 1000))} s.`),
      );
    });
    socket.once('error', (error: NodeJS.ErrnoException) => {
      socket.destroy();

      const code = error.code ?? '';
      const known = REACH_PROBLEMS.find(([pattern]) => pattern.test(code));

      reject(new Error(known === undefined ? error.message : `${known[1]} — ${error.message}`));
    });
  });
}
