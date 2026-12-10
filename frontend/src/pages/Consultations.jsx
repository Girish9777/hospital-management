import { useEffect, useState } from "react";
import { allPages } from "../lib/api";
import { api } from "../lib/api";
import { useResource } from "../hooks/useResource";
import {
  ActionForm,
  Field,
  Notice,
  PageHeader,
  Panel,
  ResourceState,
  Select,
  Table,
} from "../components/ui";

function PatientDetails({ id }) {
  const resource = useResource(`/patients/${id}`);
  const patient = resource.data?.patient;
  return (
    <div className="patient-context">
      <ResourceState resource={resource} />
      {patient && (
        <>
          <strong>
            {patient.name} · {patient.age} years · {patient.gender} ·{" "}
            {patient.blood_group}
          </strong>
          <p>Allergies: {patient.allergies}</p>
          <p>Medical history: {patient.medical_history}</p>
        </>
      )}
    </div>
  );
}

export default function Consultations() {
  const [appointments, setAppointments] = useState([]);
  const [appointmentId, setAppointmentId] = useState("");
  const [optionsError, setOptionsError] = useState("");
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const resource = useResource("/consultations");
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setOptionsError("");
    // Include completed visits that do not yet have a prescription.
    Promise.all([
      allPages("/appointments", "appointments", controller.signal),
      api("/consultations", { signal: controller.signal }),
    ])
      .then(([visits, history]) => {
        if (!controller.signal.aborted)
          setAppointments(
            visits.filter(
              (visit) =>
                visit.status !== "cancelled" &&
                !history.consultations.some(
                  (c) => c.appointmentId === visit.id,
                ),
            ),
          );
      })
      .catch((error) => {
        if (!controller.signal.aborted) setOptionsError(error.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [revision]);
  const selected = appointments.find((item) => item.id === appointmentId);
  return (
    <>
      <PageHeader
        title="Consultations"
        description="Document clinical decisions and plan the next step in patient care."
      />
      <Panel
        title="Record a consultation"
        description="Saving a prescription also completes its appointment."
      >
        <Notice error>
          {optionsError}{" "}
          {optionsError && (
            <button onClick={() => setRevision((v) => v + 1)}>Retry</button>
          )}
        </Notice>
        {loading ? (
          <p role="status">Loading eligible appointments…</p>
        ) : (
          <>
            <ActionForm
              submitLabel="Save consultation & prescription"
              onSubmit={async (values, form) => {
                await api("/consultations", { method: "POST", body: values });
                form.reset();
                setAppointmentId("");
                setRevision((v) => v + 1);
                resource.reload();
                return "Consultation saved and appointment completed.";
              }}
            >
              <Select
                label="Appointment"
                name="appointmentId"
                value={appointmentId}
                onChange={(e) => setAppointmentId(e.target.value)}
                options={appointments.map((a) => [
                  a.id,
                  `${a.patientName} · ${a.doctorName} · ${a.date} ${a.time}`,
                ])}
              />
              <Field label="Follow-up date" name="followUpDate" type="date" />
              <Field
                label="Clinical diagnosis"
                name="diagnosis"
                as="textarea"
                maxLength={2000}
              />
              <Field
                label="Prescription and care instructions"
                name="prescription"
                as="textarea"
                maxLength={4000}
              />
            </ActionForm>
            {!appointments.length && !optionsError && (
              <p className="muted">
                No visits are awaiting a prescription. Book an appointment to
                get started.
              </p>
            )}
          </>
        )}
        {selected && (
          <PatientDetails key={selected.patientId} id={selected.patientId} />
        )}
      </Panel>
      <Panel
        title="Consultation history"
        description="Most recent 100 consultations within your access permissions."
      >
        <ResourceState resource={resource} />
        {resource.data && (
          <Table
            rows={resource.data.consultations}
            empty="No consultations recorded yet."
            columns={[
              ["Patient", (row) => row.patientName],
              ["Doctor", (row) => row.doctorName],
              ["Diagnosis", (row) => row.diagnosis],
              [
                "Prescription",
                (row) => (
                  <span className="preserve-lines">{row.prescription}</span>
                ),
              ],
              ["Follow-up", (row) => row.followUpDate],
            ]}
          />
        )}
      </Panel>
    </>
  );
}
