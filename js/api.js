const TOKEN_KEY = "careflowToken";
const USER_KEY = "careflowUser";

function getToken() {
  return sessionStorage.getItem(TOKEN_KEY);
}

function getCurrentUser() {
  var raw = sessionStorage.getItem(USER_KEY);
  if (!raw) {
    return null;
  }
  try {
    return JSON.parse(raw);
  } catch (_error) {
    return null;
  }
}

function saveSession(token, user) {
  sessionStorage.setItem(TOKEN_KEY, token);
  sessionStorage.setItem(USER_KEY, JSON.stringify(user));
}

function clearSession() {
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(USER_KEY);
}

function logout() {
  clearSession();
  window.location.href = "index.html";
}

async function api(path, options) {
  var config = options || {};
  var headers = Object.assign({ "Content-Type": "application/json" }, config.headers || {});
  var token = getToken();

  if (token) {
    headers.Authorization = "Bearer " + token;
  }

  var response;
  try {
    response = await fetch(path, {
      method: config.method || "GET",
      headers: headers,
      body: config.body ? JSON.stringify(config.body) : undefined
    });
  } catch (_error) {
    throw new Error("Cannot reach the CareFlow server. Start it with npm start.");
  }

  var payload = {};
  try {
    payload = await response.json();
  } catch (_error) {
    payload = {};
  }

  if (response.status === 401) {
    clearSession();
    if (!window.location.pathname.endsWith("index.html") && window.location.pathname !== "/") {
      window.location.href = "index.html";
    }
    throw new Error(payload.error || "Please sign in again.");
  }

  if (!response.ok) {
    throw new Error(payload.error || "Request failed.");
  }

  return payload;
}

function requireAuth(allowedRoles) {
  var user = getCurrentUser();
  if (!getToken() || !user) {
    window.location.href = "index.html";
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
