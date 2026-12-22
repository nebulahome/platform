import config from '@nebulahome/eslint-config';

// What the container test copies into its image is a script of its own, outside every project.
export default [{ ignores: ['test/container/**'] }, ...config];
