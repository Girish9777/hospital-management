const multer = require("multer");
const path = require("node:path");

const maximumFileSize = 10 * 1024 * 1024;
const allowedTypes = {
  "application/pdf": [".pdf"],
  "image/jpeg": [".jpg", ".jpeg"],
  "image/png": [".png"]
};

const uploadDocument = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: maximumFileSize,
    files: 1
  },
  fileFilter(_req, file, callback) {
    const permittedExtensions = allowedTypes[file.mimetype];
    const fileExtension = path.extname(file.originalname).toLowerCase();
    if (!permittedExtensions || !permittedExtensions.includes(fileExtension)) {
      const error = new Error("Only PDF, JPEG, and PNG documents are allowed.");
      error.status = 400;
      return callback(error);
    }
    return callback(null, true);
  }
});

module.exports = { uploadDocument, maximumFileSize };
