import { useState } from "react";
import { useAuth } from "../auth/AuthContext";
import { api } from "../lib/api";
import { useResource } from "../hooks/useResource";
import {
  ActionForm,
  Badge,
  Field,
  Notice,
  PageHeader,
  Panel,
  ResourceState,
  Select,
  Table,
} from "../components/ui";

export default function Staff() {
  const { user } = useAuth();
  const resource = useResource("/users");
  const [role, setRole] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function changeStatus(staff) {
    if (
      staff.isActive &&
      !window.confirm(
        `Deactivate ${staff.displayName}? Their sessions will be revoked.`,
      )
    )
      return;
    setError("");
    setBusy(true);
    try {
      await api(`/users/${staff.id}/status`, {
        method: "PATCH",
        body: { isActive: !staff.isActive },
      });
      resource.reload();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageHeader
        title="Staff & access"
        description="Manage your team and grant the right access for each role."
      />
      <Panel title="Create a staff account">
        <ActionForm
          submitLabel="Create account"
          onSubmit={async (values, form) => {
            if (values.role !== "doctor") delete values.specialization;
            await api("/users/register", { method: "POST", body: values });
            form.reset();
            setRole("");
            resource.reload();
            return "Staff account created.";
          }}
        >
          <Field label="Display name" name="displayName" maxLength={120} />
          <Field
            label="Email address"
            name="email"
            type="email"
            maxLength={254}
            autoComplete="off"
          />
          <Select
            label="Staff role"
            name="role"
            value={role}
            onChange={(e) => setRole(e.target.value)}
            options={["owner", "doctor", "receptionist", "chemist"]}
          />
          <Field
            label="Temporary password (at least 12 characters)"
            name="password"
            type="password"
            minLength={12}
            maxLength={200}
            autoComplete="new-password"
          />
          {role === "doctor" && (
            <Field
              label="Specialization (optional)"
              name="specialization"
              maxLength={120}
              required={false}
            />
          )}
        </ActionForm>
      </Panel>
      <Panel title="Clinic team">
        <ResourceState resource={resource} />
        <Notice error>{error}</Notice>
        {resource.data && (
          <Table
            rows={resource.data.users}
            columns={[
              ["Name", (row) => row.displayName],
              ["Email", (row) => row.email],
              ["Role", (row) => row.role],
              [
                "Status",
                (row) => <Badge>{row.isActive ? "Active" : "Inactive"}</Badge>,
              ],
              [
                "Action",
                (row) =>
                  row.id === user.id ? (
                    <span className="muted">Current account</span>
                  ) : (
                    <button disabled={busy} onClick={() => changeStatus(row)}>
                      {row.isActive ? "Deactivate" : "Reactivate"}
                    </button>
                  ),
              ],
            ]}
          />
        )}
      </Panel>
    </>
  );
}
