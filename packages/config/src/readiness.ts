/**
 * A service saying that it serves now, to the health check of the platform's image.
 *
 * Up is not ready: a service that is still reading its registry, or that fails while it does, is a
 * running process like any other. In the image each service's run script names a file in
 * `NEBULA_READY_FILE` and removes the one its last run left; the service makes it once it answers,
 * and an update keeps a new version only when every one of them is there.
 */
import { writeFileSync } from 'node:fs';

import type { EnvironmentSource } from './load.js';

/**
 * Says that this service serves now. Nothing outside the image, where no file is named.
 *
 * @param source - Where to read the file's name from. Defaults to the real process environment.
 */
export function notifyReady(source: EnvironmentSource = process.env): void {
  const file = source['NEBULA_READY_FILE'];

  if (file === undefined || file === '') {
    return;
  }

  try {
    writeFileSync(file, '');
  } catch {
    // A service that serves is not ended over saying so: the health check finds no file, and says
    // it is not ready.
  }
}
