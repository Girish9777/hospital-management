import { useEffect, useState } from "react";
import { useAuth } from "../auth/AuthContext";
import { api, allPages } from "../lib/api";
import { useResource } from "../hooks/useResource";
import {
  ActionForm,
  Badge,
  Field,
  Notice,
  PageHeader,
  Pagination,
  Panel,
  ResourceState,
  Select,
  Table,
  today,
} from "../components/ui";

export default function Appointments() {
  const { user } = useAuth();
  const canBook = ["owner", "receptionist"].includes(user.role);
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [options, setOptions] = useState({
    patients: [],
    doctors: [],
    loading: true,
    error: "",
  });
  const [optionsRevision, setOptionsRevision] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const resource = useResource(
    `/appointments?page=${page}&limit=20${status ? `&status=${status}` : ""}`,
  );
  useEffect(() => {
    if (!canBook) return;
    const controller = new AbortController();
    setOptions({ patients: [], doctors: [], loading: true, error: "" });
    Promise.all([
      allPages("/patients", "patients", controller.signal),
      api("/doctors", { signal: controller.signal }),
    ])
      .then(([patients, doctors]) => {
        if (!controller.signal.aborted)
          setOptions({
            patients,
            doctors: doctors.doctors,
            loading: false,
            error: "",
          });
      })
      .catch((failure) => {
        if (!controller.signal.aborted)
          setOptions({
            patients: [],
            doctors: [],
            loading: false,
            error: failure.message,
          });
      });
    return () => controller.abort();
  }, [canBook, optionsRevision]);
  async function transition(item, nextStatus) {
    if (
      nextStatus === "cancelled" &&
      !window.confirm("Cancel this appointment?")
    )
      return;
    setBusy(true);
    setError("");
    try {
      await api(`/appointments/${item.id}`, {
        method: "PATCH",
        body: { status: nextStatus },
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
        title="Appointments"
        description="Organize visits and keep your care team on the same schedule."
      >
        {canBook && (
          <button
            className="primary-button"
            onClick={() => {
              setEditing(null);
              setShowForm(!showForm);
              setOptionsRevision((v) => v + 1);
            }}
          >
            {showForm ? "Close form" : "+ Book appointment"}
          </button>
        )}
      </PageHeader>
      {showForm && canBook && (
        <Panel
          title={
            editing
              ? `Reschedule · ${editing.patientName}`
              : "Book an appointment"
          }
        >
          <Notice error>
            {options.error}{" "}
            {options.error && (
              <button onClick={() => setOptionsRevision((v) => v + 1)}>
                Retry options
              </button>
            )}
          </Notice>
          {options.loading ? (
            <p role="status">Loading patients and doctors…</p>
          ) : (
            <ActionForm
              key={editing?.id || "new"}
              submitLabel={editing ? "Save schedule" : "Book appointment"}
              onSubmit={async (values) => {
                await api(`/appointments${editing ? `/${editing.id}` : ""}`, {
                  method: editing ? "PATCH" : "POST",
                  body: values,
                });
                resource.reload();
                setShowForm(false);
                setEditing(null);
              }}
            >
              {!editing && (
                <>
                  <Select
                    label="Patient"
                    name="patientId"
                    options={options.patients.map((p) => [
                      p.id,
                      `${p.name} · ${p.phone}`,
                    ])}
                  />
                  <Select
                    label="Doctor"
                    name="doctorId"
                    options={options.doctors.map((d) => [
                      d.id,
                      `${d.name} · ${d.specialization || "General"}`,
                    ])}
                  />
                </>
              )}
              <Field
                label="Date"
                name="date"
                type="date"
                min={today()}
                defaultValue={editing?.date}
              />
              <Field
                label="Time"
                name="time"
                type="time"
                defaultValue={editing?.time}
              />
              <Field
                label="Reason for visit"
                name="reason"
                as="textarea"
                maxLength={500}
                defaultValue={editing?.reason}
              />
              <button
                type="button"
                onClick={() => {
                  setShowForm(false);
                  setEditing(null);
                }}
              >
                Cancel
              </button>
            </ActionForm>
          )}
        </Panel>
      )}
      <Panel title="Visit schedule">
        <Select
          label="Filter by status"
          required={false}
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
          options={[["", "All statuses"], "booked", "completed", "cancelled"]}
          placeholder="All statuses"
        />
        <ResourceState resource={resource} />
        <Notice error>{error}</Notice>
        {resource.data && (
          <>
            <Table
              rows={resource.data.appointments}
              empty="No appointments found for this selection."
              columns={[
                [
                  "Patient",
                  (row) => (
                    <>
                      <strong>{row.patientName}</strong>
                      <small className="cell-detail">ID: {row.id}</small>
                    </>
                  ),
                ],
                ["Doctor", (row) => row.doctorName],
                [
                  "Visit",
                  (row) => (
                    <>
                      {row.date}
                      <small className="cell-detail">{row.time}</small>
                    </>
                  ),
                ],
                ["Reason", (row) => row.reason],
                ["Status", (row) => <Badge>{row.status}</Badge>],
                [
                  "Actions",
                  (row) =>
                    row.status === "booked" ? (
                      <div className="actions">
                        {canBook && (
                          <>
                            <button
                              onClick={() => {
                                setEditing(row);
                                setShowForm(true);
                                window.scrollTo({ top: 0, behavior: "smooth" });
                              }}
                            >
                              Reschedule
                            </button>
                            <button
                              disabled={busy}
                              onClick={() => transition(row, "cancelled")}
                            >
                              Cancel
                            </button>
                          </>
                        )}
                        {["owner", "doctor"].includes(user.role) && (
                          <button
                            disabled={busy}
                            onClick={() => transition(row, "completed")}
                          >
                            Complete
                          </button>
                        )}
                      </div>
                    ) : (
                      "—"
                    ),
                ],
              ]}
            />
            <Pagination
              pagination={resource.data.pagination}
              page={page}
              setPage={setPage}
            />
          </>
        )}
      </Panel>
    </>
  );
}
