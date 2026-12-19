import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const directory = fileURLToPath(new URL(".", import.meta.url));
const sharedScript = "scripts/build-desktop-plugins.mjs";
const desktopRoot = [
  process.env.OMP_DESKTOP_ROOT,
  fileURLToPath(new URL("../..", import.meta.url)),
  fileURLToPath(new URL("../../omp-desktop", import.meta.url)),
].filter(Boolean).find(root => existsSync(path.join(root, sharedScript)));
if (!desktopRoot) throw new Error(`Cannot locate ${sharedScript}; set OMP_DESKTOP_ROOT`);

const { build } = createRequire(path.resolve(desktopRoot, sharedScript))("esbuild");
const pluginPath = path.relative(desktopRoot, directory).replaceAll("\\", "/");
const shared = spawnSync(process.execPath, [sharedScript, pluginPath], {
  cwd: desktopRoot,
  stdio: "inherit",
});
if (shared.error) throw shared.error;
if (shared.status !== 0) throw new Error("Desktop pet package build failed");

// Sandboxed preloads can require Electron, but have no CommonJS module global.
const outfile = "dist/cjs/stage-preload.js";
await build({
  absWorkingDir: directory,
  entryPoints: ["src/stage-preload.ts"],
  outfile,
  bundle: true,
  format: "iife",
  platform: "node",
  target: "node22",
  external: ["electron"],
  sourcemap: true,
});

const preloadCode = await readFile(path.join(directory, outfile), "utf8");
if (/\bmodule\b/.test(preloadCode)) throw new Error("Sandboxed stage-preload bundle must not reference CommonJS module");
