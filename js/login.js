var loginForm = document.getElementById("loginForm");
var roleInput = document.getElementById("role");
var usernameInput = document.getElementById("username");
var passwordInput = document.getElementById("password");
var loginMessage = document.getElementById("loginMessage");

if (getToken()) {
  window.location.href = "dashboard.html";
}

loginForm.addEventListener("submit", async function validateLogin(event) {
  event.preventDefault();
  loginMessage.textContent = "";

  var selectedRole = roleInput.value;
  var username = usernameInput.value.trim();
  var password = passwordInput.value;

  if (!selectedRole || !username || !password) {
    loginMessage.textContent = "Please complete all fields.";
    return;
  }

  try {
    var result = await api("/api/auth/login", {
      method: "POST",
      body: { username: username, password: password, role: selectedRole }
    });
    saveSession(result.token, result.user);
    window.location.href = "dashboard.html";
  } catch (error) {
    loginMessage.textContent = error.message;
  }
});
