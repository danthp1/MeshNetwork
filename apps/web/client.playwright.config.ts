import { defineConfig, devices } from "@playwright/test";
const preview = process.env.CLIENT_TEST_PREVIEW === "1";
const port = process.env.CLIENT_TEST_PORT === "5199" ? 5199 : 5197;
export default defineConfig({
    testDir: "./tests",
    testMatch: ["client-radio.spec.ts", "client-mesh.spec.ts"],
    timeout: 120000,
    workers: 1,
    reporter: process.env.CLIENT_TEST_ACCOUNT_JSON
        ? [["list"]]
        : [
              ["list"],
              [
                  "json",
                  { outputFile: "../../.build/client-radio-e2e-results.json" },
              ],
          ],
    outputDir: process.env.CLIENT_TEST_ACCOUNT_JSON
        ? "./test-results-client-private"
        : "./test-results-client-radio",
    use: {
        baseURL: `http://127.0.0.1:${port}/MeshNetwork/`,
        trace: process.env.CLIENT_TEST_ACCOUNT_JSON
            ? "off"
            : "retain-on-failure",
        screenshot: "off",
        video: "off",
    },
    webServer: {
        command: preview
            ? `npm run preview -- --host 127.0.0.1 --port ${port} --strictPort`
            : `npm run dev -- --host 127.0.0.1 --port ${port} --strictPort --bypass-lock`,
        url: `http://127.0.0.1:${port}/MeshNetwork/`,
        reuseExistingServer: false,
        env: {
            VITE_MAPBOX_PUBLIC_TOKEN: "",
            MESHNETWORK_REQUIRE_MAPBOX_TOKEN: "0",
            VITE_RADIO_CACHE_ENABLED: "0",
            VITE_SUPABASE_URL: process.env.CLIENT_TEST_SUPABASE_URL ?? "",
            VITE_SUPABASE_PUBLISHABLE_KEY:
                process.env.CLIENT_TEST_SUPABASE_KEY ?? "",
        },
    },
    projects: [
        { name: "chromium", use: { ...devices["Desktop Chrome"] } },
        {
            name: "mobile-chromium",
            use: { ...devices["iPhone 13"], defaultBrowserType: "chromium" },
        },
    ],
});
