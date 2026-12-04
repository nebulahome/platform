/**
 * `nebulahome-integration validate`: the sources hold together, the way `hub` reads a bundle.
 *
 * It runs the hub's own loader over `src/` - the same schemas, the same checks of every id
 * against its folder, of the runtime range, of the logo, of the containers, of every file and
 * module the bundle names, of the rules across files - with the version and the range the build
 * will write, and imports no code. What it passes, `hub` loads; a driver, a connection or a card
 * that does not hold is a problem here, though `hub` would load the rest of the vendor without it.
 *
 * Then what only a release has to keep (ROOT PLAN_INTEGRATIONS_V2.md §5.3, §5.5, §5.11): entity
 * keys against `keys.lock.json`, each driver's `keys.ts`, a gateway's pairing keys, the account a
 * connection leans on, each card's code and device options, and the cards' translation catalogues.
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

import { parseAst } from 'rolldown/parseAst';
import type { z } from 'zod';

import {
  accountDeclarationSchema,
  ACCOUNT_FILE,
  CARD_FILE,
  cardFileSchema,
  CARDS_DIRECTORY,
  CONNECTION_FILE,
  connectionFileSchema,
  CONNECTIONS_DIRECTORY,
  DRIVERS_DIRECTORY,
  optionsFileSchema,
  readBundleJson,
  readVendorDirectory,
  SETTINGS_FILE,
  settingsFileSchema,
  type VendorDeclaration,
} from '@nebulahome/package-runtime';
import { catalogueProblems, findCatalogues } from '@nebulahome/ui-contract/vite';

import {
  driverKeysOf,
  KEYS_FILE,
  KEYS_LOCK_FILE,
  keyOfEntry,
  missingEntries,
  nextKeysLock,
  readKeysLock,
  type DriverKeys,
  type KeysLock,
} from './keys.js';
import {
  IntegrationError,
  isFile,
  readProject,
  runtimeVersion,
  SOURCE_DIRECTORY,
  sourceModule,
  type IntegrationProject,
} from './project.js';

/** What the build writes into the sources beside the bundle: the lock and generated `keys.ts`. */
export type GeneratedKeys = {
  /** `keys.lock.json`, as the build writes it. */
  readonly lock: KeysLock;

  /** Each declarative driver's `keys.ts`, by its path. */
  readonly files: ReadonlyMap<string, string>;
};

/** What checking found: the project, what its sources declare, and the keys the build writes. */
export type CheckResult = {
  readonly project: IntegrationProject;
  readonly declaration: VendorDeclaration;
  readonly keys: GeneratedKeys;
};

/** A card's component, in its folder. */
export const CARD_COMPONENT = 'card.tsx';

/** The most cards one integration ships, as for a package. */
const MAXIMUM_CARDS = 16;

/** How many of a schema's complaints a problem names, as the loader does. */
const ISSUES_NAMED = 4;

/** The fields a union of the bundle's grammar tells its members apart by. */
const DISCRIMINATORS = new Set(['kind', 'use', 'type']);

/**
 * Says where a problem is, from the repository's folder.
 *
 * @param project - The project.
 * @param directory - Where it is.
 * @returns The folder, relative.
 */
function where(project: IntegrationProject, directory: string): string {
  const relative = directory.slice(project.root.length).replaceAll('\\', '/').replace(/^\//u, '');

  return relative === '' ? SOURCE_DIRECTORY : relative;
}

/**
 * Whether a complaint says only that a union's member is another one: a `kind`, a `use` or a
 * `type` that member does not have.
 *
 * @param issue - The complaint.
 * @returns True when it does.
 */
function isOtherMember(issue: z.core.$ZodIssue): boolean {
  return (
    issue.path.length === 1 &&
    DISCRIMINATORS.has(String(issue.path[0])) &&
    (issue.code === 'invalid_value' || issue.code === 'invalid_union')
  );
}

/**
 * A schema's complaints as sentences an author can act on. Where a union refuses a value - a
 * connection of one kind, a field spelled out or standard - only the complaints of the member
 * the value meant to be are said, rather than "Invalid input".
 *
 * @param issues - The complaints.
 * @param at - Where they are.
 * @returns The sentences.
 */
function explain(issues: readonly z.core.$ZodIssue[], at: readonly PropertyKey[] = []): string[] {
  return issues.flatMap((issue) => {
    const path = [...at, ...issue.path];

    if (issue.code === 'invalid_union' && issue.errors.length > 0) {
      const meant = issue.errors.filter((member) => !member.some(isOtherMember));
      const [closest] = (meant.length > 0 ? meant : issue.errors).toSorted(
        (first, second) => first.length - second.length,
      );

      return explain(closest ?? [], path);
    }

    return [path.length === 0 ? issue.message : `${path.map(String).join('.')}: ${issue.message}`];
  });
}

/**
 * Checks the files whose grammar is a union - a connection's kind, a standard or spelled-out
 * field - with the hub's schemas, saying what the loader can only call "Invalid input".
 *
 * @param project - The project.
 * @returns The problems, by the folder they are in.
 */
async function checkFieldFiles(project: IntegrationProject): Promise<Map<string, string>> {
  const source = project.sourceDirectory;
  const inFolders = await Promise.all(
    (
      [
        [CONNECTIONS_DIRECTORY, CONNECTION_FILE, connectionFileSchema],
        [DRIVERS_DIRECTORY, 'options.json', optionsFileSchema],
        [CARDS_DIRECTORY, CARD_FILE, cardFileSchema],
      ] as const
    ).map(async ([directory, file, schema]) =>
      (await subfolders(path.join(source, directory))).map(
        (folder): [string, string, z.ZodType] => [folder, file, schema],
      ),
    ),
  );
  const files: [string, string, z.ZodType][] = [
    [source, SETTINGS_FILE, settingsFileSchema],
    [source, ACCOUNT_FILE, accountDeclarationSchema],
    ...inFolders.flat(),
  ];

  const problems = new Map<string, string>();

  await Promise.all(
    files.map(async ([directory, file, schema]) => {
      if (!(await isFile(path.join(directory, file)))) {
        return;
      }

      let raw: unknown;

      try {
        raw = await readBundleJson(directory, file);
      } catch {
        return; // The loader says it.
      }

      const parsed = schema.safeParse(raw);

      if (!parsed.success) {
        const said = explain(parsed.error.issues);
        const more =
          said.length > ISSUES_NAMED ? `; and ${String(said.length - ISSUES_NAMED)} more` : '';

        problems.set(
          directory,
          `${where(project, directory)}: ${file}: ${said.slice(0, ISSUES_NAMED).join('; ')}${more}`,
        );
      }
    }),
  );

  return problems;
}

/**
 * The folders of a directory.
 *
 * @param directory - The directory.
 * @returns Their paths; none when it is not there.
 */
async function subfolders(directory: string): Promise<string[]> {
  try {
    return (await readdir(directory, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => path.join(directory, entry.name));
  } catch {
    return [];
  }
}

/**
 * Checks entity keys: each driver's `keys.ts`, `keys.lock.json`, a gateway's pairing keys.
 *
 * @param project - The project.
 * @param declaration - What the sources declare.
 * @param isBuilding - Whether the build is about to write the generated files, which are then
 * not refused for being out of date.
 * @returns The problems, and what the build writes.
 */
async function checkKeys(
  project: IntegrationProject,
  declaration: VendorDeclaration,
  isBuilding: boolean,
): Promise<{ readonly problems: string[]; readonly keys: GeneratedKeys }> {
  const problems: string[] = [];
  const drivers = new Map<string, DriverKeys>();
  const files = new Map<string, string>();

  for (const driver of declaration.drivers) {
    // eslint-disable-next-line no-await-in-loop -- one small file per driver, in order
    const keys = await driverKeysOf(driver);
    const at = where(project, driver.directory);

    if (typeof keys === 'string') {
      problems.push(`${at}: ${keys}`);
      continue;
    }

    if (keys === undefined) {
      continue;
    }

    drivers.set(driver.driverId, keys);

    if (keys.generated !== undefined) {
      const file = path.join(driver.directory, KEYS_FILE);

      files.set(file, keys.generated);

      // eslint-disable-next-line no-await-in-loop -- as above
      const written = (await isFile(file)) ? await readFile(file, 'utf8') : undefined;

      if (!isBuilding && written?.replaceAll('\r\n', '\n') !== keys.generated) {
        problems.push(
          `${at}: ${KEYS_FILE} is ${written === undefined ? 'missing' : 'not the one the profile makes'}: run nebulahome-integration build`,
        );
      }
    }
  }

  const lock = await readKeysLock(project.root);

  if (typeof lock === 'string') {
    return { problems: [...problems, lock], keys: { lock: {}, files } };
  }

  const known = new Set(declaration.drivers.map((driver) => driver.driverId));

  for (const [driverId, locked] of Object.entries(lock)) {
    const keys = drivers.get(driverId);

    if (!known.has(driverId)) {
      problems.push(
        `${KEYS_LOCK_FILE} names the driver ${driverId}, which the bundle no longer has: the house's devices of it would lose their entities; remove it from the lock only if the driver is gone for good`,
      );
      continue;
    }

    const missing = keys === undefined ? [] : missingEntries(locked, keys);
    const driver = declaration.drivers.find((each) => each.driverId === driverId);

    if (missing.length > 0 && driver !== undefined) {
      problems.push(
        `${where(project, driver.directory)}: ${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} in ${KEYS_LOCK_FILE} and no longer declared: ${
          driver.entry === undefined
            ? 'put the key back, or list it in the renamedFrom of the entity that replaces it'
            : `keep it in ${KEYS_FILE}, and list it in the renamedFrom of the entity that replaces it`
        }`,
      );
    }
  }

  for (const connection of declaration.connections) {
    const { file } = connection;
    const pairing = file.kind === 'gateway' ? file.pairing : undefined;
    const keys = pairing === undefined ? undefined : drivers.get(pairing.driver);

    if (pairing === undefined || keys === undefined) {
      continue;
    }

    const declared = new Set(keys.entries.map(keyOfEntry));

    for (const role of ['open', 'close', 'state'] as const) {
      if (!declared.has(pairing[role])) {
        problems.push(
          `${where(project, connection.directory)}: pairing.${role} names ${pairing[role]}, which is not a key of ${pairing.driver}`,
        );
      }
    }
  }

  return { problems, keys: { lock: nextKeysLock(lock, drivers), files } };
}

/**
 * Checks what a connection leans on beyond its file: the account it needs or fills fields from.
 *
 * @param project - The project.
 * @param declaration - What the sources declare.
 * @returns The problems.
 */
function checkAccounts(project: IntegrationProject, declaration: VendorDeclaration): string[] {
  return declaration.connections.flatMap((connection) => {
    const { file } = connection;
    const at = where(project, connection.directory);
    const fromAccount = connection.fields.filter((field) => field.fromAccount === true);
    const problems = fromAccount
      .filter((field) => field.type !== 'secret' && field.type !== 'text')
      .map((field) => `${at}: ${field.key} is filled from the account, so it is text or a secret`);
    const needs =
      file.kind === 'cloud'
        ? 'a cloud connection'
        : file.account !== undefined
          ? `account: ${file.account}`
          : fromAccount.length > 0
            ? 'a field filled from the account'
            : undefined;

    if (needs !== undefined && declaration.account === undefined) {
      problems.push(`${at}: ${needs} needs ${ACCOUNT_FILE}, and the vendor has none`);
    }

    return problems;
  });
}

/**
 * Says what is wrong with a card's component, read without building it: it must default-export
 * the component the interface draws.
 *
 * @param file - `card.tsx`.
 * @returns The problem, or undefined when there is none.
 */
async function componentProblem(file: string): Promise<string | undefined> {
  let program: ReturnType<typeof parseAst>;

  try {
    program = parseAst(await readFile(file, 'utf8'), { lang: 'tsx' }, file);
  } catch (error: unknown) {
    return `${CARD_COMPONENT} does not parse: ${error instanceof Error ? error.message : String(error)}`;
  }

  const isDefault = program.body.some(
    (node) =>
      node.type === 'ExportDefaultDeclaration' ||
      (node.type === 'ExportNamedDeclaration' &&
        node.specifiers.some(
          (specifier) =>
            specifier.exported.type === 'Identifier' && specifier.exported.name === 'default',
        )),
  );

  return isDefault
    ? undefined
    : `${CARD_COMPONENT} has no default export: it default-exports the card's component`;
}

/**
 * Checks the cards: how many, their code, the devices their options pick, and their catalogues.
 *
 * @param project - The project.
 * @param declaration - What the sources declare.
 * @returns The problems.
 */
async function checkCards(
  project: IntegrationProject,
  declaration: VendorDeclaration,
): Promise<string[]> {
  const problems: string[] =
    declaration.cards.length > MAXIMUM_CARDS
      ? [
          `${SOURCE_DIRECTORY}/${CARDS_DIRECTORY}: ${String(declaration.cards.length)} cards, and an integration ships at most ${String(MAXIMUM_CARDS)}`,
        ]
      : [];
  const drivers = new Set(declaration.drivers.map((driver) => driver.driverId));

  for (const card of declaration.cards) {
    const at = where(project, card.directory);

    const component = path.join(card.directory, CARD_COMPONENT);

    /* eslint-disable no-await-in-loop -- one file per card, in order */
    const problem = (await isFile(component))
      ? await componentProblem(component)
      : `${CARD_COMPONENT} is missing: a card's component is built from it`;
    /* eslint-enable no-await-in-loop */

    if (problem !== undefined) {
      problems.push(`${at}: ${problem}`);
    }

    for (const option of card.file.options) {
      if (!('type' in option) || option.type !== 'device') {
        continue;
      }

      if (option.vendor !== undefined && option.vendor !== declaration.vendorId) {
        problems.push(
          `${at}: ${option.key} picks ${option.vendor}'s devices; an integration's card picks only its own`,
        );
      }

      for (const driverId of option.drivers ?? []) {
        if (!drivers.has(driverId)) {
          problems.push(
            `${at}: ${option.key} names the driver ${driverId}, which the vendor has not`,
          );
        }
      }
    }
  }

  const source = project.sourceDirectory;

  problems.push(
    ...(await catalogueProblems(await findCatalogues(source), source)).map(
      (problem) => `${SOURCE_DIRECTORY}/${problem}`,
    ),
  );

  return problems;
}

/**
 * Checks an integration's sources the way `hub` reads a bundle, importing nothing.
 *
 * @param options - Where the repository is.
 * @param options.root - Its folder.
 * @param options.isBuilding - Whether the build is about to write `keys.lock.json` and each
 * declarative driver's `keys.ts`, which are then not refused for being out of date.
 * @returns The project, what it declares, and the keys the build writes.
 * @throws {IntegrationError} With every problem found.
 */
export async function checkIntegration(options: {
  readonly root: string;
  readonly isBuilding?: boolean;
}): Promise<CheckResult> {
  const project = await readProject(options.root);
  const explained = await checkFieldFiles(project);
  let declaration: VendorDeclaration;

  try {
    declaration = await readVendorDirectory(project.sourceDirectory, {
      expectedId: project.vendorId,
      stamp: project.stamp,
      runtimeVersion: runtimeVersion(),
      resolveModule: sourceModule,
    });
  } catch (error: unknown) {
    // What the vendor itself does not hold; said already when it is its settings or its account.
    const vendorProblem = explained.has(project.sourceDirectory)
      ? []
      : [`${SOURCE_DIRECTORY}: ${error instanceof Error ? error.message : String(error)}`];

    throw new IntegrationError([...vendorProblem, ...explained.values()]);
  }

  if (declaration.failures.length > 0) {
    throw new IntegrationError([
      ...explained.values(),
      ...declaration.failures
        .filter((failure) => !explained.has(failure.directory))
        .map((failure) => `${where(project, failure.directory)}: ${failure.message}`),
    ]);
  }

  const { problems, keys } = await checkKeys(project, declaration, options.isBuilding === true);

  problems.push(
    ...checkAccounts(project, declaration),
    ...(await checkCards(project, declaration)),
  );

  if (problems.length > 0) {
    throw new IntegrationError(problems);
  }

  return { project, declaration, keys };
}
