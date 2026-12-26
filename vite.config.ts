import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Public base URL used for invite links. On Vercel the production domain is
// exposed as VERCEL_PROJECT_PRODUCTION_URL so links never point at a protected
// preview/deployment URL. VITE_PUBLIC_URL overrides it (for custom domains).
function publicSiteUrl(): string {
  const raw = (process.env.VITE_PUBLIC_URL || process.env.VERCEL_PROJECT_PRODUCTION_URL || '').trim();
  if (!raw) return '';
  const withScheme = /^https?:\/\//.test(raw) ? raw : `https://${raw}`;
  return withScheme.replace(/\/+$/, '');
}

export default defineConfig({
  plugins: [react()],
  define: {
    __PUBLIC_SITE_URL__: JSON.stringify(publicSiteUrl()),
  },
  server: {
    port: 3000,
    host: '0.0.0.0',
    proxy: {
      '/api': 'http://127.0.0.1:8787',
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});
