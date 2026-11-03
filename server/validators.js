const { z } = require("zod");

const roles = ["owner", "doctor", "receptionist", "chemist"];
const genders = ["Male", "Female", "Other"];
const bloodGroups = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];
const appointmentStatuses = ["booked", "completed", "cancelled"];

const dateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(function validDate(value) {
  const date = new Date(value + "T00:00:00Z");
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, "Enter a valid calendar date.");

const patientSchema = z.object({
  name: z.string().trim().min(1).max(120),
  age: z.coerce.number().int().min(1).max(120),
  gender: z.enum(genders),
  phone: z.string().trim().regex(/^\d{7,15}$/),
  bloodGroup: z.enum(bloodGroups),
  allergies: z.string().trim().max(2000).optional().default("None"),
  medicalHistory: z.string().trim().max(4000).optional().default("None")
}).strict();

const appointmentSchema = z.object({
  patientId: z.string().min(1),
  doctorId: z.string().min(1),
  date: dateString,
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  reason: z.string().trim().min(1).max(500)
}).strict();

const appointmentUpdateSchema = z.object({
  status: z.enum(appointmentStatuses).optional(),
  date: dateString.optional(),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  reason: z.string().trim().min(1).max(500).optional()
}).strict().refine(function hasFields(value) {
  return Object.keys(value).length > 0;
}, "Provide at least one appointment field to update.");

const prescriptionSchema = z.object({
  appointmentId: z.string().min(1),
  diagnosis: z.string().trim().min(1).max(2000),
  prescription: z.string().trim().min(1).max(4000),
  followUpDate: dateString
}).strict();

const medicineSchema = z.object({
  name: z.string().trim().min(1).max(120),
  batch: z.string().trim().min(1).max(80),
  expiry: dateString,
  stock: z.coerce.number().int().min(0),
  price: z.coerce.number().finite().min(0),
  lowStockThreshold: z.coerce.number().int().min(0).optional()
}).strict();

const medicineUpdateSchema = z.object({
  stock: z.coerce.number().int().min(0).optional(),
  price: z.coerce.number().finite().min(0).optional(),
  lowStockThreshold: z.coerce.number().int().min(0).optional()
}).strict().refine(function hasFields(value) {
  return Object.keys(value).length > 0;
}, "Provide a stock, price, or threshold update.");

const billSchema = z.object({
  medicineId: z.string().min(1),
  quantity: z.coerce.number().int().min(1)
}).strict();

const loginSchema = z.object({
  email: z.string().trim().email().max(254).transform(function normalizeEmail(value) {
    return value.toLowerCase();
  }),
  password: z.string().min(1).max(200),
  expectedRole: z.enum(roles).optional()
}).strict();

const userSchema = z.object({
  email: z.string().trim().email().max(254).transform(function normalizeEmail(value) {
    return value.toLowerCase();
  }),
  password: z.string().min(12).max(200),
  displayName: z.string().trim().min(1).max(120),
  role: z.enum(roles),
  specialization: z.string().trim().max(120).optional()
}).strict();

const userStatusSchema = z.object({
  isActive: z.boolean()
}).strict();

const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  q: z.string().trim().max(120).optional().default("")
});

const appointmentListQuerySchema = paginationSchema.extend({
  status: z.enum(appointmentStatuses).optional()
});

const documentMetadataSchema = z.object({
  patientId: z.string().regex(/^[a-f\d]{24}$/i),
  appointmentId: z.string().regex(/^[a-f\d]{24}$/i).optional()
}).strict();

const documentListQuerySchema = z.object({
  patientId: z.string().regex(/^[a-f\d]{24}$/i)
}).strict();

module.exports = {
  dateString,
  patientSchema,
  appointmentSchema,
  appointmentUpdateSchema,
  prescriptionSchema,
  medicineSchema,
  medicineUpdateSchema,
  billSchema,
  loginSchema,
  userSchema,
  userStatusSchema,
  paginationSchema,
  appointmentListQuerySchema,
  documentMetadataSchema,
  documentListQuerySchema,
  appointmentStatuses
};
