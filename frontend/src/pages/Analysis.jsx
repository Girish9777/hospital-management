import { useState } from "react";
import { api } from "../lib/api";
import { ActionForm, Field, PageHeader, Panel } from "../components/ui";

export default function Analysis() {
  const [result, setResult] = useState(null);
  return (
    <>
      <PageHeader
        eyebrow="CLINICIAN SUPPORT"
        title="AI symptom assistance"
        description="Turn reported skin symptoms into a structured summary for clinical review."
      />
      <div className="analysis-grid">
        <Panel
          title="Start with the reported symptoms"
          description="Describe symptoms, duration, and relevant context. Do not include names, contact details, or patient identifiers."
        >
          <ActionForm
            submitLabel="Generate symptom summary"
            onSubmit={async (values) => {
              setResult(null);
              const response = await api("/ai/symptom-summary", {
                method: "POST",
                body: values,
              });
              setResult(response);
              return "Summary ready for clinician review.";
            }}
          >
            <Field
              label="Reported symptoms"
              name="symptoms"
              as="textarea"
              minLength={10}
              maxLength={2000}
              placeholder="For example: itchy, dry patches on the forearm for two weeks…"
            />
            <Field
              label="Relevant history (optional)"
              name="relevantHistory"
              as="textarea"
              required={false}
              maxLength={2000}
            />
          </ActionForm>
        </Panel>
        <aside className="guidance-card">
          <span className="guidance-symbol" aria-hidden="true">
            ✧
          </span>
          <h2>Clinical judgment comes first.</h2>
          <p>
            This tool summarizes text supplied by a clinician. It does not
            diagnose skin conditions, analyze photographs, or prescribe
            treatment.
          </p>
          <p>
            Review every output before using it in care. The AI service is
            optional and requires server configuration.
          </p>
          <p>
            Patient photographs can be stored securely under{" "}
            <strong>Patients → Documents</strong>.
          </p>
        </aside>
      </div>
      {result && (
        <Panel
          title="AI-generated summary"
          description="Clinician review required"
        >
          <p className="preserve-lines">{result.summary}</p>
          <h3>Notable symptoms</h3>
          {result.notableSymptoms.length ? (
            <ul>
              {result.notableSymptoms.map((item, i) => (
                <li key={i}>{String(item)}</li>
              ))}
            </ul>
          ) : (
            <p>None returned.</p>
          )}
          <h3>Questions for the clinician</h3>
          {result.questionsForClinician.length ? (
            <ul>
              {result.questionsForClinician.map((item, i) => (
                <li key={i}>{String(item)}</li>
              ))}
            </ul>
          ) : (
            <p>None returned.</p>
          )}
          <p className="disclaimer">{result.disclaimer}</p>
        </Panel>
      )}
    </>
  );
}
