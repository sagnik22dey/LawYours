import { defineConfig } from "@playwright/test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
export default defineConfig({
  testDir: "./tests",
  outputDir: "./test-results",
  timeout: 60000,
  expect: { timeout: 10000 },
  fullyParallel: true,
  workers: 2,
  retries: 0,
  reporter: [["list"], ["html", { outputFolder: fileURLToPath(new URL("./playwright-report", import.meta.url)), open: "never" }]],
  use: { browserName: "chromium", baseURL: "http://127.0.0.1:5173", trace: "retain-on-failure", screenshot: "only-on-failure" },
  webServer: [
    { command: "npm run preview -- --host 127.0.0.1 --port 5173 --strictPort", cwd: root, url: "http://127.0.0.1:5173", timeout: 30000, reuseExistingServer: !process.env.CI },
    { command: "npm run preview --prefix web -- --host 127.0.0.1 --port 4174 --strictPort", cwd: root, url: "http://127.0.0.1:4174", timeout: 30000, reuseExistingServer: !process.env.CI }
  ]
});
