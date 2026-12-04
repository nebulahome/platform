/**
 * The key of the interface's implementation of `/ui`'s package-only part, on
 * `globalThis.__nebula.modules`. The hooks and components every extension shares are lent under
 * `@nebulahome/ui-contract`'s own keys; this one is the package SDK's, under the contract's major
 * version, so a package built against contract 3 never runs against an interface that implements 2.
 */
export const PACKAGE_UI_MODULE = '@nebulahome/package-sdk/ui@2';
