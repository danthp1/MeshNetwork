import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
    testDir: "./tests-docs",
    use: {
        baseURL: process.env.E2E_DOCS_URL,
        colorScheme: "light",
        trace: "retain-on-failure",
    },
    projects: [
        { name: "docs-desktop", use: { ...devices["Desktop Chrome"] } },
        {
            name: "docs-mobile",
            use: { ...devices["iPhone 13"], defaultBrowserType: "chromium" },
        },
    ],
});
