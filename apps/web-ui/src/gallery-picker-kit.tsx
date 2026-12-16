/**
 * The gallery's picker kit: the parts the Areas and Tags pages and their pickers are built from,
 * each in every state it has. Development only.
 */
import { CheckMark } from '@nebulahome/ui';

/**
 * The box of a checkbox, without a checkbox: empty, ticked, partly ticked, and as a warning.
 *
 * @returns The sample.
 */
export function CheckMarkSample() {
  return (
    <div className="flex items-center gap-4">
      <CheckMark state={false} />
      <CheckMark state />
      <CheckMark state="mixed" />
      <CheckMark state tone="warning" />
      <CheckMark state="mixed" tone="warning" />
    </div>
  );
}
