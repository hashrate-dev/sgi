import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Celulares con varios años de uso (iOS 13.4+, Android con Chrome 80+)
  build: { target: ['chrome80', 'safari13.1', 'firefox78', 'edge80'] },
  server: { port: 5173, proxy: { '/api': 'http://localhost:4000' } },
});
