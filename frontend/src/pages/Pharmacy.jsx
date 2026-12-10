import { useEffect, useRef, useState } from "react";
import { useAuth } from "../auth/AuthContext";
import { allPages, api } from "../lib/api";
import { useResource } from "../hooks/useResource";
import {
  ActionForm,
  Badge,
  Field,
  money,
  Notice,
  PageHeader,
  Pagination,
  Panel,
  ResourceState,
  Select,
  Table,
  today,
} from "../components/ui";

function Billing({ medicines, onSaved }) {
  const pendingSale = useRef(null);
  const [page, setPage] = useState(1);
  const [receipt, setReceipt] = useState(null);
  const bills = useResource(`/bills?page=${page}&limit=20`);
  return (
    <>
      <Panel
        title="Create a medicine bill"
        description="The server calculates the total and deducts stock in one database transaction."
      >
        <ActionForm
          submitLabel="Save bill & deduct stock"
          onSubmit={async (values, form) => {
            const body = { ...values, quantity: Number(values.quantity) };
            const fingerprint = JSON.stringify(body);
            if (pendingSale.current?.fingerprint !== fingerprint) {
              pendingSale.current = { fingerprint, key: crypto.randomUUID() };
            }
            const result = await api("/bills", {
              method: "POST",
              body,
              idempotencyKey: pendingSale.current.key,
            });
            pendingSale.current = null;
            setReceipt(result.bill);
            form.reset();
            bills.reload();
            onSaved();
            return "Bill saved and stock updated.";
          }}
        >
          <Select
            label="Medicine batch"
            name="medicineId"
            options={medicines
              .filter((m) => m.stock > 0 && m.expiry >= today())
              .map((m) => [
                m.id,
                `${m.name} / ${m.batch} · ${m.stock} available · ${money(m.price)}`,
              ])}
          />
          <Field label="Quantity" name="quantity" type="number" min="1" />
        </ActionForm>
        {receipt && (
          <div className="receipt">
            <h3>Saved receipt</h3>
            <p>
              {receipt.medicine_name} · {receipt.quantity} ×{" "}
              {money(receipt.unit_price)}
            </p>
            <strong>Total: {money(receipt.total)}</strong>
            <small className="cell-detail">Bill ID: {receipt.id}</small>
          </div>
        )}
      </Panel>
      <Panel title="Billing history">
        <ResourceState resource={bills} />
        {bills.data && (
          <>
            <Table
              rows={bills.data.bills}
              empty="No bills recorded yet."
              columns={[
                ["Medicine", (row) => row.medicine_name],
                ["Quantity", (row) => row.quantity],
                ["Unit price", (row) => money(row.unit_price)],
                ["Total", (row) => money(row.total)],
                ["Date", (row) => new Date(row.created_at).toLocaleString()],
              ]}
            />
            <Pagination
              pagination={bills.data.pagination}
              page={page}
              setPage={setPage}
            />
          </>
        )}
      </Panel>
    </>
  );
}

export default function Pharmacy() {
  const { user } = useAuth();
  const canManage = ["owner", "chemist"].includes(user.role);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [medicines, setMedicines] = useState([]);
  const [optionsError, setOptionsError] = useState("");
  const [revision, setRevision] = useState(0);
  const resource = useResource(
    `/medicines?page=${page}&limit=20&q=${encodeURIComponent(query)}`,
  );
  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);
  useEffect(() => {
    if (!canManage) return;
    const controller = new AbortController();
    setOptionsError("");
    allPages("/medicines", "medicines", controller.signal)
      .then((items) => {
        if (!controller.signal.aborted) setMedicines(items);
      })
      .catch((error) => {
        if (!controller.signal.aborted) setOptionsError(error.message);
      });
    return () => controller.abort();
  }, [canManage, revision]);
  function reload() {
    resource.reload();
    setRevision((v) => v + 1);
  }
  return (
    <>
      <PageHeader
        title="Pharmacy & billing"
        description="Track medicine batches, monitor stock, and record sales."
      >
        {canManage && (
          <button
            className="primary-button"
            onClick={() => {
              setEditing(null);
              setShowForm(!showForm);
            }}
          >
            {showForm ? "Close form" : "+ Add medicine batch"}
          </button>
        )}
      </PageHeader>
      {canManage && showForm && (
        <Panel
          title={
            editing
              ? `Update · ${editing.name} / ${editing.batch}`
              : "Add medicine batch"
          }
        >
          <ActionForm
            key={editing?.id || "new"}
            submitLabel={editing ? "Update stock & price" : "Add batch"}
            onSubmit={async (values, form) => {
              const body = {
                ...values,
                ...(editing ? { expectedVersion: editing.version } : {}),
                stock: Number(values.stock),
                price: Number(values.price),
                lowStockThreshold: Number(values.lowStockThreshold),
              };
              await api(`/medicines${editing ? `/${editing.id}` : ""}`, {
                method: editing ? "PUT" : "POST",
                body,
              });
              form.reset();
              setEditing(null);
              setShowForm(false);
              reload();
            }}
          >
            {!editing && (
              <>
                <Field label="Medicine name" name="name" maxLength={120} />
                <Field label="Batch number" name="batch" maxLength={80} />
                <Field label="Expiry date" name="expiry" type="date" />
              </>
            )}
            <Field
              label="Stock quantity"
              name="stock"
              type="number"
              min="0"
              defaultValue={editing?.stock}
            />
            <Field
              label="Unit price (INR)"
              name="price"
              type="number"
              min="0"
              step="0.01"
              defaultValue={editing?.price}
            />
            <Field
              label="Low stock threshold"
              name="lowStockThreshold"
              type="number"
              min="0"
              defaultValue={editing?.lowStockThreshold ?? 10}
            />
            <button
              type="button"
              onClick={() => {
                setEditing(null);
                setShowForm(false);
              }}
            >
              Cancel
            </button>
          </ActionForm>
        </Panel>
      )}
      <Panel title="Medicine inventory">
        <Field
          label="Search medicines"
          type="search"
          required={false}
          maxLength={120}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <ResourceState resource={resource} />
        {resource.data && (
          <>
            <Table
              rows={resource.data.medicines}
              empty="No medicine batches found."
              columns={[
                ["Medicine", (row) => <strong>{row.name}</strong>],
                ["Batch", (row) => row.batch],
                ["Expiry", (row) => row.expiry],
                ["Stock", (row) => row.stock],
                ["Unit price", (row) => money(row.price)],
                ["Status", (row) => <Badge>{row.status}</Badge>],
                ...(canManage
                  ? [
                      [
                        "Action",
                        (row) => (
                          <button
                            onClick={() => {
                              setEditing(row);
                              setShowForm(true);
                              window.scrollTo({ top: 0, behavior: "smooth" });
                            }}
                          >
                            Update
                          </button>
                        ),
                      ],
                    ]
                  : []),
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
      {canManage && (
        <>
          <Notice error>
            {optionsError}{" "}
            {optionsError && (
              <button onClick={() => setRevision((v) => v + 1)}>
                Retry inventory options
              </button>
            )}
          </Notice>
          <Billing medicines={medicines} onSaved={reload} />
        </>
      )}
    </>
  );
}
