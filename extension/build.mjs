// Builds the extension into dist/ (or dist-e2e/ with --e2e).
import { build as viteBuild } from "vite";
import react from "@vitejs/plugin-react";
import * as esbuild from "esbuild";
import { cpSync, readFileSync, writeFileSync } from "node:fs";

const e2e = process.argv.includes("--e2e");
const outDir = e2e ? "dist-e2e" : "dist";

await viteBuild({
  configFile: false,
  base: "./",
  plugins: [react()],
  build: { outDir, emptyOutDir: true, rollupOptions: { input: "panel.html" } },
});

// The service worker and content script must each be a single classic script.
await esbuild.build({
  entryPoints: { background: "src/background/index.ts", content: "src/content/index.ts" },
  bundle: true,
  format: "iife",
  target: "chrome120",
  outdir: outDir,
});

cpSync("public", outDir, { recursive: true });

if (e2e) {
  // Automated tests can't click the toolbar icon to grant activeTab, so the test build
  // gets standing access to the local fixture server. Never ship this build.
  const path = `${outDir}/manifest.json`;
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  manifest.host_permissions.push("http://localhost/*");
  writeFileSync(path, JSON.stringify(manifest, null, 2));
}
