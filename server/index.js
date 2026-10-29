require("dotenv").config();

const { createApp } = require("./app");
const { User } = require("./models");
const { connectDb, disconnectDb } = require("./db");

const port = Number(process.env.PORT || 3000);
const jwtSecret = process.env.JWT_SECRET;
const mongoUri = process.env.MONGODB_URI;

async function start() {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be a valid TCP port.");
  }
  if (typeof jwtSecret !== "string" || Buffer.byteLength(jwtSecret) < 32) {
    throw new Error("Set JWT_SECRET to a random value of at least 32 bytes.");
  }

  await connectDb(mongoUri);
  const activeOwners = await User.countDocuments({ role: "owner", isActive: true });
  if (activeOwners === 0) {
    throw new Error("No active owner account exists. Run npm run bootstrap-owner or npm run seed.");
  }

  const app = createApp({ jwtSecret });
  const server = app.listen(port, function onListen() {
    console.log("CareFlow listening on http://localhost:" + port);
  });

  async function shutdown() {
    server.close(async function onClosed() {
      await disconnectDb();
      process.exit(0);
    });
  }
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

start().catch(async function onStartupError(error) {
  console.error("CareFlow startup failed:", error && error.message ? error.message : "Unknown error");
  await disconnectDb();
  process.exitCode = 1;
});
