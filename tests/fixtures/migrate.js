import { execFileSync } from 'node:child_process';
import { testUrl } from './database.js';
execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], {
  env: { ...process.env, DATABASE_URL: testUrl() },
  stdio: 'inherit',
});
