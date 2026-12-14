const path = require("node:path");
const { loadEnvFile } = require("node:process");

// Load the project configuration independently of the caller's working directory.
// Existing process environment variables take precedence over .env values.
try {
  loadEnvFile(path.resolve(__dirname, "../../.env"));
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
