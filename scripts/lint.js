const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const projectRoot = path.resolve(__dirname, "..");
const sourceDirectories = ["server", "js", "tests", "scripts"];
const filesToCheck = [path.join(projectRoot, "vitest.config.js")];

function findJavaScriptFiles(directory) {
  const entries = fs.readdirSync(directory, { withFileTypes: true });

  for (const entry of entries) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      findJavaScriptFiles(fullPath);
    } else if (entry.isFile() && entry.name.endsWith(".js")) {
      filesToCheck.push(fullPath);
    }
  }
}

for (const directory of sourceDirectories) {
  findJavaScriptFiles(path.join(projectRoot, directory));
}

for (const file of filesToCheck) {
  const result = spawnSync(process.execPath, ["--check", file], { stdio: "inherit" });
  if (result.status !== 0) {
    process.exit(result.status || 1);
  }
}

console.log("Syntax checked " + filesToCheck.length + " JavaScript files.");
