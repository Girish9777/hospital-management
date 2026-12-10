// Test-only HTTP server backed by an isolated, disposable MongoDB replica set.
const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const bcrypt = require("bcryptjs");
const { MongoMemoryReplSet } = require("mongodb-memory-server");
const { connectDb, disconnectDb } = require("../server/db");
const { createApp } = require("../server/app");
const models = require("../server/models");

async function start() {
  if (process.env.NODE_ENV === "production")
    throw new Error("Test server cannot run in production.");
  delete process.env.OPENAI_API_KEY;
  const mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await connectDb(mongo.getUri("careflow_browser_test"));
  for (const model of Object.values(models).filter(
    (model) => typeof model.init === "function",
  ))
    await model.init();
  const passwordHash = await bcrypt.hash("BrowserTest123!", 4);
  await models.User.create(
    ["owner", "doctor", "receptionist", "chemist"].map((role) => ({
      email: `${role}@browser.test`,
      role,
      displayName: `Test ${role}`,
      passwordHash,
      specialization: role === "doctor" ? "Dermatology" : null,
    })),
  );
  const uploadDirectory = await fs.mkdtemp(
    path.join(os.tmpdir(), "careflow-browser-"),
  );
  const app = createApp({
    jwtSecret: crypto.randomBytes(48).toString("hex"),
    isProduction: false,
    uploadDirectory,
    loginLimit: 500,
    registrationLimit: 500,
  });
  const server = app.listen(3101, "127.0.0.1", () =>
    console.log("Isolated clinic test server ready on port 3101"),
  );
  let closing = false;
  async function close() {
    if (closing) return;
    closing = true;
    server.close();
    await disconnectDb();
    await mongo.stop();
    await fs.rm(uploadDirectory, { recursive: true, force: true });
    process.exit(0);
  }
  process.on("SIGINT", close);
  process.on("SIGTERM", close);
}
start().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
