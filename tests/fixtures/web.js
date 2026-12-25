import { createServer } from 'vite';
import { resolve } from 'node:path';

// Only this server substitutes the Clerk sign-in screen. No test mode exists in the shipped UI.
const vite = await createServer({
  root: resolve('frontend'),
  mode: 'test',
  plugins: [
    {
      name: 'fixture-entry',
      transformIndexHtml: {
        order: 'pre',
        handler(html) {
          return html.replace('/src/main.jsx', '/@fs/' + resolve('tests/fixtures/SignIn.jsx'));
        },
      },
    },
  ],
  server: {
    host: '127.0.0.1',
    port: 5191,
    strictPort: true,
    proxy: { '/api': { target: 'http://127.0.0.1:3191' } },
  },
});
await vite.listen();
