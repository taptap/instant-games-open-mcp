module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/src', '<rootDir>/legacy'],
  testMatch: ['**/__tests__/**/*.ts', '**/?(*.)+(spec|test).ts'],
  transform: {
    '^.+\\.ts$': ['ts-jest', {
      useESM: false,
      isolatedModules: true
    }]
  },
  collectCoverageFrom: [
    'src/**/*.ts',
    'legacy/**/*.ts',
    '!src/**/*.d.ts',
    '!src/**/__tests__/**',
    '!legacy/**/__tests__/**'
  ],
  moduleFileExtensions: ['ts', 'js', 'json'],
  moduleNameMapper: {
    // The server bundle places the native loader next to server.js.
    '^\\./native/index\\.js$': '<rootDir>/native/index.js',
    '^@/(.*)$': '<rootDir>/src/$1',
    '^(\\.{1,2}/.*)\\.js$': '$1'
  },
  testTimeout: 10000,
  globals: {
    localStorage: {}
  }
};
