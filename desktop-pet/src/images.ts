import sharp from "sharp";
import type { PetLibraryOptions } from "./library.js";

const imageOptions = { limitInputPixels: 4096 * 4096 };

export const decodePetImage: PetLibraryOptions["decodeImage"] = async (data, crop) => {
  const image = sharp(data, imageOptions);
  const { data: bitmap, info } = await image.toColourspace("srgb").ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const preview = await image.extract({ left: crop.x, top: crop.y, width: crop.width, height: crop.height }).png().toBuffer();
  return { width: info.width, height: info.height, bitmap, preview };
};
