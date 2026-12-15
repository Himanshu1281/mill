import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base './' so the built site works from any folder (Netlify, or opened as files)
export default defineConfig({
  plugins: [react()],
  base: './',
});
