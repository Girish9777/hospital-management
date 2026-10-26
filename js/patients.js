var user = requireAuth(["owner", "receptionist"]);
renderShell("patients");

var editingPatientId = 0;
var patientForm = document.getElementById("patientForm");
var patientMessage = document.getElementById("patientMessage");
var patientTableBody = document.getElementById("patientTableBody");
var patientSearch = document.getElementById("patientSearch");
var formTitle = document.getElementById("formTitle");
var savePatientButton = document.getElementById("savePatientButton");
var cancelEditButton = document.getElementById("cancelEditButton");

function clearPatientForm() {
  patientForm.reset();
  editingPatientId = 0;
  formTitle.textContent = "Add new patient";
  savePatientButton.textContent = "Add patient";
  cancelEditButton.classList.add("hidden");
}

function displayPatients(patientList) {
  if (patientList.length === 0) {
    patientTableBody.innerHTML = emptyRow(8, "No patients found.");
    return;
  }

  patientTableBody.innerHTML = patientList
    .map(function mapPatient(patient) {
      return (
        "<tr>" +
        "<td>" + escapeHtml(patient.name) + "</td>" +
        "<td>" + escapeHtml(patient.age) + "</td>" +
        "<td>" + escapeHtml(patient.gender) + "</td>" +
        "<td>" + escapeHtml(patient.phone) + "</td>" +
        "<td>" + escapeHtml(patient.blood_group) + "</td>" +
        "<td>" + escapeHtml(patient.allergies) + "</td>" +
        "<td>" + escapeHtml(patient.medical_history) + "</td>" +
        '<td class="table-actions">' +
        '<button type="button" class="edit-button" data-edit="' + patient.id + '">Edit</button>' +
        "</td></tr>"
      );
    })
    .join("");
}

async function loadPatients() {
  try {
    var data = await api("/api/patients?q=" + encodeURIComponent(patientSearch.value.trim()));
    displayPatients(data.patients);
  } catch (error) {
    setMessage(patientMessage, error.message, true);
  }
}

patientForm.addEventListener("submit", async function savePatient(event) {
  event.preventDefault();
  var payload = {
    name: document.getElementById("patientName").value.trim(),
    age: Number(document.getElementById("patientAge").value),
    gender: document.getElementById("patientGender").value,
    phone: document.getElementById("patientPhone").value.trim(),
    bloodGroup: document.getElementById("patientBloodGroup").value,
    allergies: document.getElementById("patientAllergies").value.trim(),
    medicalHistory: document.getElementById("patientHistory").value.trim()
  };

  try {
    if (editingPatientId === 0) {
      await api("/api/patients", { method: "POST", body: payload });
      setMessage(patientMessage, "Patient added.", false);
    } else {
      await api("/api/patients/" + editingPatientId, { method: "PUT", body: payload });
      setMessage(patientMessage, "Patient updated.", false);
    }
    clearPatientForm();
    loadPatients();
  } catch (error) {
    setMessage(patientMessage, error.message, true);
  }
});

patientTableBody.addEventListener("click", async function onTableClick(event) {
  var editId = event.target.getAttribute("data-edit");
  if (!editId) {
    return;
  }
  try {
    var data = await api("/api/patients");
    var patient = data.patients.find(function findPatient(item) {
      return String(item.id) === String(editId);
    });
    if (!patient) {
      return;
    }
    editingPatientId = patient.id;
    document.getElementById("patientName").value = patient.name;
    document.getElementById("patientAge").value = patient.age;
    document.getElementById("patientGender").value = patient.gender;
    document.getElementById("patientPhone").value = patient.phone;
    document.getElementById("patientBloodGroup").value = patient.blood_group;
    document.getElementById("patientAllergies").value = patient.allergies;
    document.getElementById("patientHistory").value = patient.medical_history;
    formTitle.textContent = "Edit patient";
    savePatientButton.textContent = "Save changes";
    cancelEditButton.classList.remove("hidden");
    window.scrollTo(0, 0);
  } catch (error) {
    setMessage(patientMessage, error.message, true);
  }
});

cancelEditButton.addEventListener("click", function cancelEdit() {
  clearPatientForm();
  patientMessage.textContent = "";
});

patientSearch.addEventListener("input", loadPatients);

if (user) {
  loadPatients();
}
