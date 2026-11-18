import { defineConfig, devices } from "@playwright/test";

const reuseExistingServer = !process.env.CI;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: "http://localhost:5173",
    ...devices["Desktop Chrome"],
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], channel: "chromium" } }],
  webServer: [
    {
      command: "uv run uvicorn app.main:app --port 8000",
      cwd: "../backend",
      env: { ANYSICS_LLM: "stub", ANYSICS_DB: "sqlite:///./e2e-anysics.db", ANYSICS_ANTHROPIC_KEY: "" },
      url: "http://localhost:8000/api/health",
      reuseExistingServer,
      timeout: 120_000,
    },
    {
      command: "pnpm dev --port 5173 --strictPort",
      url: "http://localhost:5173",
      reuseExistingServer,
      timeout: 120_000,
    },
  ],
});
