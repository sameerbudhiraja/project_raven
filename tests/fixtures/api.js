import { database } from '../../backend/database/connection.js';
import { apiLogger } from '../../backend/config/logger.js';
import { createApp } from '../../backend/app.js';
import { testUrl } from './database.js';
import { origin, verify, token } from './session.js';
import { randomUUID } from 'node:crypto';

const db = database(testUrl());
await db.ready();
let published = '';
process.on('message', (value) => {
  if (typeof value === 'string') {
    published = value;
    process.send?.('published');
  }
});
const { app, stop } = createApp({
  db,
  network: {
    validate: async () => {},
    txt: async (name) => (name === '_raven.browser.example.com' ? [published] : []),
    get: async (url) =>
      url === 'https://browser.example.com/health'
        ? { status: 200, body: '{"ready":true}' }
        : { status: 404, body: '' },
  },
  verify,
  origin,
  logger: apiLogger('error'),
  cursorSecret: randomUUID(),
});
const server = app.listen(3191, '127.0.0.1', () =>
  process.send?.(token(process.argv[2] ?? 'user_raven_browser')),
);
process.once('disconnect', () => {
  stop();
  server.close(async () => {
    await db.close();
  });
});
