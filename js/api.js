const USER_KEY = "careflowUser";
var csrfToken = "";

function getCurrentUser() {
  var raw = sessionStorage.getItem(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch (_error) {
    sessionStorage.removeItem(USER_KEY);
    return null;
  }
}

function saveSession(user) {
  sessionStorage.setItem(USER_KEY, JSON.stringify(user));
}

function clearSession() {
  sessionStorage.removeItem(USER_KEY);
}

function redirectToLogin() {
  if (!window.location.pathname.endsWith("index.html") && window.location.pathname !== "/") {
    window.location.href = "index.html";
  }
}

async function loadCsrfToken() {
  if (csrfToken) return csrfToken;
  if (window.location.protocol === "file:") {
    throw new Error(
      "CareFlow was opened as a local file. Start the server and open http://localhost:3000 (or your configured server URL)."
    );
  }

  var csrfUrl = new URL("/api/auth/csrf", window.location.href);
  var response;
  try {
    response = await fetch(csrfUrl, {
      method: "GET",
      credentials: "include",
      headers: { Accept: "application/json" }
    });
  } catch (_error) {
    throw new Error(
      "Cannot reach the CareFlow API at " + csrfUrl.href +
      ". Start the server with npm start and open CareFlow from that server."
    );
  }

  var payload = {};
  try {
    payload = await response.json();
  } catch (_error) {
    payload = {};
  }
  if (!response.ok || typeof payload.csrfToken !== "string") {
    throw new Error(
      payload.error ||
      "Could not initialize a secure session (HTTP " + response.status + ") from " + csrfUrl.href + "."
    );
  }
  csrfToken = payload.csrfToken;
  return csrfToken;
}

async function api(path, options) {
  var config = options || {};
  var method = config.method || "GET";
  var headers = Object.assign({ Accept: "application/json" }, config.headers || {});
  var body;

  if (config.body !== undefined) {
    if (typeof FormData !== "undefined" && config.body instanceof FormData) {
      body = config.body;
    } else {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(config.body);
    }
  }

  if (!["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase())) {
    headers["X-CSRF-Token"] = await loadCsrfToken();
  }

  var response;
  try {
    response = await fetch(new URL(path, window.location.href), {
      method: method,
      headers: headers,
      body: body,
      credentials: "include"
    });
  } catch (_error) {
    var requestUrl = new URL(path, window.location.href);
    throw new Error(
      "Cannot reach the CareFlow API at " + requestUrl.href +
      ". Start the server with npm start and open CareFlow from that server."
    );
  }

  var payload = {};
  try {
    payload = await response.json();
  } catch (_error) {
    payload = {};
  }

  if (response.status === 401) {
    clearSession();
    redirectToLogin();
  }

  if (!response.ok) {
    var error = new Error(payload.error || "Request failed.");
    error.status = response.status;
    throw error;
  }

  return payload;
}

async function apiUpload(path, formData, onProgress) {
  var token = await loadCsrfToken();
  return new Promise(function uploadRequest(resolve, reject) {
    var request = new XMLHttpRequest();
    request.open("POST", path);
    request.withCredentials = true;
    request.setRequestHeader("Accept", "application/json");
    request.setRequestHeader("X-CSRF-Token", token);
    request.upload.addEventListener("progress", function trackProgress(event) {
      if (event.lengthComputable && typeof onProgress === "function") {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    });
    request.addEventListener("load", function parseResponse() {
      var payload = {};
      try {
        payload = JSON.parse(request.responseText);
      } catch (_error) {
        payload = {};
      }
      if (request.status === 401) {
        clearSession();
        redirectToLogin();
      }
      if (request.status < 200 || request.status >= 300) {
        var error = new Error(payload.error || "File upload failed.");
        error.status = request.status;
        reject(error);
        return;
      }
      resolve(payload);
    });
    request.addEventListener("error", function onNetworkError() {
      reject(new Error("Cannot reach the CareFlow server. Start it with npm start."));
    });
    request.send(formData);
  });
}

async function logout() {
  try {
    await api("/api/auth/logout", { method: "POST" });
    clearSession();
    window.location.href = "index.html";
  } catch (error) {
    if (error.status === 401) return;
    var message = document.getElementById("logoutMessage");
    if (message) {
      message.textContent = error.message + " You are still signed in; try again when the server is available.";
      message.classList.add("error");
    }
  }
}

function requireAuth(allowedRoles) {
  var user = getCurrentUser();
  if (!user || !user.id) {
    redirectToLogin();
    return null;
  }
  if (allowedRoles && allowedRoles.indexOf(user.role) === -1) {
    window.location.href = "dashboard.html";
    return null;
  }
  return user;
}

function canAccess(roles) {
  var user = getCurrentUser();
  return user && roles.indexOf(user.role) !== -1;
}
