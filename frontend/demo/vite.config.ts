// Demo mode: renders the real app with fixture data and a fake signed-in session, no backend.
// Run: npm run demo   (dev tool only, not part of the production build)
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: path.resolve(here, ".."),
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "convex/react": path.resolve(here, "convexStub.tsx") } },
  server: { port: 5190, fs: { allow: [path.resolve(here, "../..")] }, open: process.env.CI ? false : "/demo/index.html" },
  appType: "mpa",
  // The browser tests run against a built copy (npm run demo:build, then vite preview). A dev server
  // re-bundles dependencies while pages load, which breaks parallel test browsers on a cold cache.
  build: { outDir: path.resolve(here, "dist"), emptyOutDir: true, rollupOptions: { input: path.resolve(here, "index.html") } },
});
