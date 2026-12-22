/**
 * Where the interface lends an extension - a package, an integration's cards - its implementation
 * of the hooks and components the SDKs forward to: `globalThis.__nebula`, which the interface sets
 * before it imports an extension's module.
 *
 * Each module is there under its major version - `@nebulahome/ui/hooks@2` - so an extension built
 * against contract 3 never runs against an interface that implements 2. A member an extension uses
 * that the interface lacks - one built against a newer minor - is named when it is called, with
 * the contract version it needs. The contract's version is its own, independent of either SDK's:
 * both SDKs forward to the same modules.
 */

/** The version of the contract the SDKs' forwarders are written against: `<major>.<minor>`. */
export const UI_CONTRACT_VERSION = '2.3';

/**
 * The first version of this major: what every member lent from the start needs. A member added
 * later says the version that added it (`lent('RoomField', '2.1')`).
 */
export const UI_CONTRACT_BASE = '2.0';

/** The key of the interface's implementation of the hooks both SDKs share. */
export const UI_HOOKS_MODULE = '@nebulahome/ui/hooks@2';

/** The key of the interface's implementation of the components both SDKs share. */
export const UI_COMPONENTS_MODULE = '@nebulahome/ui/components@2';

/** What the interface puts on `globalThis`. */
export type NebulaGlobal = {
  /** The contract version the interface implements, `2.3`. */
  readonly contract: string;

  /** What it lends, by module key: React, its DOM renderer and JSX runtime, and the contract's. */
  readonly modules: Readonly<Record<string, unknown>>;
};

/**
 * Says whether a value is a record.
 *
 * @param value - The value.
 * @returns True for a non-null object.
 */
function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}

/**
 * The contract version the interface implements, as it says.
 *
 * @returns It, or undefined outside the interface.
 */
export function hostContractVersion(): string | undefined {
  const nebula: unknown = Reflect.get(globalThis, '__nebula');
  const version = isRecord(nebula) ? nebula['contract'] : undefined;

  return typeof version === 'string' ? version : undefined;
}

/**
 * One member of a module the interface lends, when it lends it.
 *
 * For a member with a way of its own to do without the interface - `useTranslation` says the
 * English - where {@link hostMember} would refuse. Each SDK calls it through a wrapper that names
 * the module's type, so the member comes back typed.
 *
 * @param module - The module's key.
 * @param name - The member.
 * @returns The interface's implementation of it, or undefined when there is none.
 */
export function lentMember<THost, TName extends keyof THost & string>(
  module: string,
  name: TName,
): THost[TName] | undefined {
  const nebula: unknown = Reflect.get(globalThis, '__nebula');
  const modules = isRecord(nebula) ? nebula['modules'] : undefined;
  const lent = isRecord(modules) ? modules[module] : undefined;
  const member = isRecord(lent) ? lent[name] : undefined;

  /**
   * Says whether the member is there: a function, or a component React wrapped. What it is
   * beyond that the interface vouches for, its implementation being type-checked against the
   * contract's declaration.
   *
   * @param value - The member.
   * @returns True when it can be called or drawn.
   */
  const isLent = (value: unknown): value is THost[TName] =>
    typeof value === 'function' || (isRecord(value) && '$$typeof' in value);

  return isLent(member) ? member : undefined;
}

/**
 * One member of a module the interface lends.
 *
 * @param module - The module's key.
 * @param name - The member.
 * @param since - The contract version that added it, `2.0`.
 * @returns The interface's implementation of it.
 * @throws {Error} When there is no interface, or it does not implement the member.
 */
export function hostMember<THost, TName extends keyof THost & string>(
  module: string,
  name: TName,
  since: string,
): THost[TName] {
  const member = lentMember<THost, TName>(module, name);

  if (member !== undefined) {
    return member;
  }

  const version = hostContractVersion();

  throw new Error(
    version === undefined
      ? `${name} is lent by the NebulaHome interface, and there is none here`
      : `${name} needs a newer NebulaHome interface (contract ${since}; this one implements ${version})`,
  );
}
