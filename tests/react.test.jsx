/** @vitest-environment jsdom */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { AuthProvider } from "../frontend/src/auth/AuthContext";
import App from "../frontend/src/App";
import { api, resetCsrf } from "../frontend/src/lib/api";
import { ActionForm, Field, Pagination, Table } from "../frontend/src/components/ui";
import { useResource } from "../frontend/src/hooks/useResource";
import { today, setClinicTimeZone } from "../frontend/src/lib/date";
import Analysis from "../frontend/src/pages/Analysis";

function response(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
    clone: () => response(payload, status),
  };
}
function mount(path = "/dashboard") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
}
const owner = { id: "owner-id", displayName: "Clinic Owner", role: "owner" };
const stats = {
  patients: 0,
  todayAppointments: 0,
  doctors: 1,
  revenue: 0,
  appointments: 0,
  medicines: 0,
  lowStock: 0,
  expired: 0,
  upcoming: [],
  recentPatients: [],
};

// Cold lazy imports on Windows/OneDrive can exceed Testing Library's default 1s.
const findHeading = (name) =>
  screen.findByRole("heading", { name }, { timeout: 10000 });

beforeEach(() => {
  resetCsrf();
  vi.stubGlobal("fetch", vi.fn());
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("React authentication and navigation", () => {
  it("restores a server-verified session and renders real dashboard empty states", async () => {
    fetch.mockImplementation(async (url) =>
      response(url.endsWith("/auth/me") ? { user: owner } : stats),
    );
    mount();
    expect(await findHeading("Welcome, Clinic Owner")).toBeTruthy();
    expect(
      await screen.findByText(
        "No upcoming appointments. New bookings will appear here.",
      ),
    ).toBeTruthy();
    expect(sessionStorage.length).toBe(0);
    expect(localStorage.length).toBe(0);
  });

  it("redirects an anonymous user to login and sends the selected role with secure cookies", async () => {
    fetch.mockImplementation(async (url) => {
      if (url.endsWith("/auth/me"))
        return response({ error: "Authentication required." }, 401);
      if (url.endsWith("/auth/csrf"))
        return response({ csrfToken: "csrf-test" });
      if (url.endsWith("/auth/login")) return response({ user: owner });
      return response(stats);
    });
    mount("/patients");
    fireEvent.change(await screen.findByLabelText("Email address"), {
      target: { value: "owner@example.test" },
    });
    fireEvent.change(screen.getByLabelText("Account role"), {
      target: { value: "owner" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "Password123!" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Sign in to your workspace" }),
    );
    await waitFor(() =>
      expect(
        fetch.mock.calls.some(([url]) => url.endsWith("/auth/login")),
      ).toBe(true),
    );
    const call = fetch.mock.calls.find(([url]) => url.endsWith("/auth/login"));
    expect(JSON.parse(call[1].body)).toEqual({
      email: "owner@example.test",
      expectedRole: "owner",
      password: "Password123!",
    });
    expect(call[1].credentials).toBe("include");
    expect(call[1].headers["X-CSRF-Token"]).toBe("csrf-test");
  });

  it("blocks unauthorized routes without requesting their records", async () => {
    fetch.mockResolvedValue(response({ user: { ...owner, role: "chemist" } }));
    mount("/patients");
    expect(
      await screen.findByRole("heading", { name: "Access restricted" }),
    ).toBeTruthy();
    expect(fetch.mock.calls.some(([url]) => url.includes("/patients"))).toBe(
      false,
    );
    expect(screen.queryByRole("link", { name: "Patients" })).toBeNull();
  });

  it("shows connection failures and allows session restoration to retry", async () => {
    fetch.mockRejectedValueOnce(new TypeError("Network failure"));
    mount();
    expect(
      await screen.findByRole("heading", {
        name: "Clinic connection unavailable",
      }),
    ).toBeTruthy();
    fetch.mockImplementation(async (url) =>
      response(url.endsWith("/auth/me") ? { user: owner } : stats),
    );
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByRole("heading", { name: "Welcome, Clinic Owner" }),
    ).toBeTruthy();
  });

  it("clears the workspace when a request returns an expired-session response", async () => {
    fetch.mockImplementation(async (url) =>
      url.endsWith("/auth/me")
        ? response({ user: owner })
        : response({ error: "Invalid or expired session." }, 401),
    );
    mount();
    expect(
      await screen.findByRole("heading", { name: "Welcome back" }),
    ).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Patients" })).toBeNull();
  });
});

describe("API and mutation handling", () => {
  it("keeps scroll-region labels distinct from nearby patient form fields", () => {
    render(<><Field label="Blood group" name="bloodGroup" /><Table columns={[["Blood group", row => row.group]]} rows={[]} /></>);
    expect(screen.getByLabelText("Blood group", { exact: false }).tagName).toBe("INPUT");
    expect(screen.getByRole("region", { name: "Scrollable records" })).toBeTruthy();
    expect(screen.getByText("No records found.")).toBeTruthy();
  });

  it("keeps billing replay keys through CSRF refresh without retrying network failures", async () => {
    fetch.mockImplementationOnce(async () => response({ csrfToken: "first" }))
      .mockImplementationOnce(async () => response({ error: "A valid CSRF token is required." }, 403))
      .mockImplementationOnce(async () => response({ csrfToken: "second" }))
      .mockImplementationOnce(async () => response({ bill: { id: "saved" } }));
    await api("/bills", { method: "POST", body: { quantity: 1 }, idempotencyKey: "fictional-stable-bill-key" });
    const writes = fetch.mock.calls.filter(([url]) => url.endsWith("/bills"));
    expect(writes).toHaveLength(2);
    expect(writes.map(([, config]) => config.headers["Idempotency-Key"])).toEqual(["fictional-stable-bill-key", "fictional-stable-bill-key"]);
  });

  it("does not display stale patient data after changing a resource path", async () => {
    let finishOld;
    fetch.mockImplementation(url => url.includes("old-patient")
      ? new Promise(resolve => { finishOld = resolve; })
      : Promise.resolve(response({ name: "New fictional patient" })));
    function Record({ path }) {
      const resource = useResource(path);
      return <p>{resource.loading ? "Loading" : resource.data?.name}</p>;
    }
    const view = render(<Record path="/patients/old-patient" />);
    view.rerender(<Record path="/patients/new-patient" />);
    expect(await screen.findByText("New fictional patient")).toBeTruthy();
    finishOld(response({ name: "Old fictional patient" }));
    await waitFor(() => expect(screen.queryByText("Old fictional patient")).toBeNull());
    expect(screen.getByText("New fictional patient")).toBeTruthy();
  });

  it("returns to a valid pagination page when the final row is removed", async () => {
    const setPage = vi.fn();
    render(<Pagination pagination={{ total: 20, limit: 20, pages: 1 }} page={2} setPage={setPage} />);
    await waitFor(() => expect(setPage).toHaveBeenCalledWith(1));
  });

  it("uses the server-selected clinic timezone for calendar controls", () => {
    setClinicTimeZone("Asia/Kolkata");
    expect(today(new Date("2026-12-10T23:30:00Z"))).toBe("2026-12-11");
    setClinicTimeZone("America/New_York");
    expect(today(new Date("2026-12-10T02:00:00Z"))).toBe("2026-12-09");
    setClinicTimeZone("Asia/Kolkata");
  });

  it("retains one billing key when the user retries a failed sale form", async () => {
    let writes = 0;
    const medicine = { id: "fictional-batch", name: "Fictional cream", batch: "B1", expiry: "2099-12-31", stock: 5, price: 2.5, version: 0 };
    fetch.mockImplementation(async (url, options = {}) => {
      if (url.endsWith("/auth/me")) return response({ user: owner });
      if (url.endsWith("/auth/csrf")) return response({ csrfToken: "fictional-csrf" });
      if (url.endsWith("/bills") && options.method === "POST") {
        if (++writes === 1) throw new TypeError("Simulated lost response");
        return response({ bill: { id: "fictional-bill", medicine_name: medicine.name, quantity: 1, unit_price: 2.5, total: 2.5 } }, 201);
      }
      if (url.includes("/bills?")) return response({ bills: [], pagination: { total: 0, limit: 20 } });
      return response({ medicines: [medicine], pagination: { total: 1, limit: 100, pages: 1 } });
    });
    mount("/pharmacy");
    await findHeading("Pharmacy & billing");
    await waitFor(() => expect(screen.getByLabelText("Medicine batch").options.length).toBe(2));
    fireEvent.change(screen.getByLabelText("Medicine batch"), { target: { value: medicine.id } });
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Save bill & deduct stock" }));
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", expect.stringContaining("Cannot reach"));
    expect(writes).toBe(1);
    fireEvent.click(screen.getByRole("button", { name: "Save bill & deduct stock" }));
    expect(await screen.findByText("Bill saved and stock updated.")).toBeTruthy();
    const keys = fetch.mock.calls.filter(([url, options]) => url.endsWith("/bills") && options.method === "POST").map(([, options]) => options.headers["Idempotency-Key"]);
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
  });
  it("renders a successful AI summary and its clinician-review details", async () => {
    fetch.mockImplementation(async (url) =>
      response(
        url.endsWith("/auth/csrf")
          ? { csrfToken: "token" }
          : {
              summary: "Reported dryness for two weeks.",
              notableSymptoms: ["Dryness"],
              questionsForClinician: ["Any new skincare products?"],
              disclaimer: "AI-generated; clinician review required.",
            },
      ),
    );
    render(<Analysis />);
    fireEvent.change(screen.getByLabelText("Reported symptoms"), {
      target: { value: "Reported dryness for two weeks." },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Generate symptom summary" }),
    );
    expect(await screen.findByText("Any new skincare products?")).toBeTruthy();
    expect(
      screen.getByText("AI-generated; clinician review required."),
    ).toBeTruthy();
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({
      symptoms: "Reported dryness for two weeks.",
      relevantHistory: "",
    });
  });

  it("refreshes an expired CSRF token once and retries the rejected mutation", async () => {
    let csrfCalls = 0;
    let writes = 0;
    fetch.mockImplementation(async (url) => {
      if (url.endsWith("/auth/csrf"))
        return response({ csrfToken: `token-${++csrfCalls}` });
      return ++writes === 1
        ? response({ error: "A valid CSRF token is required." }, 403)
        : response({ saved: true });
    });
    expect(
      await api("/patients", { method: "POST", body: { name: "Test" } }),
    ).toEqual({ saved: true });
    expect(csrfCalls).toBe(2);
    expect(writes).toBe(2);
  });

  it("does not retry a denied role or duplicate a mutation after network failure", async () => {
    fetch
      .mockResolvedValueOnce(response({ csrfToken: "token" }))
      .mockResolvedValueOnce(response({ error: "Not allowed." }, 403));
    await expect(
      api("/patients", { method: "POST", body: {} }),
    ).rejects.toThrow("Not allowed.");
    expect(fetch).toHaveBeenCalledTimes(2);
    fetch.mockRejectedValueOnce(new TypeError("Network failure"));
    await expect(
      api("/patients", { method: "POST", body: {} }),
    ).rejects.toThrow("Cannot reach");
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("sends multipart uploads without overriding the browser boundary", async () => {
    fetch
      .mockResolvedValueOnce(response({ csrfToken: "token" }))
      .mockResolvedValueOnce(response({ document: { id: "id" } }));
    const body = new FormData();
    body.append(
      "file",
      new File(["%PDF-"], "test.pdf", { type: "application/pdf" }),
    );
    await api("/documents", { method: "POST", body });
    const config = fetch.mock.calls[1][1];
    expect(config.body).toBe(body);
    expect(config.headers["Content-Type"]).toBeUndefined();
  });

  it("disables a submitting form and preserves input after an API error", async () => {
    let reject;
    const submit = vi.fn(
      () =>
        new Promise((_resolve, fail) => {
          reject = fail;
        }),
    );
    render(
      <ActionForm onSubmit={submit}>
        <Field label="Patient name" name="name" />
      </ActionForm>,
    );
    fireEvent.change(screen.getByLabelText("Patient name"), {
      target: { value: "Fictional patient" },
    });
    fireEvent.submit(
      screen.getByRole("button", { name: "Save" }).closest("form"),
    );
    expect(
      screen.getByRole("button", { name: "Please wait…" }).closest("fieldset")
        .disabled,
    ).toBe(true);
    reject(new Error("Duplicate phone number."));
    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      "Duplicate phone number.",
    );
    expect(screen.getByLabelText("Patient name").value).toBe(
      "Fictional patient",
    );
  });
});
