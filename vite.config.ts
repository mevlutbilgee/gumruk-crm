import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  // GitHub Pages için alt yol: VITE_BASE=/gumruk-crm/ (bkz. npm run deploy:pages)
  base: process.env.VITE_BASE || '/',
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
