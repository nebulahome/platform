/** Creates an automation under a key nobody has (`free-key.ts`). */
import type { AutomationCreate, AutomationView } from '@nebulahome/contracts';

import { createAutomation } from '@/library/api';
import { withFreeKey } from '@/library/free-key';

/**
 * Creates the automation, stepping its key past every one taken.
 *
 * @param body - What to create.
 * @param create - Sends one create; the API's by default.
 * @returns The automation created.
 * @throws {ApiError} When the API refuses it for any reason but a taken key, or every key tried
 * is taken.
 */
export async function createWithFreeKey(
  body: AutomationCreate,
  create: (body: AutomationCreate) => Promise<AutomationView> = createAutomation,
): Promise<AutomationView> {
  return withFreeKey(body, create);
}
