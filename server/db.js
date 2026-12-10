const mongoose = require("mongoose");

async function connectDb(uri) {
  if (typeof uri !== "string" || !uri.trim()) {
    throw new Error("MONGODB_URI must be configured.");
  }
  mongoose.set("strictQuery", true);
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
  // Requests depend on unique indexes for appointment slots, prescriptions, and bill replay keys.
  const models = require("./models");
  await Promise.all(Object.values(models).filter(model => typeof model.init === "function").map(model => model.init()));
  return mongoose.connection;
}

async function disconnectDb() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

module.exports = { connectDb, disconnectDb };
