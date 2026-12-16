import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// NOTE: no mkcert — this playground builds cleanly without the GitHub-API cert fetch
// that blocks the main frontend's react-router build in restricted environments.
export default defineConfig({
  plugins: [react(), tailwindcss()],
});
