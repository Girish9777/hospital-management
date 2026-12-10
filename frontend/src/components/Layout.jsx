import { useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { Notice } from "./ui";

export const navigation = [
  {
    path: "/dashboard",
    label: "Overview",
    symbol: "◫",
    roles: ["owner", "doctor", "receptionist", "chemist"],
  },
  {
    path: "/patients",
    label: "Patients",
    symbol: "♧",
    roles: ["owner", "doctor", "receptionist"],
  },
  {
    path: "/appointments",
    label: "Appointments",
    symbol: "▦",
    roles: ["owner", "doctor", "receptionist"],
  },
  {
    path: "/consultations",
    label: "Consultations",
    symbol: "✚",
    roles: ["owner", "doctor"],
  },
  {
    path: "/analysis",
    label: "AI assistance",
    symbol: "✧",
    roles: ["owner", "doctor"],
  },
  {
    path: "/pharmacy",
    label: "Pharmacy & billing",
    symbol: "⊞",
    roles: ["owner", "chemist", "doctor"],
  },
  { path: "/staff", label: "Staff & access", symbol: "◎", roles: ["owner"] },
];

export default function Layout() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const location = useLocation();
  const navigate = useNavigate();
  const main = useRef(null);
  const menuButton = useRef(null);
  useEffect(() => {
    main.current?.focus();
  }, [location.pathname]);
  useEffect(() => {
    if (!open) return;
    const close = (event) => {
      if (event.key === "Escape") { setOpen(false); menuButton.current?.focus(); }
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [open]);
  async function signOut() {
    setBusy(true);
    setError("");
    try {
      await logout();
      navigate("/login", { replace: true, state: null });
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <aside
        id="mobile-nav"
        className={`sidebar ${open ? "sidebar-open" : ""}`}
      >
        <NavLink
          className="brand"
          to="/dashboard"
          onClick={() => setOpen(false)}
        >
          <span className="brand-mark">✚</span>
          <span>
            CareFlow<small>SMART SKIN CLINIC</small>
          </span>
        </NavLink>
        <p className="nav-label">WORKSPACE</p>
        <nav aria-label="Primary navigation">
          {navigation
            .filter((item) => item.roles.includes(user.role))
            .map((item) => (
              <NavLink
                key={item.path}
                to={item.path}
                onClick={() => setOpen(false)}
              >
                <span aria-hidden="true">{item.symbol}</span>
                {item.label}
              </NavLink>
            ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="care-note">
            <span aria-hidden="true">✧</span>
            <strong>
              Thoughtful care.
              <br />
              Connected workflows.
            </strong>
            <p>One workspace for your clinic team.</p>
          </div>
          <div className="user-card">
            <span className="avatar">{user.displayName.slice(0, 1)}</span>
            <div>
              <strong>{user.displayName}</strong>
              <small>{user.role}</small>
            </div>
          </div>
          <button className="sign-out" onClick={signOut} disabled={busy}>
            {busy ? "Signing out…" : "Sign out"}
          </button>
          <Notice error>{error}</Notice>
        </div>
      </aside>
      <div className="app-body">
        <header className="topbar">
          <div className="breadcrumb">
            CareFlow <span>/</span>{" "}
            {navigation.find((item) => item.path === location.pathname)
              ?.label || "Workspace"}
          </div>
          <div className="topbar-right">
            <span className="workspace-label">Clinic workspace</span>
            <button
              className="menu-button"
              ref={menuButton}
              aria-expanded={open}
              aria-controls="mobile-nav"
              onClick={() => setOpen(!open)}
            >
              {open ? "Close menu" : "Menu"}
            </button>
          </div>
        </header>
        <main id="main" tabIndex="-1" ref={main}>
          <Outlet />
        </main>
        <footer>
          CareFlow · Smart Skin Clinic <span>Care, with clarity.</span>
        </footer>
      </div>
    </div>
  );
}
