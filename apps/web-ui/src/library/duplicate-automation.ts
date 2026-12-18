/**
 * A copy of an automation, made client-side: named "{{name}} (copy)" - "(copy) 2" and on when that
 * is taken - under a key nobody has, and off, so the two do not run twice (AT23). The list's
 * Duplicate and the editor's make it the same way.
 */
import type { AutomationView } from '@nebulahome/contracts';

import { translate } from '@/i18n/messages';
import { draftFrom, toCreate, toKey } from '@/library/automation-draft';
import { createWithFreeKey } from '@/library/create-automation';

/**
 * Creates the copy.
 *
 * @param automation - The automation, as saved.
 * @param takenNames - The names the house's automations already have.
 * @returns The copy, and the name it got.
 * @throws {Error} When the automation does not make a valid copy, or the API refuses it.
 */
export async function duplicateAutomation(
  automation: AutomationView,
  takenNames: ReadonlySet<string>,
): Promise<{ readonly copy: AutomationView; readonly name: string }> {
  const base = translate('automationList.copyName', '{{name}} (copy)', { name: automation.name });
  let name = base;

  for (let suffix = 2; takenNames.has(name); suffix += 1) {
    name = `${base} ${String(suffix)}`;
  }

  const body = toCreate({ ...draftFrom(automation), name, key: toKey(name), isEnabled: false });

  if (!body.ok) {
    throw new Error(body.problems.join(' '));
  }

  return { copy: await createWithFreeKey(body.body), name };
}
