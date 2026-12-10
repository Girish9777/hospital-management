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
import { ActionForm, Field } from "../frontend/src/components/ui";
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
