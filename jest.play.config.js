// Tests of the Google Play version, which uses other files in places
// (scripts/play/storeBuild.js). Run: npm run test:play
const base = require('./jest.config');

module.exports = {
  ...base,
  resolver: '<rootDir>/scripts/play/jestResolver.js',
  testMatch: ['<rootDir>/__tests__/play/**/*.test.[jt]s?(x)'],
  testPathIgnorePatterns: ['/node_modules/'],
};
