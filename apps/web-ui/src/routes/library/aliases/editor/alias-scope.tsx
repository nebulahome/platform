/**
 * What everything drawn in the alias editor reads besides what is being written: the alias as the
 * server has it, its parts, what each is now, the house around it, and what this person may do.
 */
import { createContext, useContext, useMemo, type ReactNode } from 'react';

import {
  aliasCodeExpectation,
  aliasPartIssues,
  aliasType,
  checkCode,
  type AliasActionLastRun,
  type AliasCustomField,
  type AliasDetail,
  type AliasPartDef,
  type AliasPartIssue,
  type AliasParts,
  type CapabilityState,
  type CheckResult,
  type EntityView,
} from '@nebulahome/contracts';

import { useSession } from '@/auth/session-store';
import { useInstalledPackages } from '@/extensions/use-packages';
import type { AliasDraft } from '@/library/alias-draft';
import { aliasDefs, aliasReading, partValueOf } from '@/library/alias-model';
import { entityScopesOf } from '@/library/entity-control';
import type { ReadingEntity } from '@/library/reading-format';
import { useLive } from '@/live/live-store';
import { useAlias } from '@/routes/library/aliases/editor/alias-store';
import { useEditorHouse, type EditorHouse } from '@/routes/library/automation/editor-house';

/** What the editor's pieces read. */
export type AliasScope = {
  /** The alias as last read. */
  readonly detail: AliasDetail;

  /** Its parts, the ones it does not have included. */
  readonly defs: readonly AliasPartDef[];

  /** The entity it is, once the house is read. */
  readonly entity: EntityView | undefined;
  readonly state: CapabilityState | undefined;

  /** The fields of a package's own type, which only the package knows. */
  readonly customFields: readonly AliasCustomField[] | undefined;

  /** What the API would refuse in some parts. */
  readonly issuesOf: (parts: AliasParts) => readonly AliasPartIssue[];

  /** What a part is now, as the house last heard. */
  readonly valueOf: (def: AliasPartDef) => unknown;

  /** What its own number is written from. */
  readonly reading: ReadingEntity;

  readonly house: EditorHouse;

  /** Whether an entity answers; true while nothing says otherwise. */
  readonly isAnswering: (entityId: string) => boolean;

  /** The code being written, checked. */
  readonly check: CheckResult;

  /** Whether the setup, and the code in it, may be changed here. */
  readonly canWrite: boolean;
  readonly canCode: boolean;

  /** Whether this person may set it. */
  readonly canControl: boolean;

  /** How an action went the last time. */
  readonly lastRun: (part: string, action: string) => AliasActionLastRun | undefined;
};

const ScopeContext = createContext<AliasScope | null>(null);

/**
 * What the editor's pieces read.
 *
 * @returns The scope.
 * @throws {Error} Outside an editor.
 */
export function useAliasScope(): AliasScope {
  const scope = useContext(ScopeContext);

  if (scope === null) {
    throw new Error('useAliasScope is used outside an alias editor');
  }

  return scope;
}

/**
 * Checks an alias's code against the parts that come from it.
 *
 * @param draft - The alias.
 * @param defs - Its parts.
 * @param isKnown - Whether the house has an entity.
 * @returns What the checker found.
 */
export function checkAliasCode(
  draft: Pick<AliasDraft, 'code' | 'parts'>,
  defs: readonly AliasPartDef[],
  isKnown: (entityId: string) => boolean,
): CheckResult {
  return checkCode(draft.code, {
    parts: defs.flatMap((def) => {
      const config = draft.parts[def.key];

      return config?.from === 'code'
        ? [
            {
              key: def.key,
              functionName: config.function,
              expectation: aliasCodeExpectation(def, config),
            },
          ]
        : [];
    }),
    knownEntity: isKnown,
    partKeys: Object.keys(draft.parts),
  });
}

/**
 * Works out what the editor's pieces read, and hands it to them.
 *
 * @param props - The alias as last read, and what it wraps.
 * @param props.detail - The alias.
 * @param props.children - The editor.
 * @returns The provider.
 */
export function AliasScopeProvider(props: {
  readonly detail: AliasDetail;
  readonly children: ReactNode;
}) {
  const { detail, children } = props;
  const { alias } = detail;
  const house = useEditorHouse();
  const readings = useLive((state) => state.readings);
  const can = useSession((state) => state.can);
  const { packages } = useInstalledPackages();
  const code = useAlias((state) => state.draft.code);
  const parts = useAlias((state) => state.draft.parts);
  const display = useAlias((state) => state.draft.display);
  const { customType, behavesAs, entityId } = alias;

  const { defs, issuesOf, customFields } = useMemo(() => {
    const fields =
      customType === null
        ? undefined
        : (packages
            .find((each) => each.id === customType.packageId)
            ?.entityTypes.find((each) => each.id === customType.type)?.state as
            readonly AliasCustomField[] | undefined);

    return {
      defs: aliasDefs(behavesAs, fields),
      customFields: fields,
      /**
       * What the API would refuse in some parts.
       *
       * @param some - The parts.
       * @returns The problems.
       */
      issuesOf: (some: AliasParts) => aliasPartIssues(aliasType(behavesAs), some, fields),
    };
  }, [behavesAs, customType, packages]);
  const { entityOf, isPending } = house;
  const check = useMemo(
    () => checkAliasCode({ code, parts }, defs, (id) => isPending || entityOf(id) !== undefined),
    [code, parts, defs, isPending, entityOf],
  );
  const canWrite = can('alias:write');
  const entity = house.entityOf(entityId);
  const state = house.stateOf(entityId);

  const scope: AliasScope = {
    detail,
    defs,
    customFields,
    issuesOf,
    entity,
    state,
    /**
     * What a part is now.
     *
     * @param def - The part.
     * @returns Its value, or undefined.
     */
    valueOf: (def) => partValueOf(def, state),
    reading: aliasReading(display, entity),
    house,
    /**
     * Whether an entity answers.
     *
     * @param id - The entity.
     * @returns False once its adapter has said it does not.
     */
    isAnswering: (id) => readings[id]?.isAvailable ?? house.entityOf(id)?.isAvailable ?? true,
    check,
    canWrite,
    canCode: canWrite && detail.developerMode,
    canControl:
      entity !== undefined &&
      can(
        'entity:control',
        entityScopesOf(
          entity,
          house.tags,
          house.devices.find((device) => device.id === entity.deviceId)?.tagIds,
        ),
      ),
    /**
     * How an action went the last time.
     *
     * @param part - The value it is of.
     * @param action - Its id.
     * @returns The run, or undefined when it never ran.
     */
    lastRun: (part, action) =>
      detail.lastActionRuns.find((run) => run.part === part && run.actionId === action),
  };

  return <ScopeContext value={scope}>{children}</ScopeContext>;
}
