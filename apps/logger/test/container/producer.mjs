/** Writes numbered lines with the platform's own logger: a gap or a repeat can be counted. */
import fs from 'node:fs';

import { createLogger } from '/app/packages/logging/dist/index.js';

const perSecond = Number(process.env.RATE ?? 100);
const counter = '/tmp/producer-seq';
// Warnings: what a house lets out to `docker logs` without a word from its owner.
const logger = createLogger({ service: 'producer', version: '0.0.0', level: 'info' });
let seq = fs.existsSync(counter) ? Number(fs.readFileSync(counter, 'utf8')) : 0;

setInterval(() => {
  for (let index = 0; index < perSecond / 10; index += 1) {
    logger.warn({ seq: (seq += 1) }, 'tick');
  }

  fs.writeFileSync(counter, String(seq));
}, 100);
