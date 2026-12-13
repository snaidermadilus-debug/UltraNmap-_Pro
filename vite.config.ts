import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig } from 'vite';

const projectRoot = path.dirname(fileURLToPath(import.meta.url));

function escapeGlobPath(p: string): string {
  return p.replace(/\\/g, '/').replace(/[?*()[\]{}!+@]/g, '\\$&');
}

export default defineConfig(() => {
  const escapedRoot = escapeGlobPath(projectRoot);
  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(projectRoot, '.'),
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      // Anchor ignored paths to projectRoot so Termux /data/data/com.termux/... paths are not mis-matched.
      watch: process.env.DISABLE_HMR === 'true'
        ? null
        : {
            ignored: [
              `${escapedRoot}/data/**`,
              `${escapedRoot}/dist/**`,
              `${escapedRoot}/tests/**`,
              '**/*.tmp',
            ],
          },
    },
  };
});
