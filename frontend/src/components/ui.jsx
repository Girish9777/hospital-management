import { Children, Component, useEffect, useId, useRef, useState } from "react";

export function PageHeader({
  eyebrow = "CLINIC WORKSPACE",
  title,
  description,
  children,
}) {
  return (
    <header className="page-heading">
      <div>
        <p className="eyebrow">{eyebrow}</p>
        <h1>{title}</h1>
        <p className="muted">{description}</p>
      </div>
      {children}
    </header>
  );
}

export function Panel({ title, description, children, className = "" }) {
  return (
    <section className={`panel ${className}`}>
      {title && (
        <div className="panel-heading">
          <h2>{title}</h2>
          {description && <p className="muted">{description}</p>}
        </div>
      )}
      {children}
    </section>
  );
}

export function Notice({ children, error = false }) {
  const hasContent = Children.toArray(children).some((child) =>
    typeof child === "string" ? child.trim() : child != null,
  );
  return hasContent ? (
    <div
      className={`notice ${error ? "notice-error" : ""}`}
      role={error ? "alert" : "status"}
    >
      {children}
    </div>
  ) : null;
}

export function ResourceState({ resource }) {
  if (resource.loading)
    return (
      <p className="loading" role="status">
        Loading clinic data…
      </p>
    );
  if (resource.error)
    return (
      <Notice error>
        {resource.error}{" "}
        <button className="text-button" onClick={resource.reload}>
          Try again
        </button>
      </Notice>
    );
  return null;
}

export function Field({ label, as = "input", children, ...props }) {
  const id = useId();
  const Tag = as;
  return (
    <div className={`field ${as === "textarea" ? "field-wide" : ""}`}>
      <label htmlFor={id}>{label}</label>
      <Tag id={id} required {...props}>
        {children}
      </Tag>
    </div>
  );
}

export function Select({
  label,
  options,
  placeholder = "Select an option",
  ...props
}) {
  const initial = props.value === undefined ? { defaultValue: "" } : {};
  const hasEmpty = options.some(
    (option) => Array.isArray(option) && option[0] === "",
  );
  return (
    <Field label={label} as="select" {...initial} {...props}>
      {!hasEmpty && (
        <option value="" disabled>
          {placeholder}
        </option>
      )}
      {options.map((option) => {
        const [value, text] = Array.isArray(option) ? option : [option, option];
        return (
          <option key={value} value={value}>
            {text}
          </option>
        );
      })}
    </Field>
  );
}

export function ActionForm({
  onSubmit,
  submitLabel = "Save",
  children,
  className = "",
  onSuccess,
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const submitting = useRef(false);
  async function submit(event) {
    event.preventDefault();
    if (submitting.current) return;
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    if (
      Object.values(data).some(
        (value) =>
          typeof value === "string" && value.length > 0 && !value.trim(),
      )
    ) {
      setMessage("Please enter text rather than only spaces.");
      setError(true);
      return;
    }
    submitting.current = true;
    setBusy(true);
    setMessage("");
    setError(false);
    try {
      const feedback = await onSubmit(data, form);
      setMessage(feedback || "Saved successfully.");
      onSuccess?.();
    } catch (failure) {
      setError(true);
      setMessage(failure.message);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className={className} aria-busy={busy}>
      <fieldset disabled={busy}>
        <div className="form-grid">{children}</div>
        <button className="primary-button" type="submit">
          {busy ? "Please wait…" : submitLabel}
        </button>
      </fieldset>
      <Notice error={error}>{message}</Notice>
    </form>
  );
}

export function Table({ columns, rows, empty = "No records found.", caption }) {
  return (
    <div>
    <div className="table-wrap" role="region" tabIndex={0} aria-label="Scrollable records">
      <table>
        <caption className="sr-only">
          {caption || columns.map((c) => c[0]).join(", ")}
        </caption>
        <thead>
          <tr>
            {columns.map(([label]) => (
              <th scope="col" key={label}>
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length ? (
            rows.map((row, i) => (
              <tr key={row.id || i}>
                {columns.map(([label, render]) => (
                  <td key={label}>{render(row)}</td>
                ))}
              </tr>
            ))
          ) : null}
        </tbody>
      </table>
    </div>
    {!rows.length && <p className="empty-state" role="status">{empty}</p>}
    </div>
  );
}

export function Badge({ children }) {
  const positive = ["booked", "Active", "In stock"].includes(children);
  const negative = ["cancelled", "Inactive", "Expired", "Low stock"].includes(
    children,
  );
  return (
    <span
      className={`badge ${positive ? "badge-green" : negative ? "badge-red" : "badge-amber"}`}
    >
      {children}
    </span>
  );
}

export function Pagination({ pagination, page, setPage }) {
  const pages = Math.max(
    1,
    pagination?.pages ?? Math.ceil((pagination?.total || 0) / (pagination?.limit || 1)),
  );
  useEffect(() => {
    if (pagination && page > pages) setPage(pages);
  }, [pagination, page, pages, setPage]);
  if (!pagination) return null;
  return (
    <nav className="pagination" aria-label="Pagination">
      <span>
        {pagination.total} records · Page {page} of {pages}
      </span>
      <div className="actions">
        <button disabled={page <= 1} onClick={() => setPage(page - 1)}>
          Previous
        </button>
        <button disabled={page >= pages} onClick={() => setPage(page + 1)}>
          Next
        </button>
      </div>
    </nav>
  );
}

export const money = (value) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(
    value,
  );
export { today } from "../lib/date";

export class ErrorBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (this.state.failed)
      return (
        <main className="fatal">
          <h1>Something went wrong</h1>
          <p>Please reload the application to continue.</p>
          <button onClick={() => window.location.reload()}>Reload</button>
        </main>
      );
    return this.props.children;
  }
}
