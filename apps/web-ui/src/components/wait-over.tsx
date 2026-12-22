/**
 * A wait laid over what is on screen, for what opens over it and is not here yet: an entity's dialog,
 * the automation's editor over its list. What is under it stays, and can still be used.
 */
import { Loading } from '@nebulahome/ui';

/**
 * Renders the wait.
 *
 * @returns The mark, over all of the nearest positioned box.
 */
export function WaitOver() {
  return (
    <div className="pointer-events-none absolute inset-0 z-40 flex">
      {/* The veil comes late by itself: on the mark too, it would put out one that is already turning. */}
      <div aria-hidden="true" className="absolute inset-0 animate-loading-in bg-veil" />
      <Loading size="page" className="relative" />
    </div>
  );
}
