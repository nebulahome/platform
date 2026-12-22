/** One of each kind of secret, written the ways the platform could write them. */
import { createLogger } from '/app/packages/logging/dist/index.js';

const logger = createLogger({ service: 'samples', version: '0.0.0', level: 'info' });

logger.warn({ password: 'PLAIN-root' }, 'root key');
logger.warn({ a: { b: { c: { apiKey: 'PLAIN-deep', access_token: 'PLAIN-snake' } } } }, 'deep');
logger.warn({ list: [{ userPassword: 'PLAIN-array' }] }, 'array');
logger.warn({ url: 'nats://nebula:PLAIN-url@127.0.0.1:4223' }, 'url');
logger.warn({ header: 'Bearer PLAIN-bearer0a1b2c3d' }, 'bearer');
logger.warn({ err: new Error('login failed: password=PLAIN-text') }, 'error text');
logger.warn({ jwtish: 'eyJhbGciOi.eyJzdWIiOi.PLAIN-jwt' }, 'jwt');
logger.warn({ entityId: 'lock.front_door' }, 'Lock did not answer');
console.error('warning: library text with token: PLAIN-library');
// What once stopped every line behind it: Postgres writes the first itself.
console.log(
  String.raw`{"level":"info","msg":"escape","detail":"\\u0000 cannot be converted to text"}`,
);
console.log(`{"level":"info","msg":"deep","a":${'['.repeat(5000)}${']'.repeat(5000)}}`);
setInterval(() => {}, 1 << 30);
