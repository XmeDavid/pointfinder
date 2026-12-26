import { PlayerTour } from '@/features/player/components/PlayerTour';
import { Home, playerRoutes } from '@/app/player/routes';
import { TagIntake } from '@/app/player/TagIntake';
import { ResumeRecorder } from '@/app/ResumeRecorder';
import { PushIntake } from '@/features/player/PushIntake';
import { useAccountSession, useAuth, ServicesProvider } from '@/app/player/services';
import type { AppServices } from '@/app/player/client';
import { lazy, Suspense } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createBrowserRouter,
  Navigate,
  Outlet,
  RouterProvider,
} from "react-router-dom";
import { useAuthStore } from "@/lib/auth/store";
import { ErrorBoundary, AppErrorFallback } from "@/components/feedback/ErrorBoundary";
import { Toaster } from "@/components/ui/toast";
import { AuthGuard } from "@/lib/auth/AuthGuard";
import { signInConfigQuery, useSignInMode } from "@/lib/auth/oidc";
import { SignInGate } from "@/features/auth/SignInGate";
import { GuestGuard } from "@/lib/auth/GuestGuard";
import { AppFrame } from "@/components/layout/AppFrame";
import { IconRail } from "@/components/layout/IconRail";
import { Spinner } from "@/components/feedback/Spinner";
import { FrozenBlocker } from "@/components/feedback/FrozenBlocker";
import { LanguageRecoveryNotice } from "@/components/feedback/LanguageRecoveryNotice";
import { BillingWarningBanner } from "@/components/feedback/BillingWarningBanner";
import { TourHost } from "@/features/tutorials/TourHost";
import { subscribeMutationLog } from "@/features/tutorials/mutationLog";
import { useTourStore } from "@/features/tutorials/store";

// ---------------------------------------------------------------------------
// Lazy-loaded feature pages
// ---------------------------------------------------------------------------
const DashboardPage = lazy(() =>
  import("@/features/dashboard/DashboardPage").then((m) => ({
    default: m.DashboardPage,
  })),
);



const GameWorkspace = lazy(() =>
  import("@/features/workspace/GameWorkspace").then((m) => ({
    default: m.GameWorkspace,
  })),
);
const NfcTagsPage = lazy(() => import('@/features/build/NfcTagsPage'));

const LoginPage = lazy(() =>
  import("@/features/auth/LoginPage").then((m) => ({ default: m.LoginPage })),
);

const RegisterPage = lazy(() =>
  import("@/features/auth/RegisterPage").then((m) => ({
    default: m.RegisterPage,
  })),
);

const ForgotPasswordPage = lazy(() =>
  import("@/features/auth/ForgotPasswordPage").then((m) => ({
    default: m.ForgotPasswordPage,
  })),
);

const ResetPasswordPage = lazy(() =>
  import("@/features/auth/ResetPasswordPage").then((m) => ({
    default: m.ResetPasswordPage,
  })),
);

const OidcCompletePage = lazy(() =>
  import("@/features/auth/OidcCompletePage").then((m) => ({ default: m.OidcCompletePage })),
);

const NativeCallbackPage = lazy(() =>
  import("@/features/auth/NativeCallbackPage").then((m) => ({ default: m.NativeCallbackPage })),
);

const SignedOutPage = lazy(() =>
  import("@/features/auth/SignedOutPage").then((m) => ({ default: m.SignedOutPage })),
);

const ConnectAccountPage = lazy(() =>
  import("@/features/auth/ConnectAccountPage").then((m) => ({ default: m.ConnectAccountPage })),
);

const FaqPage = lazy(() =>
  import("@/features/public/FaqPage").then((m) => ({ default: m.FaqPage })),
);

const NotFoundPage = lazy(() =>
  import("@/features/public/NotFoundPage").then((m) => ({
    default: m.NotFoundPage,
  })),
);

const EmailConfirmedPage = lazy(() =>
  import("@/features/public/EmailConfirmedPage").then((m) => ({
    default: m.EmailConfirmedPage,
  })),
);
const PrivacyPage = lazy(() =>
  import("@/features/public/PrivacyPage").then((m) => ({
    default: m.PrivacyPage,
  })),
);

const LiveBroadcastPage = lazy(() =>
  import("@/features/broadcast/LiveBroadcastPage").then((m) => ({
    default: m.LiveBroadcastPage,
  })),
);

const LiveEntryPage = lazy(() =>
  import("@/features/broadcast/LiveEntryPage").then((m) => ({
    default: m.LiveEntryPage,
  })),
);

const OrgMembersPage = lazy(() =>
  import("@/features/org/OrgMembersPage").then((m) => ({
    default: m.OrgMembersPage,
  })),
);

const OrgResourcesPage = lazy(() =>
  import("@/features/org/OrgResourcesPage").then((m) => ({
    default: m.OrgResourcesPage,
  })),
);

const ProfilePage = lazy(() =>
  import("@/features/profile/ProfilePage").then((m) => ({
    default: m.ProfilePage,
  })),
);

const TutorialsPage = lazy(() =>
  import("@/features/tutorials/TutorialsPage").then((m) => ({
    default: m.TutorialsPage,
  })),
);

const CreateOrgPage = lazy(() =>
  import("@/features/org/CreateOrgPage").then((m) => ({
    default: m.CreateOrgPage,
  })),
);

const AdminPanelLazy = lazy(() =>
  import("@/features/admin/AdminPanel").then((m) => ({
    default: m.AdminPanel,
  })),
);

const devRoutes = import.meta.env.DEV
  ? [
      {
        path: "/dev/user-home",
        element: <Navigate to="/home" replace />,
      },
      {
        path: "/dev/visual-system",
        lazy: () =>
          import("@/features/dev/VisualHarnessPage").then((m) => ({
            Component: m.VisualHarnessPage,
          })),
      },
    ]
  : [];

// ---------------------------------------------------------------------------
// Spinner shown while lazy chunks load
// ---------------------------------------------------------------------------
function PageSpinner() {
  return (
    <div className="flex h-screen items-center justify-center">
      <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Layout wrappers
// ---------------------------------------------------------------------------
/** Pages outside a game share one frame; it stays put while the page inside it loads or changes. */
function PageLayout() {
  return (
    <AppFrame>
      <Suspense fallback={<div className="flex h-[60vh] items-center justify-center"><Spinner /></div>}>
        <Outlet />
      </Suspense>
    </AppFrame>
  );
}

function GameLayout({ children, map = false }: { children: React.ReactNode; map?: boolean }) {
  return (
    <div className={`flex h-dvh overflow-hidden ${map ? 'edge-to-edge-layout' : 'safe-area'}`}>
      <IconRail />
      <div className="min-w-0 flex-1 flex flex-col overflow-hidden">
        <BillingWarningBanner />
        <main className={`min-h-0 flex-1 relative overflow-hidden ${map ? '' : 'pb-14 md:pb-0'}`}>
          <FrozenBlocker>{children}</FrozenBlocker>
        </main>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Query client
// ---------------------------------------------------------------------------
const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: false } },
});

// Clear all cached query data when the user logs out, so the next
// login never shows stale data from a different account.
useAuthStore.subscribe((state, prevState) => {
  if ((prevState.isAuthenticated && !state.isAuthenticated) || prevState.user?.id !== state.user?.id) {
    queryClient.clear();
  }
});

// Asked once per start, so sign-in, sign-out and the profile know which sign-in this server offers.
void queryClient.prefetchQuery(signInConfigQuery());

// Successful mutations feed the tutorial engine, so a step can say "the base
// save succeeded after this step started". Lives for the life of the module.
subscribeMutationLog(queryClient, (key, at) => useTourStore.getState().recordSuccess(key, at));

/** Once passwords are gone there is none to reset, and an old link leads to the sign-in. */
function PasswordOnly({ children }: { children: React.ReactNode }) {
  const { passwordLogin } = useSignInMode();
  if (passwordLogin) return <>{children}</>;
  return <SignInGate password={children}><Navigate to="/login" replace /></SignInGate>;
}

function DashboardGate({children, allowGuest = false}: {children: React.ReactNode; allowGuest?: boolean}) {
  const player = useAuth();
  const account = useAccountSession();
  return ((allowGuest && player.kind === "player") || account.kind === "operator" || (import.meta.env.DEV && import.meta.env.VITE_LOCAL_DESIGN)) ? <>{children}</> : <AuthGuard>{children}</AuthGuard>;
}

// ---------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------
const router = createBrowserRouter([{ errorElement: <AppErrorFallback />, element: <><ResumeRecorder /><PushIntake /><TagIntake /><TourHost /><PlayerTour /></>, children: [
  // Preserve earlier entry links while using the canonical dashboard and player routes.
  { path: '/play/session', element: <Navigate to='/' replace/> },
  { path: '/explore', element: <Navigate to='/home' replace/> },
  ...Object.entries({'/home':'/dashboard','/play':'/dashboard?view=play','/organize':'/dashboard?view=organize','/me':'/profile'}).map(([path,to]) => ({path,element:<Navigate to={to} replace/>})),
  ...playerRoutes,
  { path: "/tag/*", element: null },
  // ── Public routes ──────────────────────────────────────────────────────
  {
    path: "/",
    element: <Home />,
  },
  // The illustrated welcome world is gone; old links go straight to sign-up.
  { path: "/welcome", element: <Navigate to="/register" replace /> },
  {
    path: "/login",
    element: (
      <GuestGuard allowParticipant>
        <Suspense fallback={<PageSpinner />}>
          <LoginPage />
        </Suspense>
      </GuestGuard>
    ),
  },
  {
    path: "/register/:token?",
    element: (
      <GuestGuard>
        <Suspense fallback={<PageSpinner />}>
          <RegisterPage />
        </Suspense>
      </GuestGuard>
    ),
  },
  {
    path: "/forgot-password",
    element: (
      <GuestGuard>
        <Suspense fallback={<PageSpinner />}>
          <PasswordOnly><ForgotPasswordPage /></PasswordOnly>
        </Suspense>
      </GuestGuard>
    ),
  },
  {
    path: "/reset-password/:token",
    element: (
      <GuestGuard>
        <Suspense fallback={<PageSpinner />}>
          <PasswordOnly><ResetPasswordPage /></PasswordOnly>
        </Suspense>
      </GuestGuard>
    ),
  },
  // ── The login service: back from it, out of it, and what an older account needs ──
  ...[
    { path: "/auth/oidc-complete", page: <OidcCompletePage /> },
    { path: "/auth/native-callback", page: <NativeCallbackPage /> },
    { path: "/signed-out", page: <SignedOutPage /> },
    { path: "/connect-account", page: <ConnectAccountPage /> },
  ].map(({ path, page }) => ({ path, element: <Suspense fallback={<PageSpinner />}>{page}</Suspense> })),
  {
    path: "/faq",
    element: (
      <Suspense fallback={<PageSpinner />}>
        <FaqPage />
      </Suspense>
    ),
  },
  {
    path: "/privacy",
    element: (
      <Suspense fallback={<PageSpinner />}>
        <PrivacyPage />
      </Suspense>
    ),
  },
  {
    path: "/email-confirmed",
    element: (
      <Suspense fallback={<PageSpinner />}>
        <EmailConfirmedPage />
      </Suspense>
    ),
  },
  {
    path: "/broadcast/:code",
    element: (
      <Suspense fallback={<PageSpinner />}>
        <LiveBroadcastPage />
      </Suspense>
    ),
  },
  {
    path: "/live",
    element: (
      <Suspense fallback={<PageSpinner />}>
        <LiveEntryPage />
      </Suspense>
    ),
  },
  {
    path: "/live/:code",
    element: (
      <Suspense fallback={<PageSpinner />}>
        <LiveBroadcastPage />
      </Suspense>
    ),
  },

  // ── Authenticated routes ────────────────────────────────────────────────
  {
    element: <PageLayout />,
    children: [
      { path: "/dashboard", element: <DashboardGate allowGuest><DashboardPage /></DashboardGate> },
      { path: "/profile", element: <DashboardGate><ProfilePage /></DashboardGate> },
      { path: "/org/members", element: <AuthGuard><OrgMembersPage /></AuthGuard> },
      { path: "/org/resources", element: <AuthGuard><OrgResourcesPage /></AuthGuard> },
      { path: "/org/create", element: <AuthGuard><FrozenBlocker><CreateOrgPage /></FrozenBlocker></AuthGuard> },
      { path: "/tutorials", element: <AuthGuard><FrozenBlocker><TutorialsPage /></FrozenBlocker></AuthGuard> },
      { path: "/admin", element: <AuthGuard><FrozenBlocker><AdminPanelLazy /></FrozenBlocker></AuthGuard> },
    ],
  },
  {
    path: "/game/:id",
    element: (
      <AuthGuard>
        <GameLayout map>
          <Suspense fallback={<PageSpinner />}>
            <GameWorkspace />
          </Suspense>
        </GameLayout>
      </AuthGuard>
    ),
  },
  {
    path: "/game/:id/nfc",
    element: (
      <AuthGuard>
        <GameLayout>
          <Suspense fallback={<PageSpinner />}>
            <NfcTagsPage />
          </Suspense>
        </GameLayout>
      </AuthGuard>
    ),
  },
  {
    path: "/billing",
    element: <Navigate to="/profile?tab=billing" replace />,
  },
  {
    path: "/billing/success",
    lazy: () =>
      import("@/features/billing/BillingSuccessPage").then((m) => ({
        Component: m.BillingSuccessPage,
      })),
  },
  {
    path: "/billing/cancel",
    lazy: () =>
      import("@/features/billing/BillingCancelPage").then((m) => ({
        Component: m.BillingCancelPage,
      })),
  },
  ...devRoutes,

  // ── Catch-all ──────────────────────────────────────────────────────────
  {
    path: "*",
    element: (
      <Suspense fallback={<PageSpinner />}>
        <NotFoundPage />
      </Suspense>
    ),
  },
]}]);

// ---------------------------------------------------------------------------
// App root
// ---------------------------------------------------------------------------
export default function App({ services }: { services: AppServices }) {
  return (
    <ErrorBoundary fallback={<AppErrorFallback />}>
      <QueryClientProvider client={queryClient}>
        <ServicesProvider services={services}>
          <LanguageRecoveryNotice />
          <RouterProvider router={router} />
        </ServicesProvider>
        <Toaster />
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
