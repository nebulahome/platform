/**
 * Trying an alias's code before it is saved: a function run in the browser with some of what it
 * reads pretended, and the cases kept from such trials, run again before each save.
 *
 * It runs the same engine `core` does (`runFunction` in the contracts), so what a trial says is
 * what the alias will do.
 */
import {
  compile,
  runFunction,
  type AliasCase,
  type CodeHost,
  type EntityScalar,
  type JsonObject,
  type JsonValue,
} from '@nebulahome/contracts';

import { translate } from '@/i18n/messages';
import { BROWSER_ZONE } from '@/lib/time-zones';
import { fetchTelemetry } from '@/library/api';

/** The house a trial runs in: its time zone and its position. */
export type TrialHouse = {
  readonly timeZone: string;
  readonly position: { latitude: number; longitude: number } | null;
};

/** What a trial host reads beyond what is pretended. */
export type HostSources = {
  /** The values pretended, by entity id or `part.<key>`. */
  readonly pretend: Readonly<Record<string, JsonValue>>;
  readonly entity: (entityId: string) => EntityScalar | null;
  readonly field: (entityId: string, field: string) => unknown;
  readonly part: (key: string) => unknown;
  readonly available: (entityId: string) => boolean;
  readonly nameOf: (entityId: string) => string | null;
  readonly unitOf: (entityId: string) => string | null;
  readonly now: () => number;
  readonly house: TrialHouse;
};

/**
 * A host for a trial: what is pretended first, then the house as it is now.
 *
 * @param sources - The pretended values and the house.
 * @returns The host.
 */
export function trialHost(sources: HostSources): CodeHost {
  const { pretend } = sources;

  return {
    /**
     * An entity's value: pretended, or as it is now.
     *
     * @param entityId - The entity.
     * @returns Its value, or null.
     */
    entity: (entityId) => {
      if (entityId in pretend) {
        const value = pretend[entityId];

        return typeof value === 'number' || typeof value === 'boolean' || typeof value === 'string'
          ? value
          : null;
      }

      return sources.entity(entityId);
    },
    /**
     * One field of an entity: pretended, or as it is now.
     *
     * @param entityId - The entity.
     * @param field - The field.
     * @returns The field's value, or null.
     */
    field: (entityId, field) => {
      const key = `${entityId}.${field}`;

      return key in pretend ? pretend[key] : sources.field(entityId, field);
    },
    /**
     * Another part's value: pretended, or as it is now.
     *
     * @param key - The part.
     * @returns Its value.
     */
    part: (key) => {
      const pretended = `part.${key}`;

      return pretended in pretend ? pretend[pretended] : sources.part(key);
    },
    /**
     * Whether an entity reports.
     *
     * @param entityId - The entity.
     * @returns True when it does.
     */
    available: (entityId) =>
      entityId in pretend ? pretend[entityId] !== null : sources.available(entityId),
    /**
     * When an entity last changed: not known in a trial.
     *
     * @returns Null: a trial does not know.
     */
    lastChanged: () => null,
    nameOf: sources.nameOf,
    unitOf: sources.unitOf,
    /**
     * The time the trial runs at.
     *
     * @returns Milliseconds since the epoch.
     */
    now: sources.now,
    timeZone: sources.house.timeZone,
    /**
     * Where the house is.
     *
     * @returns Its position, or null.
     */
    position: () => sources.house.position,
    /**
     * A summary of an entity's readings over the last minutes.
     *
     * @param kind - Which summary.
     * @param entityId - The entity.
     * @param minutes - How far back.
     * @returns The summary, or null when there are no readings.
     */
    history: async (kind, entityId, minutes) => {
      const to = new Date(sources.now());
      const from = new Date(to.getTime() - minutes * 60_000);
      const points = await fetchTelemetry({ entityId, from, to }, '1m');
      const values = points.map((point) => point.value);

      if (values.length === 0) {
        return null;
      }

      switch (kind) {
        case 'avg':
          return values.reduce((sum, value) => sum + value, 0) / values.length;
        case 'min':
          return Math.min(...values);
        case 'max':
          return Math.max(...values);
        case 'change':
          return (values.at(-1) ?? 0) - (values[0] ?? 0);
      }
    },
    /**
     * Sends a request from the browser.
     *
     * @param request - The request.
     * @returns The reply.
     */
    http: async (request) => {
      const response = await fetch(request.url, {
        method: request.method,
        headers: request.headers,
        ...(request.body === null ? {} : { body: request.body }),
        signal: AbortSignal.timeout(request.timeoutMs),
      });

      return {
        status: response.status,
        headers: Object.fromEntries(
          [...response.headers].map(([name, value]) => [name.toLowerCase(), value]),
        ),
        text: await response.text(),
      };
    },
  };
}

/** A case run, as Save and the Cases bar show it. */
export type CaseRun = {
  readonly id: string;
  readonly name: string;
  readonly isPassing: boolean;

  /** "expected X, got Y", or the error. */
  readonly message: string;
};

/**
 * A value as Python writes it.
 *
 * @param value - The value.
 * @returns For example `"heat"`, `True`, `None`.
 */
export function pythonOf(value: JsonValue | undefined): string {
  if (value === null || value === undefined) {
    return 'None';
  }

  if (typeof value === 'boolean') {
    return value ? 'True' : 'False';
  }

  return JSON.stringify(value);
}

/**
 * A value typed to be pretended: JSON, or Python's True, False and None.
 *
 * @param text - What was typed.
 * @returns The value; the text itself when it is neither.
 */
export function readTyped(text: string): JsonValue {
  const trimmed = text.trim();
  const python: Record<string, JsonValue> = { True: true, False: false, None: null };

  if (trimmed in python) {
    return python[trimmed] ?? null;
  }

  try {
    return JSON.parse(trimmed) as JsonValue;
  } catch {
    return trimmed;
  }
}

/**
 * Runs one case of the code, alone: only what it pretends is there.
 *
 * @param code - The code.
 * @param entry - The case.
 * @param memory - The mem, when the case has none.
 * @returns How it went.
 */
export async function runCase(
  code: string,
  entry: AliasCase,
  memory: JsonObject,
): Promise<CaseRun> {
  const compiled = compile(code);

  if (!compiled.ok) {
    return {
      id: entry.id,
      name: entry.name,
      isPassing: false,
      message: compiled.problems[0]?.message ?? '',
    };
  }

  const result = await runFunction(compiled.program, entry.function, {
    host: trialHost({
      pretend: entry.inputs,
      /**
       * An entity's value: pretended, or as it is now.
       *
       * @returns Its value, or null.
       */
      entity: () => null,
      /**
       * One field of an entity: pretended, or as it is now.
       *
       * @returns The field's value, or null.
       */
      field: () => null,
      /**
       * Another part's value: pretended, or as it is now.
       *
       * @returns Its value.
       */
      part: () => null,
      /**
       * Whether an entity reports.
       *
       * @returns True when it does.
       */
      available: () => false,
      /**
       * An entity's name.
       *
       * @returns The name, or null.
       */
      nameOf: () => null,
      /**
       * An entity's unit.
       *
       * @returns The unit, or null.
       */
      unitOf: () => null,
      /**
       * The case's time, or now.
       *
       * @returns Milliseconds since the epoch.
       */
      now: () => entry.now?.getTime() ?? Date.now(),
      house: { timeZone: BROWSER_ZONE, position: null },
    }),
    mem: Object.keys(entry.mem).length > 0 ? entry.mem : memory,
    trace: false,
    trial: true,
  });

  if (result.kind !== 'value') {
    return {
      id: entry.id,
      name: entry.name,
      isPassing: false,
      message: result.error?.message ?? result.kind,
    };
  }

  const isPassing = JSON.stringify(result.value) === JSON.stringify(entry.expected);

  return {
    id: entry.id,
    name: entry.name,
    isPassing,
    message: isPassing
      ? ''
      : translate('aliasEditor.code.expected', 'expected {{expected}}, got {{got}}', {
          expected: pythonOf(entry.expected),
          got: pythonOf(result.value),
        }),
  };
}

/**
 * The cases that fail, for Save to ask first.
 *
 * @param code - The code.
 * @param cases - The cases.
 * @param memory - The alias's mem.
 * @returns The failing runs.
 */
export async function failingCases(
  code: string,
  cases: readonly AliasCase[],
  memory: JsonObject,
): Promise<CaseRun[]> {
  const runs = await Promise.all(cases.map(async (entry) => runCase(code, entry, memory)));

  return runs.filter((run) => !run.isPassing);
}

/**
 * The line that reads something, when the code keeps it in a name of its own.
 *
 * @param code - The code.
 * @param input - What it reads: an entity's id.
 * @returns The line, from 0, and the name; null when there is none.
 */
function assignmentOf(
  code: string,
  input: string,
): { readonly line: number; readonly name: string; readonly indent: string } | null {
  const pattern = new RegExp(
    `^(\\s+)([a-z_][a-z0-9_]*)\\s*=\\s*${input.replaceAll('.', '\\.')}\\s*$`,
    'u',
  );

  for (const [line, text] of code.split('\n').entries()) {
    const found = pattern.exec(text);

    if (found !== null) {
      return { line, indent: found[1] ?? '    ', name: found[2] ?? '' };
    }
  }

  return null;
}

/**
 * The code with a check for a device that is silent: right after the line that reads it, the
 * function gives no value instead of stopping.
 *
 * @param code - The code.
 * @param input - What was silent.
 * @returns The code; null when it keeps the reading in no name to check.
 */
export function withSilentCheck(code: string, input: string): string | null {
  const found = assignmentOf(code, input);

  if (found === null) {
    return null;
  }

  const { line, name, indent } = found;

  return code
    .split('\n')
    .toSpliced(line + 1, 0, `${indent}if ${name} is None:`, `${indent}    return None`)
    .join('\n');
}
