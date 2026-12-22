import './utils/migrateStorage'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { ConvexReactClient } from 'convex/react'
import { ThemeProvider } from './contexts/ThemeContext.tsx'
import { AuthProvider } from './auth/AuthProvider.tsx'
import "@fontsource-variable/inter";
import "@fontsource-variable/newsreader/opsz.css";
import './index.css'
import './i18n'
import App from './App.tsx'
import { installGlobalErrorReporting } from './lib/reportError'

const CONVEX_URL = import.meta.env.VITE_CONVEX_URL;

if (!CONVEX_URL) {
  throw new Error("Missing Convex URL. Add VITE_CONVEX_URL to .env.local");
}

const convex = new ConvexReactClient(CONVEX_URL);

installGlobalErrorReporting();

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider client={convex}>
      <ThemeProvider>
        <App />
      </ThemeProvider>
    </AuthProvider>
  </StrictMode>,
)
