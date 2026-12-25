import js from '@eslint/js';
import react from 'eslint-plugin-react';
import hooks from 'eslint-plugin-react-hooks';
import globals from 'globals';

export default [
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      'test-results/**',
      'playwright-report/**',
      'extra/**',
      'coverage/**',
    ],
  },
  js.configs.recommended,
  {
    files: ['**/*.{js,jsx}'],
    languageOptions: { ecmaVersion: 2023 },
    rules: {
      'no-unused-vars': ['error', { args: 'all', argsIgnorePattern: '^_' }],
      'no-else-return': 'error',
      'no-nested-ternary': 'error',
    },
  },
  {
    files: [
      'backend/**/*.js',
      'tests/**/*.js',
      '*.config.js',
      'frontend/vite.config.js',
      'api-schemas.js',
      'evaluate-response.js',
    ],
    languageOptions: { globals: globals.nodeBuiltin },
  },
  {
    files: ['frontend/src/**/*.{js,jsx}', 'tests/fixtures/*.jsx', 'tests/e2e/*.js'],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ['**/*.jsx'],
    languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
    plugins: { react, 'react-hooks': hooks },
    rules: {
      'react/jsx-uses-vars': 'error',
      'react/jsx-no-undef': 'error',
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
    },
  },
];
