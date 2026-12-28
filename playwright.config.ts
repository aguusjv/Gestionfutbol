import { defineConfig, devices } from "@playwright/test";

// En CI se usa el Chromium de Playwright; localmente se puede usar el Chrome instalado.
const channel = process.env.PW_CHANNEL || undefined;

export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  fullyParallel: true,
  workers: 2,
  timeout: 45_000,
  forbidOnly: !!process.env.CI,
  reporter: [["list"]],
  use: { baseURL: "http://localhost:3000", trace: "retain-on-failure", locale: "es-AR", timezoneId: "America/Argentina/Buenos_Aires" },
  projects: [
    { name: "escritorio", use: { ...devices["Desktop Chrome"], channel }, testIgnore: /responsive/ },
    { name: "celular", use: { ...devices["Desktop Chrome"], channel, viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true }, testMatch: /responsive|journey/ },
  ],
  webServer: [
    { command: "pnpm start", url: "http://localhost:3000/api/health", reuseExistingServer: !process.env.CI, timeout: 30_000 },
    { command: "pnpm sim:pagos", url: "http://localhost:4010/health", reuseExistingServer: !process.env.CI, timeout: 30_000 },
  ],
});
