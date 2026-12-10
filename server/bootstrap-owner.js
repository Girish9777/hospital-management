require("dotenv").config();

const bcrypt = require("bcryptjs");
const { User } = require("./models");
const { connectDb, disconnectDb } = require("./db");

async function bootstrapOwner() {
  const email = String(process.env.INITIAL_OWNER_EMAIL || "").trim().toLowerCase();
  const password = process.env.INITIAL_OWNER_PASSWORD || "";
  const displayName = String(process.env.INITIAL_OWNER_NAME || "").trim();

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    throw new Error("Set a valid INITIAL_OWNER_EMAIL.");
  }
  if (password.length < 12 || bcrypt.truncates(password)) {
    throw new Error("INITIAL_OWNER_PASSWORD must contain at least 12 characters and at most 72 UTF-8 bytes.");
  }
  if (!displayName || displayName.length > 120) {
    throw new Error("Set INITIAL_OWNER_NAME (1 to 120 characters).");
  }
  await connectDb(process.env.MONGODB_URI);

  if (await User.exists({ role: "owner" })) {
    throw new Error("An owner already exists; the bootstrap command will not modify accounts.");
  }
  await User.create({
    email,
    displayName,
    role: "owner",
    passwordHash: await bcrypt.hash(password, 12),
    isActive: true
  });
  console.log("Initial CareFlow owner created. Remove the bootstrap credentials from the environment.");
}

bootstrapOwner().catch(function onBootstrapError(error) {
  console.error("Owner bootstrap failed:", error && error.message ? error.message : "Unknown error");
  process.exitCode = 1;
}).finally(disconnectDb);
