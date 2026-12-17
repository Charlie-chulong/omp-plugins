import { z } from "zod";
import { DEFAULT_WALLPAPER_CONFIGURATION } from "./source.js";

export const WallpaperConfigSchema = z.strictObject({
  source: z.enum(["none", "file", "url"]).default(DEFAULT_WALLPAPER_CONFIGURATION.source),
  candidateId: z.uuid().nullable().default(DEFAULT_WALLPAPER_CONFIGURATION.candidateId),
  url: z.string().nullable().default(DEFAULT_WALLPAPER_CONFIGURATION.url),
  opacity: z.number().min(0).max(1).default(DEFAULT_WALLPAPER_CONFIGURATION.opacity),
});
export const wallpaperBuiltin = {
  id: "wallpaper",
  version: "0.7.10",
  capabilities: ["storage.scoped", "wallpaper.media", "ui.background", "ui.settings"],
  defaultEnabled: false,
  defaultConfig: DEFAULT_WALLPAPER_CONFIGURATION,
  configSchema: WallpaperConfigSchema,
} as const;
export default wallpaperBuiltin;
