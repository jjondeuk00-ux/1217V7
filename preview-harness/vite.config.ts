import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
const src = fileURLToPath(new URL('../src', import.meta.url));
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [react()],
  css: { postcss: fileURLToPath(new URL('..', import.meta.url)) },
  resolve: { alias: [
    { find: '@/lib/auth', replacement: fileURLToPath(new URL('./mockAuth.tsx', import.meta.url)) },
    { find: '@/lib/supabase', replacement: fileURLToPath(new URL('./mockSupabase.ts', import.meta.url)) },
    { find: '@', replacement: src },
  ] },
  server: { port: 5199, fs: { allow: ['..'] } },
});
