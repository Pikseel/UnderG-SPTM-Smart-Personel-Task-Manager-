const { existsSync } = require("node:fs");
const { join } = require("node:path");

// The Firebase file belongs to the installation and is not in Git. Without it the app
// builds normally and only push notifications are unavailable.
const file = "./google-services.json";
module.exports = ({ config }) => ({
  ...config,
  android: {
    ...config.android,
    ...(existsSync(join(__dirname, file)) ? { googleServicesFile: file } : {}),
  },
});
