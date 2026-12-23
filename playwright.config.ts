import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests/e2e",
  workers: 2,
  timeout: 60000,
  webServer: { command: "node scripts/browser-server.mjs", wait: { stdout: /Fixture ready/ } },
  use: { baseURL: "http://127.0.0.1:4173", viewport: { width: 1280, height: 720 } },
  projects: [
    { name: "chromium", use: { browserName: "chromium" } },
    { name: "firefox", use: { browserName: "firefox" } },
    { name: "webkit", use: { browserName: "webkit" } },
  ],
});
