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
  // The app creates its backend client when it loads, and that throws without a URL. A developer machine
  // has one in .env.local; a fresh checkout (CI) does not, and the page stays blank. Demo mode never
  // contacts a backend (convex/react is replaced by a stub), so any well-formed address will do.
  define: { "import.meta.env.VITE_CONVEX_URL": JSON.stringify("https://demo.convex.cloud") },
});
