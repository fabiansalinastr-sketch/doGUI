/** @type {import('jest').Config} */
module.exports = {
  rootDir: 'src',
  testEnvironment: 'node',
  testRegex: '.*\\.spec\\.ts$',
  transform: { '^.+\\.ts$': ['ts-jest', { tsconfig: '<rootDir>/../tsconfig.json' }] },
  moduleFileExtensions: ['ts', 'js', 'json'],
  // Usa el código fuente de shared directamente (no hace falta compilarlo para los tests).
  moduleNameMapper: { '^@dogui/shared$': '<rootDir>/../../../packages/shared/src' },
};
