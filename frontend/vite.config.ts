/// <reference types="vitest/config" />
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

function pwaPrecacheManifestPlugin(): Plugin {
  return {
    name: 'pwa-precache-manifest',
    apply: 'build',
    writeBundle(options, bundle) {
      const outDir = options.dir || path.resolve(process.cwd(), 'dist');
      const criticalAssets = new Set<string>();
      const visitedChunks = new Set<string>();

      const collectCriticalImports = (chunkFile: string) => {
        if (visitedChunks.has(chunkFile)) return;
        visitedChunks.add(chunkFile);
        const item = bundle[chunkFile];
        if (!item) return;

        criticalAssets.add(`/${chunkFile.replace(/\\/g, '/')}`);
        if (item.type === 'chunk') {
          for (const imp of item.imports) {
            collectCriticalImports(imp);
          }
          const importedCss = item.viteMetadata?.importedCss;
          if (importedCss) {
            for (const cssFile of importedCss) {
              criticalAssets.add(`/${cssFile.replace(/\\/g, '/')}`);
            }
          }
        }
      };

      for (const [fileName, item] of Object.entries(bundle)) {
        if (item.type === 'chunk' && item.isEntry) {
          collectCriticalImports(fileName);
        } else if (/\.(css|webmanifest)$/i.test(fileName) && !fileName.endsWith('.map')) {
          criticalAssets.add(`/${fileName.replace(/\\/g, '/')}`);
        }
      }

      const assetUrls = Array.from(criticalAssets).sort();
      const versionHash = crypto
        .createHash('sha256')
        .update(JSON.stringify(assetUrls))
        .digest('hex')
        .slice(0, 8);

      fs.writeFileSync(
        path.join(outDir, 'sw-assets.json'),
        JSON.stringify(assetUrls, null, 2),
        'utf-8'
      );

      const swPath = path.join(outDir, 'sw.js');
      if (fs.existsSync(swPath)) {
        const swContent = fs.readFileSync(swPath, 'utf-8').replace('__SW_CACHE_VERSION__', versionHash);
        fs.writeFileSync(swPath, swContent, 'utf-8');
      }
    }
  };
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    pwaPrecacheManifestPlugin()
  ],
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
    css: false,
    pool: 'forks',
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html', 'lcov'],
      include: ['src/**/*.{ts,tsx}'],
      exclude: [
        'src/test/**',
        'src/main.tsx',
        'src/**/*.d.ts',
        'src/types/**',
        'src/**/index.ts',
        'src/services/firebase.ts',
        'src/data/calendario/types.ts'
      ]
    }
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true
      }
    }
  },
  build: {
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      output: {
        manualChunks: (id) => {
          if (id.includes('node_modules/vis-network') || id.includes('node_modules/vis-data')) {
            return 'vendor-vis';
          }
          if (id.includes('node_modules/react/') || id.includes('node_modules/react-dom/')) {
            return 'vendor-react';
          }
          if (id.includes('node_modules/firebase') || id.includes('node_modules/@firebase')) {
            return 'vendor-firebase';
          }
          if (id.includes('node_modules/lucide-react')) {
            return 'vendor-icons';
          }
        }
      }
    }
  }
});
