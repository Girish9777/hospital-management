const { defineConfig } = require("vitest/config");

module.exports = defineConfig({
  test: {
    include: ["tests/**/*.test.{js,jsx}"],
    environment: "node",
    globals: true,
    fileParallelism: false,
    maxWorkers: 1,
    testTimeout: 120000,
    hookTimeout: 120000,
    coverage: {
      provider: "v8",
      reporter: ["text", "html"],
      include: ["server/**/*.js"],
      exclude: ["server/index.js", "server/seed.js", "server/bootstrap-owner.js"]
    }
  }
});
