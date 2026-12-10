export const API_BASE = (import.meta.env.VITE_API_BASE_URL || "/api").replace(
  /\/$/,
  "",
);
let csrfRequest;

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export function apiUrl(path) {
  return `${API_BASE}${path}`;
}

async function readResponse(response) {
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401)
      window.dispatchEvent(new Event("careflow:unauthorized"));
    throw new ApiError(
      payload?.error ||
        `Request failed (HTTP ${response.status}). Please try again.`,
      response.status,
    );
  }
  if (payload === null)
    throw new ApiError(
      "The server returned an unexpected response. Check the API configuration.",
      response.status,
    );
  return payload;
}

async function csrf() {
  // Share the handshake so concurrent forms do not overwrite each other's CSRF cookie.
  if (!csrfRequest) {
    csrfRequest = fetch(apiUrl("/auth/csrf"), {
      credentials: "include",
      cache: "no-store",
    })
      .then(readResponse)
      .then((payload) => {
        if (!payload.csrfToken)
          throw new Error("Could not initialize a secure session.");
        return payload.csrfToken;
      })
      .catch((error) => {
        csrfRequest = undefined;
        throw error;
      });
  }
  return csrfRequest;
}

export function resetCsrf() {
  csrfRequest = undefined;
}

export async function api(
  path,
  { method = "GET", body, signal, idempotencyKey } = {},
  retry = true,
) {
  const headers = { Accept: "application/json" };
  if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
  const mutation = !["GET", "HEAD", "OPTIONS"].includes(method);
  try {
    if (mutation) headers["X-CSRF-Token"] = await csrf();
    const multipart = body instanceof FormData;
    if (body !== undefined && !multipart)
      headers["Content-Type"] = "application/json";
    const response = await fetch(apiUrl(path), {
      method,
      headers,
      credentials: "include",
      cache: "no-store",
      signal,
      body:
        body === undefined
          ? undefined
          : multipart
            ? body
            : JSON.stringify(body),
    });
    // Retry only a rejected CSRF check: middleware rejected the request before any mutation.
    if (mutation && retry && response.status === 403) {
      const payload = await response
        .clone()
        .json()
        .catch(() => ({}));
      if (payload.error === "A valid CSRF token is required.") {
        resetCsrf();
        return api(path, { method, body, signal, idempotencyKey }, false);
      }
    }
    return await readResponse(response);
  } catch (error) {
    if (error.name === "AbortError" || error instanceof ApiError) throw error;
    throw new Error(
      "Cannot reach the clinic API. Check your connection and that the backend is running.",
      { cause: error },
    );
  }
}

export async function allPages(path, key, signal) {
  const items = [];
  let page = 1;
  let totalPages;
  do {
    const result = await api(
      `${path}${path.includes("?") ? "&" : "?"}limit=100&page=${page}`,
      { signal },
    );
    items.push(...result[key]);
    totalPages =
      result.pagination?.pages ??
      Math.ceil((result.pagination?.total || 0) / 100);
    page += 1;
  } while (page <= totalPages);
  return items;
}

export async function downloadDocument(id) {
  let response;
  try {
    response = await fetch(apiUrl(`/documents/${id}/download`), {
      credentials: "include",
      cache: "no-store",
    });
  } catch {
    throw new Error("Cannot reach the clinic API. Please try again.");
  }
  if (!response.ok) await readResponse(response);
  return response.blob();
}
