const mongoose = require("mongoose");

const { Schema } = mongoose;

const USER_ROLES = ["owner", "doctor", "receptionist", "chemist"];
const APPOINTMENT_STATUSES = ["booked", "completed", "cancelled"];

const userSchema = new Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
    displayName: { type: String, required: true, trim: true, maxlength: 120 },
    role: { type: String, required: true, enum: USER_ROLES, index: true },
    specialization: { type: String, trim: true, maxlength: 120, default: null },
    passwordHash: { type: String, required: true, select: false },
    isActive: { type: Boolean, default: true, index: true }
  },
  { timestamps: true }
);

const patientSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120, index: true },
    age: { type: Number, required: true, min: 1, max: 120 },
    gender: { type: String, required: true, enum: ["Male", "Female", "Other"] },
    phone: { type: String, required: true, unique: true, match: /^\d{7,15}$/ },
    blood_group: {
      type: String,
      required: true,
      enum: ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]
    },
    allergies: { type: String, default: "None", maxlength: 2000 },
    medical_history: { type: String, default: "None", maxlength: 4000 },
    archivedAt: { type: Date, default: null }
  },
  { timestamps: true }
);

const appointmentSchema = new Schema(
  {
    patient: { type: Schema.Types.ObjectId, ref: "Patient", required: true, index: true },
    doctor: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    time: { type: String, required: true, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
    reason: { type: String, required: true, trim: true, maxlength: 500 },
    status: { type: String, enum: APPOINTMENT_STATUSES, default: "booked", index: true },
    slotKey: { type: String, default: undefined }
  },
  { timestamps: true, optimisticConcurrency: true }
);
appointmentSchema.index({ slotKey: 1 }, { unique: true, sparse: true });

const prescriptionSchema = new Schema(
  {
    appointment: { type: Schema.Types.ObjectId, ref: "Appointment", required: true, unique: true },
    patient: { type: Schema.Types.ObjectId, ref: "Patient", required: true, index: true },
    doctor: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    diagnosis: { type: String, required: true, trim: true, maxlength: 2000 },
    prescription: { type: String, required: true, trim: true, maxlength: 4000 },
    followUpDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ }
  },
  { timestamps: true }
);

const medicineSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    batch: { type: String, required: true, trim: true, maxlength: 80 },
    expiry: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    stock: { type: Number, required: true, min: 0, validate: Number.isInteger },
    price: { type: Number, required: true, min: 0 },
    lowStockThreshold: { type: Number, default: 10, min: 0, validate: Number.isInteger }
  },
  { timestamps: true }
);
medicineSchema.index({ name: 1, batch: 1 }, { unique: true });

const billSchema = new Schema(
  {
    medicine: { type: Schema.Types.ObjectId, ref: "MedicineInventory", required: true },
    medicine_name: { type: String, required: true },
    quantity: { type: Number, required: true, min: 1, validate: Number.isInteger },
    unit_price: { type: Number, required: true, min: 0 },
    total: { type: Number, required: true, min: 0 },
    created_by: { type: Schema.Types.ObjectId, ref: "User", required: true },
    requestKey: { type: String, maxlength: 128, default: undefined, select: false }
  },
  { timestamps: { createdAt: "created_at", updatedAt: false } }
);
billSchema.index({ created_by: 1, requestKey: 1 }, { unique: true, partialFilterExpression: { requestKey: { $type: "string" } } });

const authSessionSchema = new Schema(
  {
    jti: { type: String, required: true, unique: true },
    user: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    expiresAt: { type: Date, required: true, index: { expires: 0 } }
  },
  { timestamps: true }
);

const documentSchema = new Schema(
  {
    patient: { type: Schema.Types.ObjectId, ref: "Patient", required: true, index: true },
    appointment: { type: Schema.Types.ObjectId, ref: "Appointment", default: null },
    uploadedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    originalName: { type: String, required: true, maxlength: 255 },
    mimeType: { type: String, required: true, enum: ["application/pdf", "image/jpeg", "image/png"] },
    size: { type: Number, required: true, min: 1 },
    storagePath: { type: String, required: true, select: false }
  },
  { timestamps: true }
);

module.exports = {
  USER_ROLES,
  APPOINTMENT_STATUSES,
  User: mongoose.models.User || mongoose.model("User", userSchema),
  Patient: mongoose.models.Patient || mongoose.model("Patient", patientSchema),
  Appointment: mongoose.models.Appointment || mongoose.model("Appointment", appointmentSchema),
  Prescription: mongoose.models.Prescription || mongoose.model("Prescription", prescriptionSchema),
  MedicineInventory:
    mongoose.models.MedicineInventory || mongoose.model("MedicineInventory", medicineSchema),
  Bill: mongoose.models.Bill || mongoose.model("Bill", billSchema),
  AuthSession: mongoose.models.AuthSession || mongoose.model("AuthSession", authSessionSchema),
  UploadedDocument:
    mongoose.models.UploadedDocument || mongoose.model("UploadedDocument", documentSchema)
};
