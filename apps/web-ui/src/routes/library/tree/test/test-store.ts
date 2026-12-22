/**
 * What the last block test said, block by block (§E12): the tag each block shows on the tree, the
 * light running round the ones being tried, the flash of the one that just finished, and the test
 * under way. Kept apart from the document: any edit of it lets all of this go, and so does opening
 * the editor again.
 */
import { create } from 'zustand';

import type { AutomationTestReply } from '@nebulahome/contracts';
import type { BlockStatusTone } from '@nebulahome/ui';

/** A block's tag after a test. */
export type TestTag = {
  readonly tone: BlockStatusTone;
  readonly label: string;

  /** Its tooltip: "A test does not wait", "In the last test". */
  readonly title?: string;

  /** Worked, failed or skipped, for the panel's note; checked for a trigger or condition. */
  readonly outcome: 'testing' | 'worked' | 'failed' | 'skipped' | 'checked';

  /** Why it failed. */
  readonly reason?: string;
};

/** A flash on a block that just finished: a new key each time. */
export type TestFlash = { readonly tone: 'success' | 'danger'; readonly key: number };

/** The test under way, or the last one. */
export type TestRun = {
  /** The block tested. */
  readonly id: string;

  /** The test's id, to stop it by. */
  readonly testId: string;

  /** Whether it is still going. */
  readonly isRunning: boolean;

  /** What the engine answered, once it has. */
  readonly reply: AutomationTestReply | null;
};

/** What the tests said. */
type TestState = {
  readonly tags: ReadonlyMap<string, TestTag>;
  readonly lights: ReadonlySet<string>;
  readonly flashes: ReadonlyMap<string, TestFlash>;
  readonly run: TestRun | null;

  /** Sets one block's tag. */
  readonly tag: (id: string, tag: TestTag | null) => void;

  /** Lights a block, or puts its light out. */
  readonly light: (id: string, isOn: boolean) => void;

  /** Flashes a block. */
  readonly flash: (id: string, tone: 'success' | 'danger') => void;

  /** Starts a test, forgetting the last one. */
  readonly start: (run: TestRun) => void;

  /** Says how the test under way ended. */
  readonly end: (reply: AutomationTestReply | null) => void;

  /** Forgets everything. */
  readonly reset: () => void;
};

/** No tags, lights or flashes. */
const NONE = { tags: new Map(), lights: new Set<string>(), flashes: new Map(), run: null };

/** A source of flash keys. */
let flashes = 0;

/** What the tests said. */
export const useTests = create<TestState>()((set) => ({
  ...NONE,

  /**
   * Sets one block's tag.
   *
   * @param id - The block.
   * @param tag - Its tag, or null for none.
   */
  tag: (id, tag) => {
    set((state) => {
      const tags = new Map(state.tags);

      if (tag === null) {
        tags.delete(id);
      } else {
        tags.set(id, tag);
      }

      return { tags };
    });
  },

  /**
   * Lights a block or puts its light out.
   *
   * @param id - The block.
   * @param isOn - Whether it is lit.
   */
  light: (id, isOn) => {
    set((state) => {
      const lights = new Set(state.lights);

      if (isOn) {
        lights.add(id);
      } else {
        lights.delete(id);
      }

      return { lights };
    });
  },

  /**
   * Flashes a block.
   *
   * @param id - The block.
   * @param tone - Worked or failed.
   */
  flash: (id, tone) => {
    flashes += 1;
    set((state) => ({ flashes: new Map(state.flashes).set(id, { tone, key: flashes }) }));
  },

  /**
   * Starts a test.
   *
   * @param run - The test.
   */
  start: (run) => {
    set({ ...NONE, run });
  },

  /**
   * Says how the test ended.
   *
   * @param reply - The engine's answer, or null when there was none.
   */
  end: (reply) => {
    set((state) => (state.run === null ? {} : { run: { ...state.run, isRunning: false, reply } }));
  },

  /** Forgets everything. */
  reset: () => {
    set(NONE);
  },
}));
