/**
 * What the interface lends the packages, on `globalThis.__nebula` (PACKAGES_DOCS.md 6.1): its own
 * React, DOM renderer and JSX runtime, and its implementation of the interface contract - the
 * hooks and components every extension shares, and the package SDK's own part of `/ui` - each
 * under the contract's major, with the contract version it implements.
 *
 * A package's build reads React from here instead of bundling its own copy, so its components run
 * on the interface's React - one React, whose hooks, context and theme reach across - and its SDK
 * forwarders read the hooks and components from here. A package built against contract 3 finds no
 * `@nebulahome/ui/hooks@3` on an interface that implements 2, and says so; one built against a
 * newer 2.x is told which member it needs. Loaded with the first package's module, not with the
 * page: a house with no package that draws anything never pays for the namespace objects below.
 */
import * as React from 'react';
import * as JsxDevRuntime from 'react/jsx-dev-runtime';
import * as JsxRuntime from 'react/jsx-runtime';
import * as ReactDom from 'react-dom';
import * as ReactDomClient from 'react-dom/client';

import {
  UI_COMPONENTS_MODULE,
  UI_CONTRACT_VERSION,
  UI_HOOKS_MODULE,
  type NebulaGlobal,
} from '@nebulahome/ui-contract';

import { COMPONENTS_HOST } from '@/extensions/sdk-components';
import { PACKAGE_UI_HOST, UI_HOOKS_HOST } from '@/extensions/sdk-ui';

/** The key the package SDK's forwarders read its own part of `/ui` under. */
export const PACKAGE_UI_MODULE = '@nebulahome/package-sdk/ui@2';

/** Every module the interface lends, by the key an extension's build reads it under. */
export const LENT_MODULES = {
  react: React,
  'react-dom': ReactDom,
  'react-dom/client': ReactDomClient,
  'react/jsx-runtime': JsxRuntime,
  'react/jsx-dev-runtime': JsxDevRuntime,
  [UI_HOOKS_MODULE]: UI_HOOKS_HOST,
  [UI_COMPONENTS_MODULE]: COMPONENTS_HOST,
  [PACKAGE_UI_MODULE]: PACKAGE_UI_HOST,
} as const;

/** Puts what the interface lends where an extension's build reads it. Once. */
export function installPackageHost(): void {
  const target = globalThis as { __nebula?: NebulaGlobal };

  target.__nebula ??= { contract: UI_CONTRACT_VERSION, modules: LENT_MODULES };
}
