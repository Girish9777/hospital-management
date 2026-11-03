var user = requireAuth(["owner", "receptionist", "doctor"]);
renderShell("patients");

var editingPatientId = 0;
var patientForm = document.getElementById("patientForm");
var patientMessage = document.getElementById("patientMessage");
var patientTableBody = document.getElementById("patientTableBody");
var patientSearch = document.getElementById("patientSearch");
var formTitle = document.getElementById("formTitle");
var savePatientButton = document.getElementById("savePatientButton");
var cancelEditButton = document.getElementById("cancelEditButton");
var selectedDocumentPatientId = "";
var documentForm = document.getElementById("documentForm");
var patientPage = 1;
var patientPageCount = 1;

if (user && user.role === "doctor") {
  patientForm.closest(".panel").classList.add("hidden");
}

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
          (user && user.role !== "doctor"
            ? '<button type="button" class="edit-button" data-edit="' + escapeHtml(patient.id) + '">Edit</button> '
            : "") +
          (user && user.role === "owner"
            ? '<button type="button" class="secondary-button" data-archive="' +
              escapeHtml(patient.id) + '">Archive</button> '
            : "") +
          '<button type="button" data-documents="' + escapeHtml(patient.id) + '" data-name="' +
          escapeHtml(patient.name) + '">Documents</button>' +
          "</td></tr>"
      );
    })
    .join("");
}

async function loadPatients() {
  try {
    var query = new URLSearchParams({
      q: patientSearch.value.trim(),
      page: String(patientPage),
      limit: "25"
    });
    var data = await api("/api/patients?" + query.toString());
    displayPatients(data.patients);
    patientPageCount = Math.max(1, data.pagination.pages);
    document.getElementById("patientPageLabel").textContent =
      "Page " + patientPage + " of " + patientPageCount;
    document.getElementById("previousPatients").disabled = patientPage <= 1;
    document.getElementById("nextPatients").disabled = patientPage >= patientPageCount;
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
  var archiveId = event.target.getAttribute("data-archive");
  var documentsId = event.target.getAttribute("data-documents");
  if (archiveId) {
    if (!window.confirm("Archive this patient? Existing appointments and prescriptions will be retained.")) {
      return;
    }
    try {
      await api("/api/patients/" + encodeURIComponent(archiveId), { method: "DELETE" });
      if (String(editingPatientId) === archiveId) {
        clearPatientForm();
      }
      setMessage(patientMessage, "Patient archived.", false);
      await loadPatients();
    } catch (error) {
      setMessage(patientMessage, error.message, true);
    }
    return;
  }
  if (documentsId) {
    openPatientDocuments(documentsId, event.target.getAttribute("data-name") || "Patient");
    return;
  }
  if (!editId) {
    return;
  }
  try {
    var data = await api("/api/patients/" + encodeURIComponent(editId));
    var patient = data.patient;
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

patientSearch.addEventListener("input", function searchPatients() {
  patientPage = 1;
  loadPatients();
});

document.getElementById("previousPatients").addEventListener("click", function previousPage() {
  if (patientPage > 1) {
    patientPage -= 1;
    loadPatients();
  }
});

document.getElementById("nextPatients").addEventListener("click", function nextPage() {
  if (patientPage < patientPageCount) {
    patientPage += 1;
    loadPatients();
  }
});

if (user) {
  loadPatients();
}

async function openPatientDocuments(patientId, patientName) {
  selectedDocumentPatientId = patientId;
  document.getElementById("documentPatientId").value = patientId;
  document.getElementById("documentsPatientName").textContent = patientName;
  document.getElementById("documentsPanel").classList.remove("hidden");
  document.getElementById("documentMessage").textContent = "";
  document.getElementById("documentUploadProgress").classList.add("hidden");
  await loadPatientDocuments();
  document.getElementById("documentsPanel").scrollIntoView({ behavior: "smooth" });
}

async function loadPatientDocuments() {
  var body = document.getElementById("documentsTableBody");
  try {
    var data = await api("/api/documents?patientId=" + encodeURIComponent(selectedDocumentPatientId));
    if (data.documents.length === 0) {
      body.innerHTML = emptyRow(4, "No documents uploaded for this patient.");
      return;
    }
    body.innerHTML = data.documents.map(function renderDocument(document) {
      return "<tr><td>" + escapeHtml(document.originalName) + "</td><td>" +
        escapeHtml(document.mimeType) + "</td><td>" + escapeHtml(new Date(document.createdAt).toLocaleString()) +
        '</td><td><a href="/api/documents/' + encodeURIComponent(document.id) +
        '/download">Download</a></td></tr>';
    }).join("");
  } catch (error) {
    setMessage(document.getElementById("documentMessage"), error.message, true);
  }
}

documentForm.addEventListener("submit", async function uploadPatientDocument(event) {
  event.preventDefault();
  var fileInput = document.getElementById("patientDocument");
  var file = fileInput.files[0];
  if (!file) {
    setMessage(document.getElementById("documentMessage"), "Choose a document to upload.", true);
    return;
  }
  if (file.size > 10 * 1024 * 1024) {
    setMessage(document.getElementById("documentMessage"), "Files must be 10 MB or smaller.", true);
    return;
  }

  var formData = new FormData();
  formData.append("patientId", selectedDocumentPatientId);
  var appointmentId = document.getElementById("documentAppointmentId").value.trim();
  if (appointmentId) formData.append("appointmentId", appointmentId);
  formData.append("file", file);
  var progress = document.getElementById("documentUploadProgress");
  progress.value = 0;
  progress.classList.remove("hidden");

  try {
    await apiUpload("/api/documents", formData, function updateProgress(value) {
      progress.value = value;
    });
    documentForm.reset();
    document.getElementById("documentPatientId").value = selectedDocumentPatientId;
    setMessage(document.getElementById("documentMessage"), "Document uploaded.", false);
    await loadPatientDocuments();
  } catch (error) {
    setMessage(document.getElementById("documentMessage"), error.message, true);
  }
});

document.getElementById("closeDocumentsButton").addEventListener("click", function closeDocuments() {
  document.getElementById("documentsPanel").classList.add("hidden");
  selectedDocumentPatientId = "";
});
