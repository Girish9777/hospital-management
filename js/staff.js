requireAuth(["owner"]);
renderShell("staff");

var staffForm = document.getElementById("staffForm");
var staffMessage = document.getElementById("staffMessage");
var staffTableBody = document.getElementById("staffTableBody");

async function loadStaff() {
  try {
    var result = await api("/api/users");
    if (result.users.length === 0) {
      staffTableBody.innerHTML = emptyRow(5, "No staff accounts found.");
      return;
    }
    staffTableBody.innerHTML = result.users.map(function renderUser(user) {
      var action = user.isActive
        ? '<button type="button" class="secondary-button" data-user-id="' + escapeHtml(user.id) + '" data-active="false">Deactivate</button>'
        : '<button type="button" class="edit-button" data-user-id="' + escapeHtml(user.id) + '" data-active="true">Reactivate</button>';
      return "<tr><td>" + escapeHtml(user.displayName) + "</td><td>" + escapeHtml(user.email) +
        "</td><td>" + escapeHtml(user.role) + "</td><td>" + (user.isActive ? "Active" : "Inactive") +
        '</td><td class="table-actions">' + action + "</td></tr>";
    }).join("");
  } catch (error) {
    setMessage(staffMessage, error.message, true);
  }
}

staffForm.addEventListener("submit", async function createStaff(event) {
  event.preventDefault();
  var role = document.getElementById("staffRole").value;
  try {
    await api("/api/users/register", {
      method: "POST",
      body: {
        email: document.getElementById("staffEmail").value.trim(),
        password: document.getElementById("staffPassword").value,
        displayName: document.getElementById("staffName").value.trim(),
        role: role,
        specialization: role === "doctor"
          ? document.getElementById("staffSpecialization").value.trim()
          : undefined
      }
    });
    staffForm.reset();
    setMessage(staffMessage, "Staff account created.", false);
    await loadStaff();
  } catch (error) {
    setMessage(staffMessage, error.message, true);
  }
});

staffTableBody.addEventListener("click", async function changeAccess(event) {
  var userId = event.target.getAttribute("data-user-id");
  var activeValue = event.target.getAttribute("data-active");
  if (!userId || activeValue === null) return;
  if (activeValue === "false" && !window.confirm("Deactivate this staff account?")) return;
  try {
    await api("/api/users/" + encodeURIComponent(userId) + "/status", {
      method: "PATCH",
      body: { isActive: activeValue === "true" }
    });
    setMessage(staffMessage, "Account access updated.", false);
    await loadStaff();
  } catch (error) {
    setMessage(staffMessage, error.message, true);
  }
});

loadStaff();
