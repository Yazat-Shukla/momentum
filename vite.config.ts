import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Tauri injects this build-time variable; keep its type local to this config file.
declare const process: { env: { TAURI_ENV_PLATFORM?: string } };

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: { strictPort: true, port: 1420 },
  envPrefix: ['VITE_', 'TAURI_'],
  build: { target: process.env.TAURI_ENV_PLATFORM === 'windows' ? 'chrome105' : 'safari13' },
});
