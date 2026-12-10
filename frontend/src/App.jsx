import { lazy, Suspense } from "react";
import { Navigate, Outlet, Route, Routes, Link } from "react-router-dom";
import { useAuth } from "./auth/AuthContext";
import Layout, { navigation } from "./components/Layout";
import Login from "./pages/Login";
const Dashboard = lazy(() => import("./pages/Dashboard"));
const Patients = lazy(() => import("./pages/Patients"));
const Appointments = lazy(() => import("./pages/Appointments"));
const Consultations = lazy(() => import("./pages/Consultations"));
const Analysis = lazy(() => import("./pages/Analysis"));
const Pharmacy = lazy(() => import("./pages/Pharmacy"));
const Staff = lazy(() => import("./pages/Staff"));

function Protected({ roles }) {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  if (roles && !roles.includes(user.role))
    return (
      <section>
        <h1>Access restricted</h1>
        <p>Your account does not have access to this workspace.</p>
        <Link to="/dashboard">Return to overview</Link>
      </section>
    );
  return <Outlet />;
}

function LegacyClinic() {
  const { user } = useAuth();
  return (
    <Navigate
      to={user.role === "chemist" ? "/pharmacy" : "/consultations"}
      replace
    />
  );
}

export default function App() {
  const { loading, error, retry } = useAuth();
  if (loading)
    return (
      <div className="app-loading" role="status">
        <span className="brand-mark">✚</span>
        <p>Opening your clinic workspace…</p>
      </div>
    );
  if (error)
    return (
      <div className="app-loading">
        <h1>Clinic connection unavailable</h1>
        <p role="alert">{error}</p>
        <button onClick={retry}>Try again</button>
      </div>
    );
  const pages = [
    Dashboard,
    Patients,
    Appointments,
    Consultations,
    Analysis,
    Pharmacy,
    Staff,
  ];
  return (
    <Suspense
      fallback={
        <p className="loading" role="status">
          Loading workspace…
        </p>
      }
    >
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route element={<Protected />}>
          <Route element={<Layout />}>
            {navigation.map((item, i) => {
              const Page = pages[i];
              return (
                <Route
                  key={item.path}
                  element={<Protected roles={item.roles} />}
                >
                  <Route path={item.path} element={<Page />} />
                </Route>
              );
            })}
            <Route path="/clinic.html" element={<LegacyClinic />} />
            <Route
              path="*"
              element={
                <section>
                  <h1>Page not found</h1>
                  <Link to="/dashboard">Return to overview</Link>
                </section>
              }
            />
          </Route>
        </Route>
        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route path="/index.html" element={<Navigate to="/login" replace />} />
        {["dashboard", "patients", "appointments", "staff"].map((page) => (
          <Route
            key={page}
            path={`/${page}.html`}
            element={<Navigate to={`/${page}`} replace />}
          />
        ))}
      </Routes>
    </Suspense>
  );
}
