import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";
import { assertDisposableDatabase } from "./tests/safety";

assertDisposableDatabase();

/** Fluxo com IA ligada, contra um Gemini de mentira local (nenhuma chamada real ao Google). */
export default defineConfig({
  testDir: "./tests/e2e-ia",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  outputDir: "test-results/e2e-ia",
  globalSetup: "./tests/e2e/global-setup.ts",
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:3000",
    browserName: "chromium",
    launchOptions: {
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ?? (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined),
    },
    screenshot: "only-on-failure",
  },
  webServer: [
    { command: "node tests/e2e-ia/fake-gemini.mjs", url: "http://localhost:3999/saude", reuseExistingServer: false, timeout: 20_000 },
    {
      command: "npm run start",
      url: "http://localhost:3000/api/saude",
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        NEXT_TELEMETRY_DISABLED: "1", ANTHROPIC_API_KEY: "", RESEND_API_KEY: "", EMAIL_TRANSPORT: "file",
        LOGIN_LIMIT_PER_15MIN: "100000", GEMINI_API_KEY: "chave-e2e", GEMINI_BASE_URL: "http://localhost:3999",
      },
    },
  ],
});
