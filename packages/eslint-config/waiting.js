/**
 * One way to wait (RULES.md 15.8), for the packages that draw the interface: content being read is
 * `Loading`, a command under way is `Spinner`, and code read apart is `loadable`. What was made by
 * hand before them is refused wherever the text sits - a class list, a condition, a map of icons.
 */
import { RESTRICTED_SYNTAX } from './index.js';

const ARROW = 'A command under way is `Spinner`, or `isBusy` on its control (RULES.md 15.8).';
const WORDS =
  'Content being read is `Loading`, which tells a screen reader; give it a `label` only when the words say what is read (RULES.md 15.8).';

export default {
  files: ['src/**/*.{ts,tsx}'],
  // Tests name what must not be there; the galleries are a developer's page.
  ignores: ['src/**/*.test.{ts,tsx}', 'src/testing/**', 'src/gallery*.tsx'],
  rules: {
    'no-restricted-syntax': [
      'error',
      ...RESTRICTED_SYNTAX,
      { selector: 'Literal[value=/animate-.?spin/]', message: ARROW },
      { selector: 'TemplateElement[value.raw=/animate-.?spin/]', message: ARROW },
      { selector: "Literal[value='loader-circle']", message: ARROW },
      { selector: 'Literal[value=/^(Loading|Reading)…$/]', message: WORDS },
      { selector: 'JSXText[value=/^\\s*(Loading|Reading)…\\s*$/]', message: WORDS },
      {
        selector:
          "ImportDeclaration[source.value='react'] > ImportSpecifier[imported.name='lazy'], MemberExpression[object.name='React'][property.name='lazy']",
        message:
          'Code read apart is `loadable` (RULES.md 15.8): a lazy component leaves the old page on screen with nothing to say so, and its fallback stays for 300 ms.',
      },
    ],
  },
};
