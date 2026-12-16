import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath, URL } from "node:url";
import { defineConfig, loadEnv } from "vite";
import { publicMapboxToken } from "./src/lib/mapbox-config.js";

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, process.cwd(), "");
    const token = publicMapboxToken(
        env.VITE_MAPBOX_PUBLIC_TOKEN,
        env.MESHNETWORK_REQUIRE_MAPBOX_TOKEN === "1",
    );
    return {
        base: "/MeshNetwork/",
        plugins: [react(), tailwindcss()],
        worker: { format: "es" },
        optimizeDeps: { include: ["onnxruntime-web/wasm"] },
        define: {
            "import.meta.env.VITE_MAPBOX_PUBLIC_TOKEN": JSON.stringify(
                token ?? "",
            ),
        },
        resolve: {
            alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
        },
    };
});
