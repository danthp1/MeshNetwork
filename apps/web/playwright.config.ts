import { defineConfig, devices } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
const localAuth = process.env.E2E_SUPABASE_LOCAL === "1";
const radioMocks = process.env.E2E_RADIO_MOCKS === "1";
const radioCache =
    radioMocks ||
    Boolean(process.env.E2E_RADIO_READY_FIXTURE) ||
    existsSync(
        "../../supabase/migrations/20261210120000_radio_cache_artifacts.sql",
    );
if (localAuth && radioMocks)
    throw new Error(
        "Synthetic radio mocks and real local Auth must run separately",
    );
const local = localAuth
    ? JSON.parse(
          execFileSync(
              "../../scripts/supabase",
              ["status", "--output", "json"],
              { encoding: "utf8" },
          ),
      )
    : null;
const port = 5182;
const apiUrl = process.env.E2E_SUPABASE_URL ?? local?.API_URL;
if (
    localAuth &&
    (!apiUrl ||
        !["54321", "55321"].includes(new URL(apiUrl).port) ||
        !["localhost", "127.0.0.1"].includes(new URL(apiUrl).hostname))
)
    throw new Error(
        "E2E requires a loopback local Supabase API on port 54321 or 55321",
    );
export default defineConfig({
    workers: 2,
    testDir: "./tests",
    outputDir: localAuth
        ? "./test-results-radio-local"
        : radioMocks
          ? "./test-results-radio-mocks"
          : "./test-results",
    use: {
        baseURL: `http://127.0.0.1:${port}/MeshNetwork/`,
        trace: localAuth ? "off" : "retain-on-failure",
        screenshot: "off",
        video: "off",
    },
    webServer: {
        command: `npm run dev -- --host 127.0.0.1 --port ${port} --bypass-lock`,
        url: `http://127.0.0.1:${port}/MeshNetwork/`,
        reuseExistingServer: false,
        env: {
            VITE_RADIO_CACHE_ENABLED: radioCache ? "1" : "0",
            VITE_MAPBOX_PUBLIC_TOKEN: "",
            MESHNETWORK_REQUIRE_MAPBOX_TOKEN: "0",
            ...(radioMocks
                ? {
                      VITE_SUPABASE_URL: "http://127.0.0.1:5599",
                      VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_synthetic",
                      VITE_RADIO_API_URL: "http://127.0.0.1:5598",
                      VITE_RADIO_REGION_ID:
                          "66666666-6666-4666-8666-666666666666",
                  }
                : {}),
            ...(localAuth
                ? {
                      VITE_SUPABASE_URL: apiUrl,
                      VITE_SUPABASE_PUBLISHABLE_KEY: local.PUBLISHABLE_KEY,
                  }
                : {}),
            ...(process.env.E2E_RADIO_API_URL
                ? { VITE_RADIO_API_URL: process.env.E2E_RADIO_API_URL }
                : {}),
            ...(process.env.E2E_RADIO_REGION_ID
                ? { VITE_RADIO_REGION_ID: process.env.E2E_RADIO_REGION_ID }
                : {}),
        },
    },
    projects: [
        { name: "chromium", use: { ...devices["Desktop Chrome"] } },
        {
            name: "mobile",
            use: { ...devices["iPhone 13"], defaultBrowserType: "chromium" },
        },
    ],
});
