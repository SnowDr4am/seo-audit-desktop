import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: { ignored: ['**/src-tauri/**'] },
  },
  // `frontendDist` is copied into the bundle whole, so a production source map would ship
  // the app's TypeScript inside every installer. The dev server builds its own regardless.
  build: { target: 'es2022', sourcemap: false },
});
