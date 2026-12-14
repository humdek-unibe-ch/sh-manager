// SPDX-FileCopyrightText: 2026 Humdek, University of Bern
// SPDX-License-Identifier: MPL-2.0
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const r = (p: string): string => fileURLToPath(new URL(p, import.meta.url));

// The localhost BFF the SPA talks to during `vite dev` (the Node manager server).
const apiTarget = process.env.TPFWB_MANAGER_WEB_API ?? 'http://127.0.0.1:8765';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@tpfwb/manager-schemas': r('../../packages/schemas/src/index.ts'),
      '@tpfwb/manager-registry': r('../../packages/registry/src/index.ts'),
      '@tpfwb/manager-resolver': r('../../packages/resolver/src/index.ts'),
      '@tpfwb/manager-docker': r('../../packages/docker/src/index.ts'),
      '@tpfwb/manager-traefik': r('../../packages/traefik/src/index.ts'),
      '@tpfwb/manager-instances': r('../../packages/instances/src/index.ts'),
      '@tpfwb/manager-core': r('../../packages/core/src/index.ts'),
      '@tpfwb/manager-backup': r('../../packages/backup/src/index.ts'),
      '@tpfwb/manager-support': r('../../packages/support/src/index.ts'),
      '@tpfwb/manager-auth': r('../../packages/auth/src/index.ts'),
    },
  },
  build: {
    outDir: 'dist-web',
    emptyOutDir: true,
    sourcemap: false,
  },
  server: {
    port: 5173,
    proxy: {
      '/api': { target: apiTarget, changeOrigin: false },
    },
  },
});
