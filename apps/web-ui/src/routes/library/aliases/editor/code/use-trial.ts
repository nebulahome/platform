/**
 * The trial of the alias's code as its editor holds it: what is pretended, the last run with its
 * path through the code, and the cases with how each went. Shared by the code, which draws the
 * path, and the panel beside it, which starts the runs.
 */
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import {
  aliasScalarFromState,
  compile,
  runFunction,
  type AliasCase,
  type EntityScalar,
  type JsonValue,
  type RunResult,
} from '@nebulahome/contracts';
import { toast } from '@nebulahome/ui';

import { translate } from '@/i18n/messages';
import { signalled } from '@/lib/signalled';
import { BROWSER_ZONE } from '@/lib/time-zones';
import { runCase, trialHost, type CaseRun, type TrialHouse } from '@/library/alias-trial';
import { fetchAutomationHouse, LIBRARY_QUERY_KEYS } from '@/library/api';
import { useAliasScope } from '@/routes/library/aliases/editor/alias-scope';
import { useAlias } from '@/routes/library/aliases/editor/alias-store';

/** A value the code reads: what it is now, and what is pretended in its place. */
export type TrialInput = {
  /** An entity's id, or `part.<key>`. */
  readonly key: string;
  readonly now: JsonValue;
  readonly isPretended: boolean;
  readonly value: JsonValue;
};

/** The trial, and what moves it. */
export type Trial = {
  readonly inputs: readonly TrialInput[];
  readonly pretend: (key: string, value: JsonValue) => void;
  readonly forget: (key: string) => void;

  /** The function the panel runs, and the last run. */
  readonly functionName: string | null;
  readonly result: (RunResult & { readonly function: string }) | null;
  readonly run: (name: string) => void;

  /** Puts back what the code read when it failed, and runs it. */
  readonly replay: () => void;

  /** Drops the last run: the code has changed under it. */
  readonly clear: () => void;

  readonly cases: ReadonlyMap<string, CaseRun>;
  readonly runCases: () => void;
  readonly loadCase: (entry: AliasCase) => void;
  readonly keepCase: () => void;
};

/**
 * Runs the alias's code in the browser.
 *
 * @param focus - The function the code was opened at.
 * @returns The trial.
 */
export function useTrial(focus: string | null): Trial {
  const { detail, defs, check, valueOf, house, isAnswering } = useAliasScope();
  const { alias } = detail;
  const { lastError, memory } = alias;
  const draft = useAlias((state) => state.draft);
  const edit = useAlias((state) => state.edit);
  const place = useQuery({
    queryKey: LIBRARY_QUERY_KEYS.automationHouse,
    queryFn: signalled(fetchAutomationHouse),
    retry: false,
  });
  const where: TrialHouse = place.data ?? { timeZone: BROWSER_ZONE, position: null };
  const [pretended, setPretended] = useState<Readonly<Record<string, JsonValue>>>(() =>
    lastError?.function == null ? {} : { ...lastError.inputs },
  );
  const [result, setResult] = useState<Trial['result']>(null);
  const [cases, setCases] = useState<ReadonlyMap<string, CaseRun>>(new Map());
  const bound = defs.map((def) => draft.parts[def.key]).find((config) => config?.from === 'code');
  const functionName =
    focus ?? result?.function ?? (bound?.from === 'code' ? bound.function : null);

  /**
   * What an entity says now.
   *
   * @param id - The entity.
   * @returns Its value, or null while it is silent.
   */
  const scalarOf = (id: string): EntityScalar | null =>
    isAnswering(id) ? (aliasScalarFromState(house.stateOf(id)) ?? null) : null;
  /**
   * What a part is now.
   *
   * @param key - The part.
   * @returns Its value, or null.
   */
  const partNow = (key: string): unknown => {
    const def = defs.find((each) => each.key === key);

    return def === undefined ? null : (valueOf(def) ?? null);
  };
  const inputs = [
    ...check.reads.entityIds.map((key) => ({ key, now: scalarOf(key) })),
    ...check.reads.parts.map((key) => ({
      key: `part.${key}`,
      now: partNow(key) as JsonValue,
    })),
  ].map((input): TrialInput => ({
    ...input,
    isPretended: input.key in pretended,
    value: input.key in pretended ? (pretended[input.key] ?? null) : input.now,
  }));

  /**
   * Runs a function with some of what it reads pretended.
   *
   * @param name - The function.
   * @param pretend - What is pretended.
   */
  const runWith = (name: string, pretend: Readonly<Record<string, JsonValue>>): void => {
    const compiled = compile(draft.code);

    if (!compiled.ok) {
      toast.error({
        title: translate('library.aliasCode.cannotRun', 'It cannot run'),
        message: compiled.problems[0]?.message ?? '',
      });

      return;
    }

    void runFunction(compiled.program, name, {
      host: trialHost({
        pretend,
        entity: scalarOf,
        /**
         * One field of an entity's state.
         *
         * @param id - The entity.
         * @param field - The field.
         * @returns What it holds, or null.
         */
        field: (id, field) => {
          const state = house.stateOf(id) as
            Readonly<Record<string, Readonly<Record<string, unknown>> | undefined>> | undefined;

          return (
            Object.values(state ?? {}).find((each) => each !== undefined && field in each)?.[
              field
            ] ?? null
          );
        },
        part: partNow,
        /**
         * Whether an entity has a value.
         *
         * @param id - The entity.
         * @returns True when it has.
         */
        available: (id) => scalarOf(id) !== null,
        /**
         * What an entity is called.
         *
         * @param id - The entity.
         * @returns Its name, or null.
         */
        nameOf: (id) => house.entityOf(id)?.name ?? null,
        /**
         * The unit of an entity.
         *
         * @param id - The entity.
         * @returns The unit, or null.
         */
        unitOf: (id) => house.entityOf(id)?.unitOfMeasurement ?? null,
        now: Date.now,
        house: where,
      }),
      mem: memory,
      trace: true,
      trial: true,
    }).then((ran) => {
      setResult({ ...ran, function: name });
    });
  };

  return {
    inputs,
    /**
     * Pretends an input is another value.
     *
     * @param key - The input.
     * @param value - The value.
     */
    pretend: (key, value) => {
      setPretended({ ...pretended, [key]: value });
    },
    /**
     * Goes back to what an input really is.
     *
     * @param key - The input.
     */
    forget: (key) => {
      setPretended(Object.fromEntries(Object.entries(pretended).filter(([each]) => each !== key)));
    },
    functionName,
    result,
    /**
     * Runs a function with what is pretended.
     *
     * @param name - The function.
     */
    run: (name) => {
      runWith(name, pretended);
    },
    /** Runs what failed in the house again, with the inputs it had. */
    replay: () => {
      if (lastError?.function != null) {
        setPretended({ ...lastError.inputs });
        runWith(lastError.function, lastError.inputs);
      }
    },
    /** Puts the answer away. */
    clear: () => {
      setResult(null);
    },
    cases,
    /** Runs every case. */
    runCases: () => {
      void Promise.all(draft.cases.map(async (entry) => runCase(draft.code, entry, memory))).then(
        (done) => {
          setCases(new Map(done.map((each) => [each.id, each])));
        },
      );
    },
    /**
     * Runs one case, with its inputs.
     *
     * @param entry - The case.
     */
    loadCase: (entry) => {
      setPretended({ ...entry.inputs });
      runWith(entry.function, entry.inputs);
    },
    /** Keeps the last run as a case. */
    keepCase: () => {
      if (result?.kind !== 'value') {
        return;
      }

      const taken = new Set(draft.cases.map((each) => each.id));
      let number = draft.cases.length + 1;

      while (taken.has(`case-${String(number)}`)) {
        number += 1;
      }

      const entry: AliasCase = {
        id: `case-${String(number)}`,
        name: translate('library.aliasCode.caseName', 'Case {{count}}', { count: number }),
        function: result.function,
        inputs: Object.fromEntries(inputs.map((input) => [input.key, input.value])),
        now: null,
        mem: memory,
        expected: result.value,
        fromFailureAt: lastError === null ? null : lastError.since,
      };

      edit((current) => ({ ...current, cases: [...current.cases, entry] }));
    },
  };
}
