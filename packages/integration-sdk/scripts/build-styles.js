/**
 * Writes `dist/styles.css`: `src/styles.css` - Tailwind's theme and `@nebulahome/ui`'s
 * `theme.css`, which emits nothing on its own - with the interface's theme written in place of
 * its import, since `@nebulahome/ui` is not published. Tailwind's theme stays an import: Tailwind
 * is a dependency of the SDK, and the card build resolves it to the SDK's own copy.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const THEME_IMPORT = "@import '@nebulahome/ui/theme.css';";
const source = await readFile(new URL('../src/styles.css', import.meta.url), 'utf8');

if (!source.includes(THEME_IMPORT)) {
  throw new Error(`src/styles.css no longer says ${THEME_IMPORT}`);
}

const theme = await readFile(require.resolve('@nebulahome/ui/theme.css'), 'utf8');

await writeFile(
  new URL('../dist/styles.css', import.meta.url),
  source.replace(THEME_IMPORT, () => theme),
);
