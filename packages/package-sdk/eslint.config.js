import config from '@nebulahome/eslint-config/react';

export default [
  ...config,

  // A package the tests build, written as an author writes one.
  // and the published declarations, kept as the build wrote them.
  { ignores: ['tests/fixture/**', 'etc/**'] },

  // The public API is what authors' code is checked against and what the platform implements,
  // so it names nothing private: a type of `@nebulahome/contracts` in a public declaration would
  // make every internal change of the platform a change of the SDK. Only the build tooling - the
  // Vite plugin and the command, which bundle the manifest's schemas - the sun, which bundles the
  // platform's formulas behind types of its own, and the tests may. `@nebulahome/ui-contract` is
  // the exception: it is the public API both SDKs share, bundled into each, types and all.
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: [
      'src/generate/**',
      'src/vite/**',
      'src/cli/**',
      'src/sun.ts',
      'src/**/*.test.{ts,tsx}',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@nebulahome/*', '!@nebulahome/ui-contract', '!@nebulahome/ui-contract/*'],
              message:
                'The public API names no private package: write the type here, and keep it equal to the platform with a parity test.',
            },
            {
              group: ['../../*'],
              message:
                'Do not climb more than one level (RULES.md 7.2). Use the @/ path alias instead.',
            },
          ],
        },
      ],
    },
  },
];
