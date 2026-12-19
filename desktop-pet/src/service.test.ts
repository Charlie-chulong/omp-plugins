import { afterEach, describe, expect, it, vi } from "vitest";
import type { PluginServiceContext, PluginManagementContext } from "@omp-desktop/plugin/host";
import setup, { compactPetMenuTitle, manage, registerPetLibrary } from "./service.js";

afterEach(() => { vi.unstubAllEnvs(); });

describe("folder pet library RPC", () => {
  it("rejects missing profile context before registering management", () => {
    vi.stubEnv("OMP_ELECTRON_USER_DATA_DIR", "");
    const handle = vi.fn();
    expect(() => manage({ handle } as unknown as PluginManagementContext)).toThrow("user-data directory");
    expect(handle).not.toHaveBeenCalled();
  });

  it("requires a profile even for direct registration", () => {
    expect(() => registerPetLibrary({ handle: vi.fn() }, "")).toThrow("user-data directory");
  });

  it.each([undefined, { declaredCapabilities: ["native.main"], grantedCapabilities: ["native.main"] }])(
    "leaves window and activity ownership to native with installation %j", async (installation) => {
      vi.stubEnv("OMP_ELECTRON_USER_DATA_DIR", "/owned/electron-profile");
      const invoke = vi.fn();
      const methods = new Set<string>();
      const handle = ({ name }: { name: string }) => methods.add(name);
      await setup({ installation, native: { invoke }, handle } as unknown as PluginServiceContext);
      expect(invoke).not.toHaveBeenCalled();
      expect(methods).toEqual(new Set(["pet.list", "pet.import", "pet.selected"]));
    },
  );
});

describe("pet menu", () => {
  it("keeps Chinese and joined emoji graphemes intact with bounded menu labels", () => {
    expect(compactPetMenuTitle("中文".repeat(10))).toBe("中文".repeat(10));
    expect(compactPetMenuTitle("👨‍👩‍👧‍👦".repeat(21))).toBe(`${"👨‍👩‍👧‍👦".repeat(20)}…`);
  });
});
