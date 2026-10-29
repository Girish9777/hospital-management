function renderShell(activePage) {
  var user = getCurrentUser();
  if (!user) {
    return;
  }

  var links = [
    { href: "dashboard.html", id: "dashboard", label: "Dashboard", roles: ["owner", "doctor", "receptionist", "chemist"] },
    { href: "staff.html", id: "staff", label: "Staff", roles: ["owner"] },
    { href: "patients.html", id: "patients", label: "Patients", roles: ["owner", "receptionist", "doctor"] },
    { href: "appointments.html", id: "appointments", label: "Appointments", roles: ["owner", "receptionist", "doctor"] },
    { href: "clinic.html", id: "clinic", label: "Clinic", roles: ["owner", "doctor", "chemist"] }
  ];

  var navHtml = "";
  for (var index = 0; index < links.length; index++) {
    if (links[index].roles.indexOf(user.role) === -1) {
      continue;
    }
    var active = links[index].id === activePage ? " active" : "";
    navHtml += '<a class="nav-link' + active + '" href="' + links[index].href + '">' + links[index].label + "</a>";
  }

  var shell = document.createElement("div");
  shell.className = "app-shell";
  shell.innerHTML =
    '<aside class="sidebar" aria-label="Primary">' +
      '<div class="brand">' +
        '<span class="brand-mark">CF</span>' +
        "<div><strong>CareFlow</strong><p>Clinic operations</p></div>" +
      "</div>" +
      '<nav class="sidebar-nav">' + navHtml + "</nav>" +
      '<div class="sidebar-user">' +
        '<p class="user-name">' + escapeHtml(user.displayName) + "</p>" +
        '<p class="user-role">' + escapeHtml(user.role) + "</p>" +
        '<p id="logoutMessage" class="service-message" aria-live="polite"></p>' +
        '<button type="button" class="ghost-button" id="logoutButton">Sign out</button>' +
      "</div>" +
    "</aside>" +
    '<div class="app-body">' +
      '<header class="topbar">' +
        "<p>Signed in as <strong>" + escapeHtml(user.displayName) + "</strong></p>" +
        '<button type="button" class="menu-toggle" id="menuToggle" aria-label="Open menu">Menu</button>' +
      "</header>" +
      '<div class="app-content" id="appContent"></div>' +
    "</div>";

  var main = document.querySelector("main.app-page");
  document.body.classList.add("has-shell");
  document.body.insertBefore(shell, document.body.firstChild);
  if (main) {
    shell.querySelector("#appContent").appendChild(main);
  }

  document.getElementById("logoutButton").addEventListener("click", logout);
  document.getElementById("menuToggle").addEventListener("click", function toggleMenu() {
    document.body.classList.toggle("sidebar-open");
  });
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function setMessage(element, message, isError) {
  if (!element) {
    return;
  }
  element.textContent = message;
  element.classList.remove("error", "success");
  if (message) {
    element.classList.add(isError ? "error" : "success");
  }
}

function statusBadge(status) {
  var className = "badge";
  if (status === "booked" || status === "In stock") {
    className += " badge-ok";
  } else if (status === "completed" || status === "Expiring soon") {
    className += " badge-warn";
  } else {
    className += " badge-alert";
  }
  return '<span class="' + className + '">' + escapeHtml(status) + "</span>";
}

function emptyRow(columns, text) {
  return (
    '<tr><td class="empty-table-message" colspan="' +
    columns +
    '">' +
    escapeHtml(text) +
    "</td></tr>"
  );
}
