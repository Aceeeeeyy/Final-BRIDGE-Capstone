import { BrowserRouter, Routes, Route, Navigate, Outlet, useNavigate, useLocation } from "react-router-dom";
import { Suspense, lazy, useState, useEffect } from "react";
import { Menu } from "lucide-react";

// Public pages the visitor lands on first stay in the main bundle.
import Landing from "./components/pages/Landing";
import LogIn from "./components/pages/LogIn";
import SignUp from "./components/pages/SignUp";

// Everything else is loaded on demand, so the first paint doesn't download
// the charting library and every dashboard page up front.
const ForgotPassword     = lazy(() => import("./components/pages/ForgotPassword"));
const ResetPassword      = lazy(() => import("./components/pages/ResetPassword"));
const VerifyEmail        = lazy(() => import("./components/pages/VerifyEmail"));
const VerifyLogin        = lazy(() => import("./components/pages/VerifyLogin"));
const Dashboard          = lazy(() => import("./components/pages/Dashboard"));
const AIIntervention     = lazy(() => import("./components/pages/AIIntervention"));
const Upload             = lazy(() => import("./components/pages/Upload"));
const Archives           = lazy(() => import("./components/pages/Archives"));
const AdminArchive       = lazy(() => import("./components/pages/AdminArchive"));
const AdminOverview      = lazy(() => import("./components/pages/AdminOverview"));
const ManageCompetencies = lazy(() => import("./components/pages/ManageCompetencies"));

// SIDEBAR IMPORTS
import TeacherSidebar from "./components/modals/TeacherSidebar";
import AdminSidebar from "./components/modals/AdminSidebar";
import logo from "./assets/logo-white.png";

// API
import { logIn, logOut, getCurrentUser, SESSION_EXPIRED_EVENT } from "./services/api";

const homeFor = (user) => (user.role === "admin" ? "/admin/overview" : "/teacher/dashboard");

function toAuthUser(user) {
  return {
    name:       `${user.firstName} ${user.lastName}`,
    email:      user.email,
    role:       user.role === "Administrator" ? "admin" : "teacher",
    schoolName: user.schoolName,
  };
}

function PageLoading() {
  return (
    <div className="flex min-h-[40vh] items-center justify-center text-sm text-[#053225]/70" role="status">
      Loading…
    </div>
  );
}

// ── Guard & layouts ───────────────────────────────────────────────────────────
// These live at module level (NOT inside AppRoutes). When they were declared
// inside AppRoutes they became a brand-new component type on every render, so
// React threw away and rebuilt the entire sidebar + page on each navigation,
// losing any state in them.
function RequireAuth({ authUser, allowedRoles, children }) {
  if (!authUser)                              return <Navigate to="/login" replace />;
  if (!allowedRoles.includes(authUser.role)) return <Navigate to="/login" replace />;
  return children;
}

// Below the `lg` breakpoint (1024px) the sidebar turns into a slide-in drawer that
// is opened from a sticky top bar; from `lg` up it is the fixed 240px column.
function Layout({ Sidebar, authUser, onSignOut }) {
  const [navOpen, setNavOpen] = useState(false);

  // While the drawer is open: Esc closes it, the page behind it can't scroll, and
  // it closes by itself if the window is widened into desktop size.
  useEffect(() => {
    if (!navOpen) return undefined;
    const onKey = (e) => { if (e.key === "Escape") setNavOpen(false); };
    const onResize = () => { if (window.innerWidth >= 1024) setNavOpen(false); };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
    };
  }, [navOpen]);

  return (
    <div className="min-h-screen bg-[#f1fff5]">
      {/* Mobile / tablet top bar */}
      <header className="sticky top-0 z-30 flex items-center gap-3 bg-[#7b966f] px-4 py-3 text-white shadow-md lg:hidden">
        <button
          type="button"
          onClick={() => setNavOpen(true)}
          aria-label="Open navigation menu"
          aria-controls="app-sidebar"
          aria-expanded={navOpen}
          className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/15 transition hover:bg-white/25"
        >
          <Menu size={22} />
        </button>
        <span className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-full bg-white p-1">
          <img src={logo} alt="" className="h-full w-full object-contain" />
        </span>
        <span className="text-lg font-bold tracking-[0.18em]">BRIDGE</span>
      </header>

      {/* Dim backdrop behind the open drawer */}
      {navOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/40 lg:hidden"
          onClick={() => setNavOpen(false)}
          aria-hidden="true"
        />
      )}

      <Sidebar open={navOpen} onClose={() => setNavOpen(false)} onSignOut={onSignOut} user={authUser} />

      <main className="min-w-0 p-3 sm:p-6 lg:ml-[277px] lg:w-[calc(100%-277px)]">
        <Suspense fallback={<PageLoading />}>
          <Outlet />
        </Suspense>
      </main>
    </div>
  );
}

// ─── App ───────────────────────────────────────────────────────────────────────
function AppRoutes() {
  // authUser is hydrated from whatever logIn() already stored in localStorage
  // ("bridge-user"), so a refresh keeps the session alive without re-calling the API.
  const [authUser, setAuthUser] = useState(() => {
    const stored = getCurrentUser();
    return stored ? toAuthUser(stored) : null;
  });

  const [sessionExpired, setSessionExpired] = useState(false);

  const navigate = useNavigate();
  const location = useLocation();

  // Keep URL in sync with role after refresh
  useEffect(() => {
    if (!authUser) return;
    if (!location.pathname.startsWith(`/${authUser.role}`)) {
      navigate(homeFor(authUser), { replace: true });
    }
  }, [authUser, location.pathname, navigate]);

  // The API layer announces when a session can't be refreshed any more (refresh
  // token expired or revoked). Drop back to the login page with a notice rather
  // than leaving the user on screens that only show errors.
  useEffect(() => {
    const onExpired = () => {
      setSessionExpired(true);
      setAuthUser(null);
      navigate("/login", { replace: true });
    };
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
  }, [navigate]);

  // ── Auth actions ─────────────────────────────────────────────────────────────
  // Login is two steps: password (here), then the code emailed to the account
  // (VerifyLogin.jsx). logIn() only checks the password and triggers the email;
  // the session is created by finishLogin() once the code has been verified.
  //
  // login is async — LogIn.jsx awaits the return value before showing an error.
  // Returns `true` when the password was accepted (the user is sent on to enter
  // their code), or the backend's error message string on failure
  // (e.g. "Invalid email or password." vs an account-lockout message) so the
  // login page can show the specific reason instead of a generic one.
  const login = async ({ email, password }) => {
    const { data, error, code } = await logIn({ email, password });
    // An unverified account needs more than a message so LogIn.jsx can link to /verify-email.
    if (code === 'EMAIL_NOT_VERIFIED') return { code, error };
    if (error || !data) return error || 'Invalid email or password.';

    // Password OK → a code was emailed. The challenge token lives only in router
    // state (not the URL or storage), so a refresh sends the user back to log in.
    if (data.requiresTwoFactor) {
      navigate("/verify-login", {
        replace: true,
        state: { email: data.email, challengeToken: data.challengeToken },
      });
      return true;
    }

    // Defensive: a response that already carries a session (tokens stored by logIn()).
    if (data.user) {
      finishLogin(data.user);
      return true;
    }
    return 'Invalid email or password.';
  };

  // Called with the user object returned by a completed login (after the code step).
  const finishLogin = (user) => {
    const auth = toAuthUser(user);
    setSessionExpired(false);
    setAuthUser(auth);
    navigate(homeFor(auth), { replace: true });
  };

  const signOut = () => {
    logOut();
    setAuthUser(null);
    navigate("/login", { replace: true });
  };

  // Public pages bounce a logged-in user straight to their home screen.
  const publicOnly = (element) => (authUser ? <Navigate to={homeFor(authUser)} replace /> : element);

  // ── Routes ───────────────────────────────────────────────────────────────────
  return (
    <Suspense fallback={<PageLoading />}>
      <Routes>
        {/* FRONT COVER — first page shown when the system runs */}
        <Route path="/" element={publicOnly(<Landing />)} />

        <Route path="/signup" element={<SignUp />} />
        <Route path="/login" element={publicOnly(<LogIn onLogin={login} sessionExpired={sessionExpired} />)} />
        <Route path="/verify-login" element={publicOnly(<VerifyLogin onVerified={finishLogin} />)} />
        <Route path="/forgot-password" element={publicOnly(<ForgotPassword />)} />
        <Route path="/reset-password" element={publicOnly(<ResetPassword />)} />
        <Route path="/verify-email" element={publicOnly(<VerifyEmail />)} />

        {/* TEACHER ROUTES */}
        <Route
          path="/teacher"
          element={
            <RequireAuth authUser={authUser} allowedRoles={["teacher"]}>
              <Layout Sidebar={TeacherSidebar} authUser={authUser} onSignOut={signOut} />
            </RequireAuth>
          }
        >
          <Route index element={<Navigate to="dashboard" replace />} />
          <Route path="dashboard"       element={<Dashboard />} />
          <Route path="ai-intervention" element={<AIIntervention />} />
          <Route path="upload"          element={<Upload />} />
          <Route path="archives"        element={<Archives />} />
          {/* The old Export tab was folded into Archives, which now also
              handles PDF downloads — redirect any stale links/bookmarks. */}
          <Route path="export"          element={<Navigate to="../archives" replace />} />
        </Route>

        {/* ADMIN ROUTES */}
        <Route
          path="/admin"
          element={
            <RequireAuth authUser={authUser} allowedRoles={["admin"]}>
              <Layout Sidebar={AdminSidebar} authUser={authUser} onSignOut={signOut} />
            </RequireAuth>
          }
        >
          <Route index element={<Navigate to="overview" replace />} />
          <Route path="overview"     element={<AdminOverview />} />
          <Route path="competencies" element={<ManageCompetencies />} />
          <Route path="archives"     element={<AdminArchive />} />
        </Route>

        {/* Fallback */}
        <Route path="*" element={authUser ? <Navigate to={homeFor(authUser)} replace /> : <Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}
