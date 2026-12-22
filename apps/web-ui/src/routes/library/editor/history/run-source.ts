/**
 * The runs of a document - an automation's runs, the times a scene was applied - as History and
 * the dock of a run read them, whatever a run is made of.
 */
import type { ReactNode } from 'react';

import type { RunStripRun } from '@nebulahome/ui';

import type { RunOutcome } from '@/lib/run-outcome';

/** What every run says of itself. */
export type EditorRun = {
  readonly id: string;

  /** When it started. */
  readonly time: Date;

  /** How long it took; null while it is not known. */
  readonly durationMs: number | null;
};

/** One way of narrowing History. */
export type RunFilter<TRun> = {
  readonly value: string;

  /** Its button: "Failed". */
  readonly label: string;

  /** The word after the count: "3 runs · failed". */
  readonly inCount: string;

  /** Whether it keeps a run. */
  readonly test: (run: TRun) => boolean;
};

/** The runs, and how each reads. */
export type RunSource<TRun extends EditorRun> = {
  /** The runs read so far, newest first. */
  readonly runs: readonly TRun[];

  /** Whether the first ones are still to come. */
  readonly isPending: boolean;

  /** Why there are none, when they could not be read. */
  readonly error?: unknown;

  /** Whether they are being read, for the first time or again. */
  readonly isFetching: boolean;

  /** Whether older ones are left to read, and reading them. */
  readonly hasMore: boolean;
  readonly isLoadingMore: boolean;
  readonly loadMore: () => void;

  /** The filters after All. */
  readonly filters: readonly RunFilter<TRun>[];

  /** What All leaves to its own filter, too much to read among the rest; nothing when not given. */
  readonly isOnlyFiltered?: (run: TRun) => boolean;

  /** How it went, in a word and a colour. */
  readonly outcomeOf: (run: TRun) => RunOutcome;

  /** Its bar in the dock's strip. */
  readonly barOf: (run: TRun) => RunStripRun['result'];

  /** What started it, in a line; its error, where a list has room for one line only. */
  readonly lineOf: (run: TRun) => string;
  readonly errorOf?: (run: TRun) => string | null;

  /** What its row opens into; null for one whose row says it all. */
  readonly detailOf: (run: TRun) => ReactNode;

  /** "3 entries", for a source of more than runs. */
  readonly countWords?: (count: number) => string;

  /** What History says instead of runs: the document was never saved, or they may not be read. */
  readonly notSaved?: string | undefined;
};
