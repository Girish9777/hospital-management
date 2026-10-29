var user = requireAuth(["owner", "doctor", "chemist"]);
renderShell("clinic");

var canConsult = user && (user.role === "owner" || user.role === "doctor");
var canPharmacy = user && (user.role === "owner" || user.role === "chemist");

if (!canConsult) {
  document.getElementById("consultation").classList.add("hidden");
  document.getElementById("navConsultation").classList.add("hidden");
}
if (!canPharmacy) {
  document.getElementById("inventory").classList.add("hidden");
  document.getElementById("billing").classList.add("hidden");
  document.getElementById("navInventory").classList.add("hidden");
  document.getElementById("navBilling").classList.add("hidden");
}

var appointments = [];
var patients = [];
var medicines = [];

async function loadConsultationData() {
  if (!canConsult) {
    return;
  }
  var appointmentData = await api("/api/appointments?status=booked");
  appointments = appointmentData.appointments;
  var patientData = await api("/api/patients");
  patients = patientData.patients;

  var select = document.getElementById("consultationAppointment");
  select.innerHTML = '<option value="">Select an appointment</option>';
  appointments.forEach(function addAppointment(item) {
    var option = document.createElement("option");
    option.value = item.id;
    option.textContent = item.patientName + " - " + item.doctorName + " - " + item.date;
    select.appendChild(option);
  });

  var consults = await api("/api/consultations");
  var body = document.getElementById("consultationTableBody");
  if (consults.consultations.length === 0) {
    body.innerHTML = emptyRow(5, "No consultations saved yet.");
  } else {
    body.innerHTML = consults.consultations
      .map(function mapConsult(item) {
        return (
          "<tr><td>" +
          escapeHtml(item.patientName) +
          "</td><td>" +
          escapeHtml(item.doctorName) +
          "</td><td>" +
          escapeHtml(item.diagnosis) +
          "</td><td>" +
          escapeHtml(item.prescription) +
          "</td><td>" +
          escapeHtml(item.followUpDate) +
          "</td></tr>"
        );
      })
      .join("");
  }
}

function findPatient(patientId) {
  return patients.find(function match(item) {
    return String(item.id) === String(patientId);
  });
}

function findAppointment(appointmentId) {
  return appointments.find(function match(item) {
    return String(item.id) === String(appointmentId);
  });
}

document.getElementById("consultationAppointment").addEventListener("change", function showSelectedPatient() {
  var appointment = findAppointment(this.value);
  var box = document.getElementById("consultationPatientDetails");
  if (!appointment) {
    box.classList.add("hidden");
    return;
  }
  var patient = findPatient(appointment.patientId);
  if (!patient) {
    setMessage(document.getElementById("consultationMessage"), "Patient details could not be found.", true);
    box.classList.add("hidden");
    return;
  }
  document.getElementById("detailName").textContent = patient.name;
  document.getElementById("detailAge").textContent = patient.age;
  document.getElementById("detailGender").textContent = patient.gender;
  document.getElementById("detailBloodGroup").textContent = patient.blood_group;
  document.getElementById("detailAllergies").textContent = patient.allergies;
  document.getElementById("detailMedicalHistory").textContent = patient.medical_history;
  box.classList.remove("hidden");
});

document.getElementById("consultationForm").addEventListener("submit", async function saveConsultation(event) {
  event.preventDefault();
  try {
    await api("/api/consultations", {
      method: "POST",
      body: {
        appointmentId: document.getElementById("consultationAppointment").value,
        diagnosis: document.getElementById("consultationDiagnosis").value.trim(),
        prescription: document.getElementById("consultationPrescription").value.trim(),
        followUpDate: document.getElementById("consultationFollowUp").value
      }
    });
    document.getElementById("consultationForm").reset();
    document.getElementById("consultationPatientDetails").classList.add("hidden");
    setMessage(document.getElementById("consultationMessage"), "Consultation saved.", false);
    loadConsultationData();
  } catch (error) {
    setMessage(document.getElementById("consultationMessage"), error.message, true);
  }
});

document.getElementById("aiButton").addEventListener("click", async function generateAi() {
  var resultBox = document.getElementById("aiResult");
  resultBox.classList.add("hidden");
  try {
    var result = await api("/api/ai/symptom-summary", {
      method: "POST",
      body: {
        symptoms: document.getElementById("aiSymptoms").value.trim(),
        relevantHistory: document.getElementById("aiHistory").value.trim()
      }
    });
    resultBox.classList.remove("hidden");
    resultBox.innerHTML =
      "<p><strong>AI-generated — clinician review required</strong></p>" +
      "<p>" + escapeHtml(result.summary) + "</p>" +
      "<p class='muted'>" + escapeHtml(result.disclaimer) + "</p>";
    setMessage(document.getElementById("aiMessage"), "Summary generated.", false);
  } catch (error) {
    setMessage(document.getElementById("aiMessage"), error.message, true);
  }
});

function displayMedicines() {
  var body = document.getElementById("medicineTableBody");
  var select = document.getElementById("billMedicineSelect");
  var updateSelect = document.getElementById("inventoryUpdateMedicine");
  if (medicines.length === 0) {
    body.innerHTML = emptyRow(6, "No medicines found.");
  } else {
    body.innerHTML = medicines
      .map(function mapMedicine(item) {
        return (
          "<tr><td>" +
          escapeHtml(item.name) +
          "</td><td>" +
          escapeHtml(item.batch) +
          "</td><td>" +
          escapeHtml(item.expiry) +
          "</td><td>" +
          escapeHtml(item.stock) +
          "</td><td>Rs. " +
          Number(item.price).toFixed(2) +
          "</td><td>" +
          statusBadge(item.status) +
          "</td></tr>"
        );
      })
      .join("");
  }

  select.innerHTML = '<option value="">Select from inventory</option>';
  updateSelect.innerHTML = '<option value="">Select a batch</option>';
  medicines.forEach(function addMedicine(item) {
    var option = document.createElement("option");
    option.value = item.id;
    option.textContent = item.name + " / " + item.batch + " (" + item.stock + " left)";
    select.appendChild(option);

    var updateOption = document.createElement("option");
    updateOption.value = item.id;
    updateOption.textContent = item.name + " / " + item.batch;
    updateSelect.appendChild(updateOption);
  });
}

async function loadMedicines() {
  if (!canPharmacy) {
    return;
  }
  var data = await api("/api/medicines");
  medicines = data.medicines;
  displayMedicines();
}

async function loadBills() {
  if (!canPharmacy) {
    return;
  }
  var data = await api("/api/bills");
  var body = document.getElementById("billsTableBody");
  if (data.bills.length === 0) {
    body.innerHTML = emptyRow(4, "No bills yet.");
    return;
  }
  body.innerHTML = data.bills
    .map(function mapBill(item) {
      return (
        "<tr><td>" +
        escapeHtml(item.medicine_name) +
        "</td><td>" +
        escapeHtml(item.quantity) +
        "</td><td>Rs. " +
        Number(item.total).toFixed(2) +
        "</td><td>" +
        escapeHtml(item.created_at) +
        "</td></tr>"
      );
    })
    .join("");
}

document.getElementById("medicineForm").addEventListener("submit", async function addMedicine(event) {
  event.preventDefault();
  try {
    await api("/api/medicines", {
      method: "POST",
      body: {
        name: document.getElementById("medicineName").value.trim(),
        batch: document.getElementById("medicineBatch").value.trim(),
        expiry: document.getElementById("medicineExpiry").value,
        stock: Number(document.getElementById("medicineStock").value),
        price: Number(document.getElementById("medicinePrice").value)
      }
    });
    document.getElementById("medicineForm").reset();
    setMessage(document.getElementById("medicineMessage"), "Medicine batch added.", false);
    await loadMedicines();
  } catch (error) {
    setMessage(document.getElementById("medicineMessage"), error.message, true);
  }
});

document.getElementById("inventoryUpdateMedicine").addEventListener("change", function chooseMedicine() {
  var selectedMedicineId = this.value;
  var medicine = medicines.find(function findMedicine(item) {
    return String(item.id) === String(selectedMedicineId);
  });
  if (!medicine) return;

  document.getElementById("inventoryUpdateStock").value = medicine.stock;
  document.getElementById("inventoryUpdatePrice").value = medicine.price;
  document.getElementById("inventoryLowStockThreshold").value = medicine.lowStockThreshold;
});

document.getElementById("inventoryUpdateForm").addEventListener("submit", async function updateInventory(event) {
  event.preventDefault();
  var medicineId = document.getElementById("inventoryUpdateMedicine").value;
  try {
    await api("/api/medicines/" + encodeURIComponent(medicineId), {
      method: "PUT",
      body: {
        stock: Number(document.getElementById("inventoryUpdateStock").value),
        price: Number(document.getElementById("inventoryUpdatePrice").value),
        lowStockThreshold: Number(document.getElementById("inventoryLowStockThreshold").value)
      }
    });
    setMessage(document.getElementById("inventoryUpdateMessage"), "Inventory updated.", false);
    await loadMedicines();
  } catch (error) {
    setMessage(document.getElementById("inventoryUpdateMessage"), error.message, true);
  }
});

document.getElementById("billingForm").addEventListener("submit", async function createBill(event) {
  event.preventDefault();
  try {
    var result = await api("/api/bills", {
      method: "POST",
      body: {
        medicineId: document.getElementById("billMedicineSelect").value,
        quantity: Number(document.getElementById("billQuantity").value)
      }
    });
    document.getElementById("billDisplayMedicine").textContent = result.bill.medicine_name;
    document.getElementById("billDisplayQuantity").textContent = result.bill.quantity;
    document.getElementById("billDisplayPrice").textContent = "Rs. " + Number(result.bill.unit_price).toFixed(2);
    document.getElementById("billDisplayTotal").textContent = "Rs. " + Number(result.bill.total).toFixed(2);
    document.getElementById("simpleBill").classList.remove("hidden");
    setMessage(document.getElementById("billingMessage"), "Bill saved and stock updated.", false);
    await loadMedicines();
    await loadBills();
  } catch (error) {
    setMessage(document.getElementById("billingMessage"), error.message, true);
  }
});

async function start() {
  try {
    await loadConsultationData();
    await loadMedicines();
    await loadBills();
  } catch (error) {
    setMessage(document.getElementById("consultationMessage"), error.message, true);
  }
}

if (user) {
  start();
}
