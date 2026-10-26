requireAuth(["owner", "doctor", "receptionist", "chemist"]);
renderShell("dashboard");

async function loadDashboard() {
  try {
    var data = await api("/api/dashboard/stats");
    document.getElementById("totalPatients").textContent = data.patients;
    document.getElementById("todayAppointments").textContent = data.todayAppointments;
    document.getElementById("totalDoctors").textContent = data.doctors;
    document.getElementById("totalMedicines").textContent = data.medicines;
    document.getElementById("lowStock").textContent = data.lowStock;
    document.getElementById("expired").textContent = data.expired;
    document.getElementById("revenue").textContent = "Rs. " + Number(data.revenue).toFixed(2);
    document.getElementById("totalAppointments").textContent = data.appointments;

    var upcomingBody = document.getElementById("upcomingBody");
    if (data.upcoming.length === 0) {
      upcomingBody.innerHTML = emptyRow(4, "No booked appointments yet.");
    } else {
      upcomingBody.innerHTML = data.upcoming
        .map(function mapUpcoming(row) {
          return (
            "<tr><td>" +
            escapeHtml(row.patient_name) +
            "</td><td>" +
            escapeHtml(row.doctor_name) +
            "</td><td>" +
            escapeHtml(row.date + " " + row.time) +
            "</td><td>" +
            statusBadge(row.status) +
            "</td></tr>"
          );
        })
        .join("");
    }

    var recentBody = document.getElementById("recentPatientsBody");
    if (data.recentPatients.length === 0) {
      recentBody.innerHTML = emptyRow(3, "No patients registered yet.");
    } else {
      recentBody.innerHTML = data.recentPatients
        .map(function mapPatient(row) {
          return (
            "<tr><td>" +
            escapeHtml(row.name) +
            "</td><td>" +
            escapeHtml(row.phone) +
            "</td><td>" +
            escapeHtml(row.age) +
            "</td></tr>"
          );
        })
        .join("");
    }
  } catch (error) {
    setMessage(document.getElementById("dashboardMessage"), error.message, true);
  }
}

loadDashboard();
