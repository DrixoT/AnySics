import { defineConfig, devices } from "@playwright/test";

const reuseExistingServer = !process.env.CI;
// E2E_WEB_PORT and E2E_API_PORT run the suite on a second pair of ports beside another checkout's servers.
const webPort = process.env.E2E_WEB_PORT ?? "5173", apiPort = process.env.E2E_API_PORT ?? "8000";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: `http://localhost:${webPort}`,
    ...devices["Desktop Chrome"],
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], channel: "chromium" } }],
  webServer: [
    {
      command: `uv run uvicorn app.main:app --port ${apiPort}`,
      cwd: "../backend",
      env: { ANYSICS_LLM: "stub", ANYSICS_DB: "sqlite:///./e2e-anysics.db", ANYSICS_ANTHROPIC_KEY: "" },
      url: `http://localhost:${apiPort}/api/health`,
      reuseExistingServer,
      timeout: 120_000,
    },
    {
      command: `pnpm dev --port ${webPort} --strictPort`,
      env: { ANYSICS_API: `http://localhost:${apiPort}` },
      url: `http://localhost:${webPort}`,
      reuseExistingServer,
      timeout: 120_000,
    },
  ],
});
