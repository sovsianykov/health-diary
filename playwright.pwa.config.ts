import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:3200";

export default defineConfig({
  testDir: "./tests/pwa",
  use: { baseURL, trace: "off", video: "off", screenshot: "off" },
  webServer: {
    command: "npm start -- --hostname 127.0.0.1 --port 3200",
    url: baseURL,
    reuseExistingServer: false,
  },
});
