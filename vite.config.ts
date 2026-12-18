import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';

/**
 * One id per build, written into the code as `__BUILD_ID__` and into
 * `/version.json`. An open tab compares the two to notice it is running an
 * old deploy whose code files are gone (src/lib/appVersion.ts). Vercel's
 * commit id where there is one, so the id says which push is live.
 */
const BUILD_ID = (process.env.VERCEL_GIT_COMMIT_SHA || '').slice(0, 12) || `b${Date.now().toString(36)}`;

function versionFile(): Plugin {
  return {
    name: 'kubi-version-file',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ id: BUILD_ID }) });
    },
  };
}

export default defineConfig({
  plugins: [react(), versionFile()],
  // Under the dev server there is no version file to compare against.
  define: { __BUILD_ID__: JSON.stringify(process.env.NODE_ENV === 'production' ? BUILD_ID : 'dev') },
  server: {
    port: 5173,
    proxy: {
      '/.netlify/functions': {
        target: 'http://localhost:8888',
        changeOrigin: true,
      },
    },
  },
  // SheetJS ships CommonJS; pre-bundling it keeps dev-server imports fast and stable.
  optimizeDeps: { include: ['xlsx'] },
});