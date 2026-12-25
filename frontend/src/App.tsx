import { SkeletonPage } from "./components/Skeleton";
import { isOnboardingBlocking } from "./utils/onboardingGate";
import ModuleRoute from "./components/ModuleRoute";
import { BrowserRouter, Routes, Route, Navigate, Outlet, useLocation, type Location } from "react-router-dom";
import { useAuth } from "./auth/authContext";
import { useConvexAuth, useQuery } from "convex/react";
import { lazy, Suspense, useEffect, useState, type ReactElement, type ReactNode } from "react";
import { api } from "../../convex/_generated/api";
import { OrganizationProvider, useOrganization } from "./contexts/OrganizationContext";
import { usePermissions } from "./hooks/usePermissions";
import { DataProvider } from "./contexts/ConvexDataContext";
import { ToastProvider } from "./components/Toast";
import ErrorBoundary from "./components/ErrorBoundary";
import { BRAND } from "./config/brand";
import MainLayout from "./layouts/MainLayout";
const OnboardingPage = lazy(() => import("./pages/OnboardingPage"));
const OnboardingWaiting = lazy(() => import("./pages/OnboardingPage").then((m) => ({ default: m.OnboardingWaiting })));
const DashboardPage = lazy(() => import("./pages/DashboardPage"));
const WarehousesPage = lazy(() => import("./pages/WarehousesPage"));
const ItemsPage = lazy(() => import("./pages/ItemsPage"));
const ItemDetailPage = lazy(() => import("./pages/ItemDetailPage"));
const ResourcesPage = lazy(() => import("./pages/ResourcesPage"));
const AllocationsPage = lazy(() => import("./pages/AllocationsPage"));
const AllocationDetailPage = lazy(() => import("./pages/AllocationDetailPage"));
const StockTakePage = lazy(() => import("./pages/StockTakePage"));
const LotsPage = lazy(() => import("./pages/LotsPage"));
const ExpiryPage = lazy(() => import("./pages/ExpiryPage"));
const SalesOrdersPage = lazy(() => import("./pages/SalesOrdersPage"));
const CycleCountsPage = lazy(() => import("./pages/CycleCountsPage"));
const WorkOrdersPage = lazy(() => import("./pages/WorkOrdersPage"));
const InsightsPage = lazy(() => import("./pages/InsightsPage"));
const AuditLogPage = lazy(() => import("./pages/AuditLogPage"));
const ReportsPage = lazy(() => import("./pages/ReportsPage"));
import LoginPage from "./pages/LoginPage";
import ForgotPasswordPage from "./pages/ForgotPasswordPage";
import ResetPasswordPage from "./pages/ResetPasswordPage";
import VerifyEmailPage from "./pages/VerifyEmailPage";
import ConfirmEmailChangePage from "./pages/ConfirmEmailChangePage";
import AccountPage from "./pages/AccountPage";
import AcceptInvitePage from "./pages/AcceptInvitePage";
import { getPendingInvite } from "./auth/authClient";
import SignUpPage from "./pages/SignUpPage";
import LandingPage from "./pages/LandingPage";
import PolicyGate from "./components/PolicyGate";
import LegalPopup from "./components/LegalPopup";
import legal from "./legal/documents.json";
import NotFoundPage from "./pages/NotFoundPage";
import UnauthorizedPage from "./pages/UnauthorizedPage";

const LEGAL_SLUGS = legal.documents.map((d) => d.slug);
const TeamPage = lazy(() => import("./pages/TeamPage"));
const CustomFieldsPage = lazy(() => import("./pages/CustomFieldsPage"));

function LoadingFallback() {
  return (
    <div className="min-h-screen flex items-center justify-center" style={{ background: "var(--bg-primary)" }}>
      <div className="flex flex-col items-center gap-3">
        <div className="w-8 h-8 border-2 border-[var(--status-success-border)] border-t-transparent rounded-full animate-spin" />
        <span className="text-xs text-[var(--text-muted)] font-medium">Loading {BRAND.name}...</span>
      </div>
    </div>
  );
}

function PageFallback() {
  return (
    <SkeletonPage />
  );
}

// Route-level code splitting: charts and PDF code only load when a page needs them.
function page(element: ReactElement) {
  return <Suspense fallback={<PageFallback />}>{element}</Suspense>;
}

function AuthSetupError() {
  const { signOut } = useAuth();
  return (
    <div className="min-h-screen flex items-center justify-center p-6" style={{ background: "var(--bg-primary)" }}>
      <div className="card max-w-lg p-8 space-y-4">
        <h1 className="text-xl font-display font-bold text-[var(--text-primary)]">Can't connect your account to the database</h1>
        <p className="text-sm text-[var(--text-secondary)]">
          You're signed in, but the Convex backend did not accept your session token. This is usually a setup issue:
        </p>
        <ol className="text-sm text-[var(--text-secondary)] list-decimal pl-5 space-y-1">
          <li>Run <code>node scripts/generate-auth-keys.mjs</code> and set the output as <code>JWT_PRIVATE_KEY</code> in the Convex environment.</li>
          <li>Check that <code>{"<deployment>.convex.site/.well-known/jwks.json"}</code> returns a key.</li>
          <li>Redeploy the backend (<code>npx convex deploy</code> or restart <code>npx convex dev</code>).</li>
        </ol>
        <div className="flex gap-2 pt-2">
          <button className="btn btn-primary" onClick={() => window.location.reload()}>Retry</button>
          <button className="btn btn-secondary" onClick={() => void signOut()}>Sign out</button>
        </div>
      </div>
    </div>
  );
}

/** A new workspace stays on first-run setup until an admin finishes it; nobody sees the dashboard before that. */
function OnboardingGate({ children }: { children: ReactNode }) {
  const { selectedOrganization, isLoading } = useOrganization();
  const { isAdmin, isLoading: roleLoading } = usePermissions();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 3_600_000); // so a waiting screen left open still moves on
    return () => clearInterval(timer);
  }, []);
  if (isLoading || roleLoading) return <LoadingFallback />;
  if (!isOnboardingBlocking(selectedOrganization, now)) return <>{children}</>;
  return <Suspense fallback={<LoadingFallback />}>{isAdmin ? <OnboardingPage /> : <OnboardingWaiting />}</Suspense>;
}

function ProtectedRoute() {
  const location = useLocation();
  const { isLoaded, isSignedIn } = useAuth();
  const { isLoading: convexLoading, isAuthenticated } = useConvexAuth();
  const me = useQuery(api.auth.getCurrentUser, isAuthenticated ? {} : "skip");
  const [timedOut, setTimedOut] = useState(false);

  // If we hold a session but Convex never authenticates, show setup help
  useEffect(() => {
    if (!isSignedIn || isAuthenticated) return;
    const t = setTimeout(() => setTimedOut(true), 8000);
    return () => clearTimeout(t);
  }, [isSignedIn, isAuthenticated]);

  if (!isLoaded) {
    return <LoadingFallback />;
  }

  if (!isSignedIn) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  if (!isAuthenticated) {
    if (!convexLoading && timedOut) return <AuthSetupError />;
    return <LoadingFallback />;
  }

  // Wait for the user record and organization to load
  if (!me || !me.organizationId) {
    return <LoadingFallback />;
  }

  // Signed in after opening an invitation link: finish accepting it first.
  const pendingInvite = getPendingInvite();
  if (pendingInvite) {
    return <Navigate to={`/accept-invite?token=${encodeURIComponent(pendingInvite)}`} replace />;
  }

  return (
    <OrganizationProvider>
      <PolicyGate acceptedVersion={me.policiesAcceptedVersion}>
        <OnboardingGate>
          <DataProvider>
            <Outlet />
          </DataProvider>
        </OnboardingGate>
      </PolicyGate>
    </OrganizationProvider>
  );
}

function PublicRoute() {
  const from = (useLocation().state as { from?: Location } | null)?.from;
  const { isLoaded, isSignedIn } = useAuth();

  if (!isLoaded) {
    return <LoadingFallback />;
  }

  return isSignedIn ? <Navigate to={from ?? "/"} replace /> : <Outlet />;
}

/** The marketing page; someone already signed in belongs in the app. */
function HomeEntry() {
  const { isLoaded, isSignedIn } = useAuth();
  if (!isLoaded) return <LoadingFallback />;
  return isSignedIn ? <Navigate to="/" replace /> : <LandingPage />;
}

function RootEntry() {
  const { isLoaded, isSignedIn } = useAuth();
  if (!isLoaded) return <LoadingFallback />;
  return isSignedIn ? <ProtectedRoute /> : <LandingPage />;
}

/** All routes. At a legal document's address the page underneath stays as it was and the document opens over it. */
function AppRoutes() {
  const location = useLocation();
  const { isSignedIn } = useAuth();
  const slug = LEGAL_SLUGS.find((s) => location.pathname === `/${s}`);
  const background = (location.state as { background?: typeof location } | null)?.background;
  return (
    <>
      <Routes location={slug ? (background ?? (isSignedIn ? "/" : "/home")) : location}>
        {/* Public routes: redirect to the app when already signed in */}
        <Route element={<PublicRoute />}>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/sign-up" element={<SignUpPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        </Route>
        {/* Emailed links work whether or not a session exists */}
        <Route path="/verify-email" element={<VerifyEmailPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/accept-invite" element={<AcceptInvitePage />} />
        <Route path="/confirm-email-change" element={<ConfirmEmailChangePage />} />
        <Route path="/home" element={<HomeEntry />} />

        {/* Root: Landing page when signed out, Dashboard when signed in */}
        <Route path="/" element={<RootEntry />}>
          <Route element={<MainLayout />}>
            <Route index element={page(<DashboardPage />)} />
          </Route>
        </Route>

        {/* Protected sub-routes */}
        <Route element={<ProtectedRoute />}>
          <Route element={<MainLayout />}>
            <Route path="account" element={page(<AccountPage />)} />
            <Route path="warehouses" element={page(<WarehousesPage />)} />
            <Route path="items" element={page(<ItemsPage />)} />
            <Route path="items/:id" element={page(<ItemDetailPage />)} />
            <Route path="crops" element={page(<ItemsPage />)} />
            <Route path="crops/:id" element={page(<ItemDetailPage />)} />
            <Route path="resources" element={page(<ResourcesPage />)} />
            <Route path="allocations" element={page(<AllocationsPage />)} />
            <Route path="allocations/:id" element={page(<AllocationDetailPage />)} />
            <Route path="lots" element={page(<ModuleRoute module="lots"><LotsPage /></ModuleRoute>)} />
            <Route path="expiry" element={page(<ModuleRoute module="lots"><ExpiryPage /></ModuleRoute>)} />
            <Route path="sales-orders" element={page(<ModuleRoute module="salesOrders"><SalesOrdersPage /></ModuleRoute>)} />
            <Route path="cycle-counts/:id/count" element={page(<ModuleRoute module="cycleCounts"><StockTakePage /></ModuleRoute>)} />
            <Route path="cycle-counts" element={page(<ModuleRoute module="cycleCounts"><CycleCountsPage /></ModuleRoute>)} />
            <Route path="work-orders" element={page(<ModuleRoute module="workOrders"><WorkOrdersPage /></ModuleRoute>)} />
            <Route path="ai-insights" element={page(<ModuleRoute module="aiInsights"><InsightsPage /></ModuleRoute>)} />
            <Route path="audit-log" element={page(<AuditLogPage />)} />
            <Route path="reports" element={page(<ReportsPage />)} />
            <Route path="team" element={page(<TeamPage />)} />
            <Route path="settings" element={page(<TeamPage mode="settings" />)} />
            <Route path="custom-fields" element={page(<CustomFieldsPage />)} />
          </Route>
        </Route>

        {/* Error pages */}
        <Route path="/unauthorized" element={<UnauthorizedPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
      {slug && <LegalPopup slug={slug} />}
    </>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <ToastProvider>
          <AppRoutes />
        </ToastProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
}

export default App;
