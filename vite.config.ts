// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// Never set ssr.external or resolve.external: the Worker has no runtime module resolution, so
// the build fails. Never add compression (compressPublicAssets, vite-plugin-compression):
// hosting already compresses at the edge.
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { fileURLToPath } from "node:url";
import { defineConfig } from "@lovable.dev/vite-tanstack-config";

/**
 * Runs our startup plugin when the server process starts (see src/nitro/runtime.ts): Nitro loads
 * the app itself lazily on the first request, and the Windows service never makes one.
 * The Lovable config forwards these options verbatim to nitro(); its type only names a few keys.
 */
const nitroBoot = {
  preset: "node-server",
  output: { dir: "build/web" },
  plugins: [fileURLToPath(new URL("./src/nitro/runtime.ts", import.meta.url))],
};

export default defineConfig({
  // The portable app runs on Node (Tauri sidecar), not Cloudflare.
  nitro: nitroBoot as unknown as { preset?: string },
  vite: {
    server: {
      watch: {
        ignored: [
          "**/src-tauri/**",
          "**/build/**",
          "**/release/**",
          "**/portable/**",
          "**/.data*/**",
          "**/tools/**",
        ],
      },
    },
  },
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
});
