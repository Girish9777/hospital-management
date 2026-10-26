require("dotenv").config();

const { createApp } = require("./app");
const path = require("node:path");

const port = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === "production";
const jwtSecret = process.env.JWT_SECRET || (isProduction ? "" : "dev-only-change-me");

if (!jwtSecret) {
  console.error("JWT_SECRET is required in production.");
  process.exit(1);
}

const dbPath = process.env.DATABASE_PATH || path.join(__dirname, "..", "data", "clinic.sqlite");
const { app } = createApp({ dbPath, jwtSecret });

app.listen(port, function onListen() {
  console.log("CareFlow listening on http://localhost:" + port);
});
