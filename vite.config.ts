import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  // Panel varsayılan olarak alan adının /crm/ yolunda çalışır (https://kahramanmurat.com/crm/).
  // GitHub Pages kopyası için VITE_BASE=/gumruk-crm/ verilir (bkz. npm run deploy:pages).
  base: process.env.VITE_BASE || '/crm/',
  plugins: [react()],
  resolve: { alias: { '@': path.resolve(__dirname, 'src') } },
  server: { port: 5173 },
  build: {
    // ExcelJS yalnızca içe aktarma / şablon indirirken yüklenen ayrı bir parça
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: { manualChunks: { react: ['react', 'react-dom', 'react-router-dom'], charts: ['recharts'] } },
    },
  },
});
