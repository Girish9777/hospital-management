import { Navigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { ActionForm, Field, Select } from "../components/ui";

export default function Login() {
  const { user, login } = useAuth();
  if (user) return <Navigate to="/dashboard" replace />;
  return (
    <main className="login-page">
      <section className="login-story">
        <div className="brand">
          <span className="brand-mark">✚</span>
          <span>
            CareFlow<small>SMART SKIN CLINIC</small>
          </span>
        </div>
        <div>
          <p className="eyebrow">BETTER CONNECTED CARE</p>
          <h1>
            A little more clarity.
            <br />A lot more care.
          </h1>
          <p>
            Your patients, appointments, and clinical workflows, thoughtfully
            brought together.
          </p>
          <div className="login-features">
            <span>
              01 <strong>Organized patient records</strong>
            </span>
            <span>
              02 <strong>Connected clinic operations</strong>
            </span>
            <span>
              03 <strong>Clinician-led AI assistance</strong>
            </span>
          </div>
        </div>
        <p className="login-footnote">Built around the people you care for.</p>
      </section>
      <section className="login-form-panel">
        <div className="login-form">
          <p className="eyebrow">YOUR CLINIC, CONNECTED</p>
          <h2>Welcome back</h2>
          <p className="muted">Sign in with your clinic staff account.</p>
          <ActionForm submitLabel="Sign in to your workspace" onSubmit={login}>
            <Field
              label="Email address"
              name="email"
              type="email"
              autoComplete="username"
              maxLength={254}
            />
            <Select
              label="Account role"
              name="expectedRole"
              options={["owner", "doctor", "receptionist", "chemist"]}
            />
            <Field
              label="Password"
              name="password"
              type="password"
              autoComplete="current-password"
              maxLength={200}
            />
          </ActionForm>
          <p className="login-help">
            Need an account or access assistance?
            <br />
            Contact your clinic administrator.
          </p>
          <p className="security-note">
            Private workspace · Access for authorized clinic staff
          </p>
        </div>
      </section>
    </main>
  );
}
