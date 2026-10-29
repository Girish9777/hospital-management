require("dotenv").config();

const bcrypt = require("bcryptjs");
const { User } = require("./models");
const { connectDb, disconnectDb } = require("./db");

const demoUsers = [
  ["owner@careflow.local", "owner", "Clinic Owner", null],
  ["receptionist@careflow.local", "receptionist", "Front Desk", null],
  ["chemist@careflow.local", "chemist", "Pharmacy Staff", null],
  ["doctor@careflow.local", "doctor", "Dr. Ananya Sharma", "Dermatologist"],
  ["rahul@careflow.local", "doctor", "Dr. Rahul Mehta", "General Physician"],
  ["priya@careflow.local", "doctor", "Dr. Priya Nair", "Pediatrician"],
  ["vikram@careflow.local", "doctor", "Dr. Vikram Singh", "ENT Specialist"]
];

async function seedDemoAccounts() {
  if (process.env.NODE_ENV === "production" && process.env.ALLOW_DEMO_SEED !== "true") {
    throw new Error("Demo seeding is disabled in production unless ALLOW_DEMO_SEED=true is explicitly set.");
  }
  await connectDb(process.env.MONGODB_URI);
  const passwordHash = await bcrypt.hash("CareFlowDemo123!", 12);
  for (const [email, role, displayName, specialization] of demoUsers) {
    await User.updateOne(
      { email },
      {
        $setOnInsert: {
          email,
          role,
          displayName,
          specialization,
          passwordHash,
          isActive: true
        }
      },
      { upsert: true }
    );
  }
  console.log("Fictional demo accounts are available. Change/remove them before deployment.");
}

seedDemoAccounts().catch(function onSeedError(error) {
  console.error("Demo seeding failed:", error && error.message ? error.message : "Unknown error");
  process.exitCode = 1;
}).finally(disconnectDb);
