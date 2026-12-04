import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      // Forward API calls to the Express server so the app is same-origin
      // in dev (cookies + no CORS headaches).
      '/api': {
        target: 'http://localhost:5000',
        changeOrigin: true,
      },
      // Uploaded files (profile photos) are served by the Express server.
      '/uploads': {
        target: 'http://localhost:5000',
        changeOrigin: true,
      },
    },
  },
})
