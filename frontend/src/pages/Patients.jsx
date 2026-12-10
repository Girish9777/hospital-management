import { useEffect, useState } from "react";
import { useAuth } from "../auth/AuthContext";
import { api, downloadDocument } from "../lib/api";
import { useResource } from "../hooks/useResource";
import {
  ActionForm,
  Field,
  Notice,
  PageHeader,
  Pagination,
  Panel,
  ResourceState,
  Select,
  Table,
} from "../components/ui";

function Documents({ patient, onClose }) {
  const [page, setPage] = useState(1);
  const resource = useResource(`/documents?patientId=${patient.id}&page=${page}&limit=20`);
  const [error, setError] = useState("");
  const [downloading, setDownloading] = useState("");
  async function download(file) {
    setError("");
    setDownloading(file.id);
    try {
      const blob = await downloadDocument(file.id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = file.originalName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setDownloading("");
    }
  }
  return (
    <Panel
      title={`Documents · ${patient.name}`}
      description="Private medical documents and skin photographs. PDF, JPEG, or PNG; maximum 10 MB."
    >
      <button onClick={onClose} className="text-button">
        Close documents
      </button>
      <ActionForm
        submitLabel="Upload document"
        onSubmit={async (values, form) => {
          if (!values.file?.size)
            throw new Error("Choose a non-empty document.");
          if (values.file.size > 10 * 1024 * 1024)
            throw new Error("Files must be 10 MB or smaller.");
          if (
            !["application/pdf", "image/jpeg", "image/png"].includes(
              values.file.type,
            )
          )
            throw new Error("Choose a PDF, JPEG, or PNG file.");
          const body = new FormData();
          body.append("patientId", patient.id);
          body.append("file", values.file);
          if (values.appointmentId)
            body.append("appointmentId", values.appointmentId.trim());
          await api("/documents", { method: "POST", body });
          form.reset();
          resource.reload();
          return "Document uploaded securely.";
        }}
      >
        <Field
          label="Document"
          name="file"
          type="file"
          accept="application/pdf,image/jpeg,image/png"
        />
        <Field
          label="Appointment ID (optional)"
          name="appointmentId"
          required={false}
          pattern="[a-fA-F0-9]{24}"
        />
      </ActionForm>
      <ResourceState resource={resource} />
      <Notice error>{error}</Notice>
      {resource.data && (
        <>
        <Table
          rows={resource.data.documents}
          columns={[
            ["File", (row) => row.originalName],
            ["Size", (row) => `${Math.ceil(row.size / 1024)} KB`],
            ["Uploaded", (row) => new Date(row.createdAt).toLocaleString()],
            [
              "Action",
              (row) => (
                <button
                  disabled={Boolean(downloading)}
                  onClick={() => download(row)}
                >
                  {downloading === row.id ? "Downloading…" : "Download"}
                </button>
              ),
            ],
          ]}
          empty="No documents uploaded for this patient."
        />
        <Pagination pagination={resource.data.pagination} page={page} setPage={setPage} />
        </>
      )}
    </Panel>
  );
}

export default function Patients() {
  const { user } = useAuth();
  const canEdit = ["owner", "receptionist"].includes(user.role);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [documents, setDocuments] = useState(null);
  const [message, setMessage] = useState("");
  const [success, setSuccess] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);
  const resource = useResource(
    `/patients?page=${page}&limit=20&q=${encodeURIComponent(query)}`,
  );
  async function archive(patient) {
    if (
      !window.confirm(
        `Archive ${patient.name}? Existing appointments and prescriptions will be retained.`,
      )
    )
      return;
    setBusy(true);
    setMessage("");
    try {
      await api(`/patients/${patient.id}`, { method: "DELETE" });
      if (documents?.id === patient.id) setDocuments(null);
      setSuccess("Patient archived. Existing clinical records are retained.");
      resource.reload();
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageHeader
        title="Patient directory"
        description="Patient details, medical history, and documents in one place."
      >
        {canEdit && (
          <button
            className="primary-button"
            onClick={() => {
              setEditing(null);
              setShowForm(!showForm);
            }}
          >
            {showForm ? "Close form" : "+ Register patient"}
          </button>
        )}
      </PageHeader>
      <Notice>{success}</Notice>
      {showForm && canEdit && (
        <Panel title={editing ? "Edit patient" : "Register a patient"}>
          <ActionForm
            key={editing?.id || "new"}
            submitLabel={editing ? "Save changes" : "Register patient"}
            onSubmit={async (values, form) => {
              await api(`/patients${editing ? `/${editing.id}` : ""}`, {
                method: editing ? "PUT" : "POST",
                body: { ...values, age: Number(values.age) },
              });
              form.reset();
              setSuccess(
                editing ? "Patient details updated." : "Patient registered.",
              );
              resource.reload();
              setShowForm(false);
              setEditing(null);
            }}
          >
            <Field
              label="Full name"
              name="name"
              maxLength={120}
              defaultValue={editing?.name}
            />
            <Field
              label="Age"
              name="age"
              type="number"
              min="1"
              max="120"
              defaultValue={editing?.age}
            />
            <Select
              label="Gender"
              name="gender"
              options={["Male", "Female", "Other"]}
              defaultValue={editing?.gender || ""}
            />
            <Field
              label="Phone number"
              name="phone"
              type="tel"
              pattern="[0-9]{7,15}"
              title="7 to 15 digits"
              defaultValue={editing?.phone}
            />
            <Select
              label="Blood group"
              name="bloodGroup"
              options={["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]}
              defaultValue={editing?.blood_group || ""}
            />
            <Field
              label="Allergies"
              name="allergies"
              required={false}
              maxLength={2000}
              defaultValue={editing?.allergies || ""}
            />
            <Field
              label="Medical history"
              name="medicalHistory"
              as="textarea"
              required={false}
              maxLength={4000}
              defaultValue={editing?.medical_history || ""}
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
        </Panel>
      )}
      <Panel title="Patients">
        <Field
          label="Search by name or phone"
          type="search"
          required={false}
          maxLength={120}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <ResourceState resource={resource} />
        <Notice error>{message}</Notice>
        {resource.data && (
          <>
            <Table
              rows={resource.data.patients}
              empty="No patients found. Register a patient or adjust your search."
              columns={[
                [
                  "Patient",
                  (row) => (
                    <>
                      <strong>{row.name}</strong>
                      <small className="cell-detail">
                        {row.age} years · {row.gender}
                      </small>
                    </>
                  ),
                ],
                ["Contact", (row) => row.phone],
                ["Blood group", (row) => row.blood_group],
                ["Allergies", (row) => row.allergies],
                ["Medical history", (row) => row.medical_history],
                [
                  "Actions",
                  (row) => (
                    <div className="actions">
                      {canEdit && (
                        <button
                          onClick={() => {
                            setEditing(row);
                            setShowForm(true);
                            window.scrollTo({ top: 0, behavior: "smooth" });
                          }}
                        >
                          Edit
                        </button>
                      )}
                      <button onClick={() => setDocuments(row)}>
                        Documents
                      </button>
                      {user.role === "owner" && (
                        <button
                          disabled={busy}
                          className="danger-button"
                          onClick={() => archive(row)}
                        >
                          Archive
                        </button>
                      )}
                    </div>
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
      {documents && (
        <Documents
          key={documents.id}
          patient={documents}
          onClose={() => setDocuments(null)}
        />
      )}
    </>
  );
}
