import { defineConfig } from 'vite'

export default defineConfig({
  base: './', // relative asset paths: required for the app to load from inside an .ehpk
  server: { host: true, port: 5173 },
  build: { target: 'es2020', outDir: 'dist' },
})
