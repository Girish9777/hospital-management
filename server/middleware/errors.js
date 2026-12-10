function notFound(_req, res) {
  return res.status(404).json({ error: "API route not found." });
}

function errorHandler(error, _req, res, _next) {
  if (res.headersSent) {
    return _next(error);
  }
  if (error && error.type === "entity.parse.failed") {
    return res.status(400).json({ error: "Request body must contain valid JSON." });
  }
  if (error && error.name === "CastError") {
    return res.status(400).json({ error: "Invalid resource identifier." });
  }
  if (error && error.code === 11000) {
    return res.status(409).json({ error: "A record with those unique details already exists." });
  }
  if (error && error.name === "ValidationError") {
    return res.status(400).json({ error: "The submitted data is invalid." });
  }
  if (error && error.name === "VersionError") {
    return res.status(409).json({ error: "This record changed. Refresh and try again." });
  }
  if (error && error.name === "MulterError") {
    const status = error.code === "LIMIT_FILE_SIZE" ? 413 : 400;
    return res.status(status).json({ error: "The uploaded file is invalid or too large." });
  }
  if (error && Number.isInteger(error.status) && error.status >= 400 && error.status < 500) {
    return res.status(error.status).json({ error: error.message });
  }
  if (error && error.status === 503 && ["AI_NOT_CONFIGURED", "AI_UNAVAILABLE"].includes(error.code)) {
    return res.status(503).json({ error: error.message });
  }

  console.error("CareFlow request failed:", error && error.name ? error.name : "UnknownError");
  return res.status(500).json({ error: "Something went wrong. Please try again." });
}

module.exports = { notFound, errorHandler };
