var loginForm = document.getElementById("loginForm");
var emailInput = document.getElementById("email");
var passwordInput = document.getElementById("password");
var loginMessage = document.getElementById("loginMessage");

if (getCurrentUser()) {
  api("/api/auth/me")
    .then(function restoreCurrentUser(result) {
      saveSession(result.user);
      window.location.href = "dashboard.html";
    })
    .catch(function clearExpiredSession() {
      clearSession();
    });
}

loginForm.addEventListener("submit", async function validateLogin(event) {
  event.preventDefault();
  loginMessage.textContent = "";

  var email = emailInput.value.trim();
  var password = passwordInput.value;

  if (!email || !password) {
    loginMessage.textContent = "Please complete all fields.";
    return;
  }

  try {
    var result = await api("/api/auth/login", {
      method: "POST",
      body: { email: email, password: password }
    });
    saveSession(result.user);
    window.location.href = "dashboard.html";
  } catch (error) {
    loginMessage.textContent = error.message;
  }
});
