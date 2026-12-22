import config from '@nebulahome/eslint-config/react';
import waiting from '@nebulahome/eslint-config/waiting';

export default [
  ...config,

  // The two components everything else waits with, and the set the icons are in.
  {
    ...waiting,
    ignores: [
      ...waiting.ignores,
      'src/components/loading.tsx',
      'src/components/spinner.tsx',
      'src/icons/ui-set.ts',
    ],
  },

  // Every word a person reads goes through the interface's catalogue (RULES.md 1).
  {
    files: ['src/**/*.tsx'],
    ignores: ['src/**/*.test.tsx'],
    rules: { 'nebula/no-untranslated-text': 'error' },
  },
];
