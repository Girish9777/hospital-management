var user = requireAuth(["owner", "receptionist", "doctor"]);
renderShell("appointments");

var appointmentForm = document.getElementById("appointmentForm");
var appointmentMessage = document.getElementById("appointmentMessage");
var appointmentTableBody = document.getElementById("appointmentTableBody");
var appointmentStatusFilter = document.getElementById("appointmentStatusFilter");
var canBook = user && (user.role === "owner" || user.role === "receptionist");
var editingAppointmentId = "";
var appointmentPage = 1;
var appointmentPageCount = 1;

if (!canBook) {
  document.getElementById("bookingPanel").classList.add("hidden");
}

async function loadOptions() {
  if (!canBook) return;

  var results = await Promise.all([api("/api/patients?limit=100"), api("/api/doctors")]);
  var patientSelect = document.getElementById("appointmentPatient");
  var doctorSelect = document.getElementById("appointmentDoctor");

  patientSelect.innerHTML = '<option value="">Select a patient</option>';
  results[0].patients.forEach(function addPatient(patient) {
    var option = document.createElement("option");
    option.value = patient.id;
    option.textContent = patient.name + " - " + patient.phone;
    patientSelect.appendChild(option);
  });

  doctorSelect.innerHTML = '<option value="">Select a doctor</option>';
  results[1].doctors.forEach(function addDoctor(doctor) {
    var option = document.createElement("option");
    option.value = doctor.id;
    option.textContent = doctor.name + " - " + (doctor.specialization || "General");
    doctorSelect.appendChild(option);
  });
}

function displayAppointments(appointments) {
  if (appointments.length === 0) {
    appointmentTableBody.innerHTML = emptyRow(6, "No appointments found.");
    return;
  }

  appointmentTableBody.innerHTML = appointments.map(function mapAppointment(item) {
    var actions = "";
    if (item.status === "booked" && canBook) {
      actions += '<button type="button" data-action="reschedule" data-id="' +
        escapeHtml(item.id) + '">Reschedule</button> ';
      actions += '<button type="button" class="secondary-button" data-action="cancel" data-id="' +
        escapeHtml(item.id) + '">Cancel</button> ';
    }
    if (item.status === "booked" && user && (user.role === "doctor" || user.role === "owner")) {
      actions += '<button type="button" class="edit-button" data-action="complete" data-id="' +
        escapeHtml(item.id) + '">Complete</button>';
    }

    return "<tr><td>" + escapeHtml(item.patientName) + "</td><td>" +
      escapeHtml(item.doctorName) + "</td><td>" +
      escapeHtml(item.date + " " + item.time) + "</td><td>" +
      escapeHtml(item.reason) + "</td><td>" + statusBadge(item.status) +
      '</td><td class="table-actions">' + (actions || "—") + "</td></tr>";
  }).join("");
}

async function loadAppointments() {
  try {
    var query = new URLSearchParams({
      page: String(appointmentPage),
      limit: "25"
    });
    if (appointmentStatusFilter.value) {
      query.set("status", appointmentStatusFilter.value);
    }
    var data = await api("/api/appointments?" + query.toString());
    appointmentPageCount = Math.max(1, data.pagination.pages);
    displayAppointments(data.appointments);
    document.getElementById("appointmentPageLabel").textContent =
      "Page " + appointmentPage + " of " + appointmentPageCount;
    document.getElementById("previousAppointments").disabled = appointmentPage <= 1;
    document.getElementById("nextAppointments").disabled = appointmentPage >= appointmentPageCount;
  } catch (error) {
    setMessage(appointmentMessage, error.message, true);
  }
}

function stopRescheduling() {
  editingAppointmentId = "";
  appointmentForm.reset();
  document.getElementById("bookingPatientGroup").classList.remove("hidden");
  document.getElementById("bookingDoctorGroup").classList.remove("hidden");
  document.getElementById("appointmentFormTitle").textContent = "Book an appointment";
  document.getElementById("appointmentSubmitButton").textContent = "Book appointment";
  document.getElementById("cancelRescheduleButton").classList.add("hidden");
}

async function beginRescheduling(appointmentId) {
  try {
    var result = await api("/api/appointments/" + encodeURIComponent(appointmentId));
    var appointment = result.appointment;
    editingAppointmentId = appointmentId;
    document.getElementById("appointmentDate").value = appointment.date;
    document.getElementById("appointmentTime").value = appointment.time;
    document.getElementById("appointmentReason").value = appointment.reason;
    document.getElementById("bookingPatientGroup").classList.add("hidden");
    document.getElementById("bookingDoctorGroup").classList.add("hidden");
    document.getElementById("appointmentFormTitle").textContent = "Reschedule appointment";
    document.getElementById("appointmentSubmitButton").textContent = "Save new schedule";
    document.getElementById("cancelRescheduleButton").classList.remove("hidden");
    document.getElementById("bookingPanel").scrollIntoView({ behavior: "smooth" });
  } catch (error) {
    setMessage(appointmentMessage, error.message, true);
  }
}

appointmentForm.addEventListener("submit", async function saveAppointment(event) {
  event.preventDefault();
  var body = {
    date: document.getElementById("appointmentDate").value,
    time: document.getElementById("appointmentTime").value,
    reason: document.getElementById("appointmentReason").value.trim()
  };
  if (!editingAppointmentId) {
    body.patientId = document.getElementById("appointmentPatient").value;
    body.doctorId = document.getElementById("appointmentDoctor").value;
  }

  try {
    if (editingAppointmentId) {
      await api("/api/appointments/" + encodeURIComponent(editingAppointmentId), {
        method: "PATCH",
        body: body
      });
      setMessage(appointmentMessage, "Appointment rescheduled.", false);
      stopRescheduling();
    } else {
      await api("/api/appointments", { method: "POST", body: body });
      appointmentForm.reset();
      setMessage(appointmentMessage, "Appointment booked.", false);
    }
    await loadAppointments();
  } catch (error) {
    setMessage(appointmentMessage, error.message, true);
  }
});

document.getElementById("cancelRescheduleButton").addEventListener("click", stopRescheduling);
appointmentStatusFilter.addEventListener("change", function filterAppointments() {
  appointmentPage = 1;
  loadAppointments();
});
document.getElementById("previousAppointments").addEventListener("click", function previousPage() {
  if (appointmentPage > 1) {
    appointmentPage -= 1;
    loadAppointments();
  }
});
document.getElementById("nextAppointments").addEventListener("click", function nextPage() {
  if (appointmentPage < appointmentPageCount) {
    appointmentPage += 1;
    loadAppointments();
  }
});

appointmentTableBody.addEventListener("click", async function onAction(event) {
  var action = event.target.getAttribute("data-action");
  var appointmentId = event.target.getAttribute("data-id");
  if (!action || !appointmentId) return;
  if (action === "reschedule") {
    await beginRescheduling(appointmentId);
    return;
  }
  if (action === "cancel" && !window.confirm("Cancel this appointment?")) return;

  try {
    var status = action === "cancel" ? "cancelled" : "completed";
    await api("/api/appointments/" + encodeURIComponent(appointmentId), {
      method: "PATCH",
      body: { status: status }
    });
    setMessage(appointmentMessage, "Appointment " + status + ".", false);
    await loadAppointments();
  } catch (error) {
    setMessage(appointmentMessage, error.message, true);
  }
});

if (user) {
  loadOptions().catch(function showOptionsError(error) {
    setMessage(appointmentMessage, error.message, true);
  });
  loadAppointments();
}
