/**
 * Everything the flow draws, worked out once for all its pieces: the values with their last day,
 * the actions with what is wrong with them, and which are not saved yet.
 */
import { useMemo } from 'react';

import type { AliasPartDef } from '@nebulahome/contracts';

import { useSession } from '@/auth/session-store';
import { stableJson } from '@/lib/stable-json';
import { useEditPreview } from '@/library/use-alias-preview';
import { useCauseNames } from '@/library/use-cause-names';
import { useStateChanges } from '@/routes/dashboard/cards/use-card-history';
import {
  isActionEdited,
  useAliasChanges,
  type AliasChanges,
} from '@/routes/library/aliases/editor/alias-changes';
import { useAliasScope } from '@/routes/library/aliases/editor/alias-scope';
import { partId, partOfId, useAlias } from '@/routes/library/aliases/editor/alias-store';
import { partsOf, partTint, type FlowSource } from '@/routes/library/aliases/editor/flow/flow-face';
import type { PartTrace } from '@/routes/library/aliases/editor/flow/flow-pieces';
import { partTrack } from '@/routes/library/aliases/editor/flow/part-chart';

/** The flow, worked out. */
export type Flow = {
  readonly source: FlowSource;

  /** The values it has, in order. */
  readonly parts: readonly AliasPartDef[];

  /** The value that is chosen, and its colour. */
  readonly chosen: string | null;
  readonly tintOf: (def: AliasPartDef) => string;
  readonly traceOf: (def: AliasPartDef) => PartTrace | null;
  readonly changes: AliasChanges;
  readonly isPartEdited: (part: string) => boolean;
  readonly isActionEdited: (part: string, id: string) => boolean;
};

/**
 * Works the flow out.
 *
 * @returns What it draws.
 */
export function useFlow(): Flow {
  const scope = useAliasScope();
  const { detail, defs } = scope;
  const draft = useAlias((state) => state.draft);
  const saved = useAlias((state) => state.savedDraft);
  const selectedId = useAlias((state) => state.selectedId);
  const canReadHistory = useSession((state) => state.can)('history:read');
  const history = useStateChanges(detail.alias.entityId, '24h', canReadHistory);
  const causeOf = useCauseNames();
  const changes = useAliasChanges();
  const parts = useMemo(() => partsOf(defs, draft), [defs, draft]);
  const chosen = partOfId(selectedId);
  const chosenDef = parts.find((def) => def.key === chosen);
  const chosenConfig = chosen === null ? undefined : draft.parts[chosen];
  const isRedrawn =
    chosenDef?.kind === 'number' &&
    chosenConfig !== undefined &&
    chosenConfig.from !== 'stored' &&
    stableJson({ ...chosenConfig, actions: null }) !==
      stableJson({ ...(chosen === null ? undefined : saved.parts[chosen]), actions: null });
  // A source being edited is worked out over the same day, before it is saved.
  const edited = useEditPreview(isRedrawn ? chosenConfig : undefined);
  const traces = useMemo(() => {
    if (history === undefined) {
      return new Map<string, PartTrace>();
    }

    return new Map(
      parts.map((def) => [
        def.key,
        {
          ...partTrack(
            def,
            saved.parts[def.key],
            history.points,
            history.window,
            (point) => causeOf(point.context).label,
          ),
          window: history.window,
        },
      ]),
    );
  }, [parts, saved, history, causeOf]);

  return {
    source: { ...scope, draft },
    parts,
    chosen: chosenDef === undefined ? null : chosenDef.key,
    /**
     * The colour of a value.
     *
     * @param def - The value.
     * @returns A CSS colour.
     */
    tintOf: (def) => partTint(def, scope.entity?.domain ?? ''),
    /**
     * The last day of a value.
     *
     * @param def - The value.
     * @returns Its chart, or null while it is read.
     */
    traceOf: (def) => {
      const trace = traces.get(def.key);

      return trace === undefined
        ? null
        : def.key === chosen && isRedrawn
          ? { ...trace, edited }
          : trace;
    },
    changes,
    /**
     * Whether a value changed since the last save.
     *
     * @param part - Its key.
     * @returns True when it did.
     */
    isPartEdited: (part) => changes.changedIds.has(partId(part)),
    /**
     * Whether an action changed since the last save.
     *
     * @param part - The value it is of.
     * @param id - Its id.
     * @returns True when it did.
     */
    isActionEdited: (part, id) => isActionEdited(changes, draft, part, id),
  };
}
