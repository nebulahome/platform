/**
 * Whose a piece of the interface is: a package's, or an integration's (its cards). The interface
 * draws each inside an element marked with the extension's scope, and the build rewrites the
 * extension's stylesheet to apply inside that element only.
 */

/** An extension of the interface: a package, or an integration, by id. */
export type ExtensionSource = {
  readonly kind: 'package' | 'integration';
  readonly id: string;
};

/** The attribute that marks an extension's element: what its stylesheet is scoped to. */
export const SCOPE_ATTRIBUTE = 'data-nebula-extension';

/**
 * The value of an extension's scope attribute.
 *
 * @param source - The extension.
 * @returns `package:weather`, `integration:acme`.
 */
export function scopeOf(source: ExtensionSource): string {
  return `${source.kind}:${source.id}`;
}
