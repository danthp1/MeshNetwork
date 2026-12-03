import { defineConfig, devices } from "@playwright/test";
import { execFileSync } from "node:child_process";
const localAuth = process.env.E2E_SUPABASE_LOCAL === "1";
const local = localAuth
    ? JSON.parse(
          execFileSync(
              "../../scripts/supabase",
              ["status", "--output", "json"],
              { encoding: "utf8" },
          ),
      )
    : null;
const port = localAuth ? 5180 : 5173;
export default defineConfig({
    workers: 2,
    testDir: "./tests",
    use: {
        baseURL: `http://127.0.0.1:${port}/MeshNetwork/`,
        trace: "retain-on-failure",
    },
    webServer: {
        command: `npm run dev -- --host 127.0.0.1 --port ${port}${localAuth ? " --bypass-lock" : ""}`,
        url: `http://127.0.0.1:${port}/MeshNetwork/`,
        reuseExistingServer: !localAuth && !process.env.CI,
        env: localAuth
            ? {
                  VITE_SUPABASE_URL: "http://127.0.0.1:54321",
                  VITE_SUPABASE_PUBLISHABLE_KEY: local.PUBLISHABLE_KEY,
              }
            : undefined,
    },
    projects: [
        { name: "chromium", use: { ...devices["Desktop Chrome"] } },
        {
            name: "mobile",
            use: { ...devices["iPhone 13"], defaultBrowserType: "chromium" },
        },
    ],
});
