var user = requireAuth(["owner", "receptionist", "doctor"]);
renderShell("appointments");

var appointmentForm = document.getElementById("appointmentForm");
var appointmentMessage = document.getElementById("appointmentMessage");
var appointmentTableBody = document.getElementById("appointmentTableBody");
var canBook = user && (user.role === "owner" || user.role === "receptionist");

if (!canBook) {
  document.getElementById("bookingPanel").classList.add("hidden");
}

async function loadOptions() {
  if (!canBook) {
    return;
  }
  var patients = await api("/api/patients");
  var doctors = await api("/api/doctors");
  var patientSelect = document.getElementById("appointmentPatient");
  var doctorSelect = document.getElementById("appointmentDoctor");

  patientSelect.innerHTML = '<option value="">Select a patient</option>';
  patients.patients.forEach(function addPatient(patient) {
    var option = document.createElement("option");
    option.value = patient.id;
    option.textContent = patient.name + " - " + patient.phone;
    patientSelect.appendChild(option);
  });

  doctorSelect.innerHTML = '<option value="">Select a doctor</option>';
  doctors.doctors.forEach(function addDoctor(doctor) {
    var option = document.createElement("option");
    option.value = doctor.id;
    option.textContent = doctor.name + " - " + doctor.specialization;
    doctorSelect.appendChild(option);
  });
}

function displayAppointments(appointments) {
  if (appointments.length === 0) {
    appointmentTableBody.innerHTML = emptyRow(6, "No appointments found.");
    return;
  }

  appointmentTableBody.innerHTML = appointments
    .map(function mapAppointment(item) {
      var actions = "";
      if (item.status === "booked" && canBook) {
        actions +=
          '<button type="button" data-action="cancel" data-id="' + item.id + '">Cancel</button>';
      }
      if (item.status === "booked" && (user.role === "doctor" || user.role === "owner")) {
        actions +=
          '<button type="button" class="edit-button" data-action="complete" data-id="' +
          item.id +
          '">Complete</button>';
      }
      return (
        "<tr><td>" +
        escapeHtml(item.patientName) +
        "</td><td>" +
        escapeHtml(item.doctorName) +
        "</td><td>" +
        escapeHtml(item.date + " " + item.time) +
        "</td><td>" +
        escapeHtml(item.reason) +
        "</td><td>" +
        statusBadge(item.status) +
        '</td><td class="table-actions">' +
        (actions || "—") +
        "</td></tr>"
      );
    })
    .join("");
}

async function loadAppointments() {
  try {
    var data = await api("/api/appointments");
    displayAppointments(data.appointments);
  } catch (error) {
    setMessage(appointmentMessage, error.message, true);
  }
}

if (appointmentForm) {
  appointmentForm.addEventListener("submit", async function bookAppointment(event) {
    event.preventDefault();
    try {
      await api("/api/appointments", {
        method: "POST",
        body: {
          patientId: Number(document.getElementById("appointmentPatient").value),
          doctorId: Number(document.getElementById("appointmentDoctor").value),
          date: document.getElementById("appointmentDate").value,
          time: document.getElementById("appointmentTime").value,
          reason: document.getElementById("appointmentReason").value.trim()
        }
      });
      appointmentForm.reset();
      setMessage(appointmentMessage, "Appointment booked.", false);
      loadAppointments();
    } catch (error) {
      setMessage(appointmentMessage, error.message, true);
    }
  });
}

appointmentTableBody.addEventListener("click", async function onAction(event) {
  var action = event.target.getAttribute("data-action");
  var id = event.target.getAttribute("data-id");
  if (!action || !id) {
    return;
  }

  var status = action === "cancel" ? "cancelled" : "completed";
  try {
    await api("/api/appointments/" + id, { method: "PATCH", body: { status: status } });
    setMessage(appointmentMessage, "Appointment " + status + ".", false);
    loadAppointments();
  } catch (error) {
    setMessage(appointmentMessage, error.message, true);
  }
});

if (user) {
  loadOptions().catch(function onError(error) {
    setMessage(appointmentMessage, error.message, true);
  });
  loadAppointments();
}
