import { existsSync } from 'node:fs';
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:5191',
    channel: existsSync('/Applications/Google Chrome.app') ? 'chrome' : undefined,
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'node tests/fixtures/web.js',
    url: 'http://127.0.0.1:5191',
    reuseExistingServer: false,
  },
});
