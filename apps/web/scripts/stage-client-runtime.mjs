import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const root = fileURLToPath(new URL("..", import.meta.url));
const version = "1.31.1";
const pkg = join(root, "node_modules/onnxruntime-web");
if (
    JSON.parse(readFileSync(join(pkg, "package.json"), "utf8")).version !==
    version
) {
    throw new Error("Browser runtime version differs from the pinned package");
}
const target = join(root, "public/client-radio/runtime", version);
mkdirSync(target, { recursive: true });
for (const name of [
    "ort-wasm-simd-threaded.mjs",
    "ort-wasm-simd-threaded.wasm",
]) {
    const source = join(pkg, "dist", name);
    if (!existsSync(source))
        throw new Error("Missing required browser runtime asset");
    copyFileSync(source, join(target, name));
}
for (const name of ["LICENSE", "ThirdPartyNotices.txt"]) {
    if (existsSync(join(pkg, name)))
        copyFileSync(join(pkg, name), join(target, name));
}
