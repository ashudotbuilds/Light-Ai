const { defineConfig } = require("cypress");
const path = require("path");
const fs = require("fs");

module.exports = defineConfig({
  video: false,
  screenshotOnRunFailure: false,

  e2e: {
    experimentalModifyObstructiveThirdPartyCode: true,
    baseUrl: "https://pmsuryaghar.gov.in",
    viewportWidth: 1280,
    viewportHeight: 720,

    setupNodeEvents(on, config) {
      // Only keep downloads folder if needed
      config.downloadsFolder = path.join(__dirname, "cypress/downloads");

      // ---------- TASKS ----------
      on("task", {
        fileExists(filePath) {
          return fs.existsSync(filePath);
        },
      });

      return config;
    },
  },
});