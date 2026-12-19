import { createHash, randomUUID } from "node:crypto";
import { lstat, mkdir, open, readdir, realpath, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  MAX_PET_IMAGE_BYTES,
  MAX_PET_MANIFEST_BYTES,
  parsePetManifest,
  validatePetSheet,
} from "./manifest.js";
import type { PetDescriptor, PetManifest } from "./types.js";

const PET_ID = /^[a-z0-9][a-z0-9-]{0,80}$/;

interface PetEntry {
  descriptor: PetDescriptor;
  manifest: PetManifest;
  spritePath: string;
  spriteDigest: string;
}

export interface PetLibraryOptions {
  builtInDirectory: string;
  userDataPath: string;
  decodeImage(data: Buffer, crop: { x: number; y: number; width: number; height: number }): { width: number; height: number; bitmap: Buffer; preview: Buffer } | Promise<{ width: number; height: number; bitmap: Buffer; preview: Buffer }>;
}

async function readRegularFile(
  filePath: string,
  maximumBytes: number,
  archiveMember = false,
): Promise<Buffer> {
  const info = await lstat(filePath);
  if (!info.isFile() || info.isSymbolicLink() || info.size > maximumBytes) {
    throw new TypeError(
      `Pet file must be a regular file no larger than ${maximumBytes} bytes: ${path.basename(filePath)}`,
    );
  }
  const file = await open(filePath, "r");
  try {
    const openedInfo = await file.stat();
    if (
      !openedInfo.isFile() ||
      openedInfo.size > maximumBytes ||
      (!archiveMember && (openedInfo.ino !== info.ino || openedInfo.dev !== info.dev))
    ) {
      throw new TypeError("Pet file changed while it was being opened.");
    }
    const data = await file.readFile();
    if (data.length > maximumBytes) throw new TypeError("Pet file grew beyond its permitted size.");
    return data;
  } finally {
    await file.close();
  }
}

async function readPetEntry(directory: string, id: string, builtIn: boolean, decodeImage: PetLibraryOptions["decodeImage"]): Promise<PetEntry> {
  const directoryInfo = await lstat(directory);
  if (!directoryInfo.isDirectory() || directoryInfo.isSymbolicLink()) {
    throw new TypeError("Pet packages must be regular directories, not symbolic links.");
  }
  const root = await realpath(directory);
  // Electron extracts ASAR members for open(); their physical inode differs
  // from lstat()'s virtual identity. Only bundled, immutable assets use this path.
  const archiveMember = builtIn && root.includes(`.asar${path.sep}`);
  const manifestData = await readRegularFile(
    path.join(root, "pet.json"),
    MAX_PET_MANIFEST_BYTES,
    archiveMember,
  );
  const manifest = parsePetManifest(JSON.parse(manifestData.toString("utf8")) as unknown);
  const spritePath = path.join(root, manifest.spritesheet);
  if (path.dirname(await realpath(spritePath)) !== root) {
    throw new TypeError("Pet spritesheet must remain inside its package directory.");
  }
  const spriteData = await readRegularFile(spritePath, MAX_PET_IMAGE_BYTES, archiveMember);
  const { width, height } = validatePetSheet(spriteData, manifest);
  const image = await decodeImage(spriteData, { x: 0, y: manifest.animations.idle.row * manifest.frameHeight, width: manifest.frameWidth, height: manifest.frameHeight });
  if (image.width !== width || image.height !== height) throw new TypeError("Pet spritesheet is not a decodable PNG.");
  const bitmap = image.bitmap;
  let visible = false;
  let transparent = false;
  for (let index = 3; index < bitmap.length && (!visible || !transparent); index += 4) {
    visible ||= bitmap[index] !== 0;
    transparent ||= bitmap[index] < 255;
  }
  if (!visible || !transparent) {
    throw new TypeError(
      "Pet spritesheet must contain visible artwork on a transparent background.",
    );
  }
  const spriteDigest = createHash("sha256").update(spriteData).digest("hex");
  return {
    descriptor: {
      id,
      name: manifest.name,
      description: manifest.description ?? "",
      builtIn,
      spriteUrl: `data:image/png;base64,${spriteData.toString("base64")}`,
      previewUrl: `data:image/png;base64,${image.preview.toString("base64")}`,
      frameWidth: manifest.frameWidth,
      frameHeight: manifest.frameHeight,
      sheetWidth: width,
      sheetHeight: height,
      animations: manifest.animations,
      ...(manifest.bubble ? { bubble: manifest.bubble } : {}),
    },
    manifest,
    spritePath,
    spriteDigest,
  };
}

export class PetLibrary {
  private readonly entries = new Map<string, PetEntry>();
  private readonly customDirectory: string;

  constructor(private readonly options: PetLibraryOptions) {
    this.customDirectory = path.join(options.userDataPath, "pets");
  }

  async list(): Promise<PetDescriptor[]> {
    const nextEntries = new Map<string, PetEntry>();
    const builtIns = await readdir(this.options.builtInDirectory, { withFileTypes: true });
    for (const entry of builtIns) {
      if (!entry.isDirectory() || !PET_ID.test(entry.name)) continue;
      const directory = path.join(this.options.builtInDirectory, entry.name);
      try {
        nextEntries.set(entry.name, await readPetEntry(directory, entry.name, true, this.options.decodeImage));
      } catch (error) {
        // A broken optional skin must not hide the default pet or the custom library.
        if (entry.name === "iris") throw error;
      }
    }
    await mkdir(this.customDirectory, { recursive: true });
    const directories = await readdir(this.customDirectory, { withFileTypes: true });
    for (const entry of directories) {
      if (nextEntries.has(entry.name) || !PET_ID.test(entry.name)) continue;
      if (entry.isSymbolicLink())
        throw new TypeError(`Custom pet ${entry.name} is a symbolic link.`);
      if (!entry.isDirectory()) continue;
      try {
        nextEntries.set(
          entry.name,
          await readPetEntry(path.join(this.customDirectory, entry.name), entry.name, false, this.options.decodeImage),
        );
      } catch (error) {
        throw new TypeError(
          `Cannot load custom pet ${entry.name}: ${error instanceof Error ? error.message : String(error)}`,
          { cause: error },
        );
      }
    }
    this.entries.clear();
    for (const [id, entry] of nextEntries) this.entries.set(id, entry);
    return this.cachedDescriptors();
  }

  cachedDescriptors(): PetDescriptor[] {
    return [...this.entries.values()].map(({ descriptor }) => descriptor).sort((a, b) => {
      if (a.builtIn !== b.builtIn) return a.builtIn ? -1 : 1;
      if (!a.builtIn) return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
      return Number(b.id === "iris") - Number(a.id === "iris") || a.id.localeCompare(b.id);
    });
  }

  async getSelected(id: string): Promise<PetDescriptor> {
    if (!PET_ID.test(id)) throw new TypeError("Invalid selected pet ID.");
    let entry = this.entries.get(id);
    if (!entry) {
      const builtInPath = path.join(this.options.builtInDirectory, id);
      const builtIn = !!(await lstat(builtInPath).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
        return null;
      }));
      try {
        const directory = builtIn ? builtInPath : path.join(this.customDirectory, id);
        entry = await readPetEntry(directory, id, builtIn, this.options.decodeImage);
      } catch (error) {
        if (error instanceof Error && "code" in error && error.code === "ENOENT")
          throw new TypeError(
            `Selected pet ${id} is no longer available. Refresh the pet library and choose an available pet.`,
            { cause: error },
          );
        throw error;
      }
      this.entries.set(id, entry);
    }
    return entry.descriptor;
  }

  async importDirectory(directory: string): Promise<PetDescriptor> {
    if (typeof directory !== "string" || !directory.trim())
      throw new TypeError("Choose a pet package directory.");
    const id = randomUUID();
    const source = await readPetEntry(directory, id, false, this.options.decodeImage);
    const spriteData = await readRegularFile(source.spritePath, MAX_PET_IMAGE_BYTES);
    if (createHash("sha256").update(spriteData).digest("hex") !== source.spriteDigest) {
      throw new TypeError("Pet spritesheet changed during import.");
    }
    await mkdir(this.customDirectory, { recursive: true });
    const temporaryDirectory = path.join(this.customDirectory, `.import-${id}`);
    const destination = path.join(this.customDirectory, id);
    await mkdir(temporaryDirectory);
    try {
      await writeFile(
        path.join(temporaryDirectory, "pet.json"),
        `${JSON.stringify({ ...source.manifest, spritesheet: "sprites.png" }, null, 2)}\n`,
      );
      await writeFile(path.join(temporaryDirectory, "sprites.png"), spriteData);
      await rename(temporaryDirectory, destination);
    } catch (error) {
      await rm(temporaryDirectory, { recursive: true, force: true });
      throw error;
    }
    const installed = await readPetEntry(destination, id, false, this.options.decodeImage);
    this.entries.set(id, installed);
    return installed.descriptor;
  }
}

