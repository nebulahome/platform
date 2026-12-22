/**
 * In-memory snapshot of the house for resolving targets in `core`.
 *
 * Loaded from the database at startup and reloaded (debounced) whenever library events or
 * entity-directory mutations change areas, tags, entities, devices, or aliases. Overlapping
 * reloads serialize behind the in-flight load and run one trailing reload so a late read can
 * never overwrite a newer snapshot.
 */
import {
  houseChecks,
  membersOf as resolveMembersOf,
  missingOf,
  targetHouseOf,
  type References,
  type Target,
  type TargetHouse,
} from '@nebulahome/contracts';

/** Delay after the last reload request before reading the house again. */
export const HOUSE_RELOAD_DEBOUNCE_MS = 250;

/** Live house snapshot with debounced reload and change notifications. */
export class HouseIndex {
  readonly #load: () => Promise<TargetHouse>;
  readonly #onError: ((error: unknown) => void) | undefined;
  readonly #listeners = new Set<() => void>();
  #house: TargetHouse = targetHouseOf([], [], []);
  #timer: NodeJS.Timeout | undefined;
  #inFlight: Promise<void> | undefined;
  #reloadQueued = false;
  #isStopped = false;

  /**
   * Builds an empty house index backed by `load`.
   *
   * @param load - Reads a fresh house snapshot from storage.
   * @param onError - Optional handler for errors from debounced reloads.
   */
  public constructor(load: () => Promise<TargetHouse>, onError?: (error: unknown) => void) {
    this.#load = load;
    this.#onError = onError;
  }

  /**
   * The current house snapshot (empty until the first reload succeeds).
   *
   * @returns The snapshot.
   */
  public get house(): TargetHouse {
    return this.#house;
  }

  /**
   * Resolves the entity ids a target names in the current snapshot.
   *
   * @param target - Target to resolve.
   * @returns Matching entity ids.
   */
  public membersOf(target: Target): string[] {
    return resolveMembersOf(target, this.#house);
  }

  /**
   * Loads a fresh snapshot, swaps it in, and notifies every listener.
   *
   * Calls arriving while a reload is already running coalesce into one trailing reload so reads
   * never race out of order.
   *
   * @returns A promise that settles once the reload (and any queued trailing reload) finishes.
   */
  public reload(): Promise<void> {
    if (this.#isStopped) {
      return Promise.resolve();
    }

    if (this.#inFlight !== undefined) {
      this.#reloadQueued = true;

      return this.#inFlight;
    }

    const work = this.#runReload().finally(() => {
      this.#inFlight = undefined;
    });

    this.#inFlight = work;

    return work;
  }

  /**
   * Schedules a single reload `HOUSE_RELOAD_DEBOUNCE_MS` after the last call.
   */
  public scheduleReload(): void {
    if (this.#isStopped) {
      return;
    }

    if (this.#timer !== undefined) {
      clearTimeout(this.#timer);
    }

    this.#timer = setTimeout(() => {
      this.#timer = undefined;
      void this.reload().catch((error: unknown) => {
        this.#onError?.(error);
      });
    }, HOUSE_RELOAD_DEBOUNCE_MS);
    this.#timer.unref();
  }

  /**
   * Clears any pending debounce timer and prevents further reloads.
   */
  public stop(): void {
    this.#isStopped = true;
    this.#reloadQueued = false;

    if (this.#timer !== undefined) {
      clearTimeout(this.#timer);
      this.#timer = undefined;
    }
  }

  /**
   * Subscribes to house snapshot replacements.
   *
   * @param listener - Called after each reload swaps in the new snapshot.
   * @returns A function that unsubscribes the listener.
   */
  public onChange(listener: () => void): () => void {
    this.#listeners.add(listener);

    return () => {
      this.#listeners.delete(listener);
    };
  }

  /** Runs one reload and any trailing reload queued while it was in flight. */
  async #runReload(): Promise<void> {
    do {
      this.#reloadQueued = false;

      // Serialized intentionally so an earlier read cannot overwrite a later one.
      // eslint-disable-next-line no-await-in-loop -- see above
      const next = await this.#load();

      if (this.#isStopped) {
        return;
      }

      this.#house = next;

      for (const listener of [...this.#listeners]) {
        listener();
      }
    } while (this.#shouldContinueReload());
  }

  /**
   * Whether another reload was requested while the previous one was running.
   *
   * @returns True when a trailing reload should run.
   */
  #shouldContinueReload(): boolean {
    return this.#reloadQueued && !this.#isStopped;
  }
}

/**
 * What a document names and the house does not have, in words for a refusal.
 *
 * @param references - What it names.
 * @param house - The house.
 * @param hasEntity - Whether an entity is registered.
 * @returns `light.gone, area attic`; empty when nothing is missing.
 */
export function missingWords(
  references: References,
  house: TargetHouse,
  hasEntity: (entityId: string) => boolean,
): string {
  const missing = missingOf(references, { ...houseChecks(house), entity: hasEntity });

  return [
    ...missing.entities,
    ...missing.areas.map((key) => `area ${key}`),
    ...missing.tags.map((key) => `tag ${key}`),
  ].join(', ');
}
