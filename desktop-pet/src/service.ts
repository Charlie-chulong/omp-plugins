import path from "node:path";
import { fileURLToPath } from "node:url";
import type { PluginManagementContext, PluginServiceContext } from "@omp-desktop/plugin/server";
import { decodePetImage } from "./images.js";
import { PetLibrary } from "./library.js";
import { petListRpc, petImportRpc, petSelectedRpc } from "./rpc.js";

const menuSegmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
export function compactPetMenuTitle(title: string): string {
  let end = 0, count = 0;
  for (const { segment, index } of menuSegmenter.segment(title)) { if (count++ === 20) return `${title.slice(0, end)}…`; end = index + segment.length; }
  return title;
}

export function registerPetLibrary(
  ctx: Pick<PluginManagementContext, "handle">,
  userDataPath = process.env.OMP_ELECTRON_USER_DATA_DIR,
): PetLibrary {
  if (!userDataPath) throw new Error("Desktop pet requires the local Electron user-data directory.");
  // Installed entries live in dist/{esm,cjs}; source execution uses src.
  const pluginDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), import.meta.url.endsWith(".ts") ? ".." : "../..");
  const library = new PetLibrary({ builtInDirectory: path.join(pluginDirectory, "assets", "pets"), userDataPath, decodeImage: decodePetImage });
  ctx.handle(petListRpc, () => library.list());
  ctx.handle(petImportRpc, ({ directory }) => library.importDirectory(directory));
  ctx.handle(petSelectedRpc, ({ id }) => library.getSelected(id));
  return library;
}

export function manage(ctx: PluginManagementContext): void {
  registerPetLibrary(ctx);
}

export function setup(ctx: PluginServiceContext): void {
  registerPetLibrary(ctx);
}

export default setup;
