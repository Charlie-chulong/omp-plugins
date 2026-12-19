import sharp from "sharp";
import { expect, it } from "vitest";
import { decodePetImage } from "./images.js";

it("decodes grayscale artwork into RGBA instead of interpreting luminance as alpha", async () => {
  const input = await sharp(Buffer.alloc(16 * 16, 128), { raw: { width: 16, height: 16, channels: 1 } }).toColourspace("b-w").png().toBuffer();
  const decoded = await decodePetImage(input, { x: 0, y: 0, width: 16, height: 16 });
  expect([...decoded.bitmap.subarray(0, 4)]).toEqual([128, 128, 128, 255]);
});
