import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';
const envDir = fileURLToPath(new URL('../', import.meta.url));
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, envDir, [
    'PORT',
    'PUBLIC_ORIGIN',
    'VITE_API_BASE',
    'CLERK_PUBLISHABLE_KEY',
    'VITE_CLERK_PUBLISHABLE_KEY',
  ]);
  const origin = new URL(env.PUBLIC_ORIGIN ?? 'http://localhost:5173');
  if ((env.VITE_API_BASE ?? '/api/v1') !== '/api/v1')
    throw new Error('Expected same-origin VITE_API_BASE=/api/v1');
  return {
    envDir,
    resolve: { dedupe: ['react-is'] },
    define: {
      'import.meta.env.VITE_CLERK_PUBLISHABLE_KEY': JSON.stringify(
        env.CLERK_PUBLISHABLE_KEY || env.VITE_CLERK_PUBLISHABLE_KEY || '',
      ),
    },
    plugins: [react(), tailwind()],
    server: {
      host: 'localhost',
      port: Number(origin.port || 5173),
      strictPort: true,
      proxy: { '/api': { target: 'http://127.0.0.1:' + (env.PORT ?? 3000) } },
    },
  };
});
