# `dsh_blender_bridge` — the Blender-side extension bundled with this repository

The Blender extension for [`omp-blender-plugin`](../README.md). Blender still lists it as **DSH Blender Bridge**; no DSH host is required.

**English** | [中文](README.zh.md)

> **Since 3.1 the Blender side is a Blender 4.2 Extension package.** The zip has a single top-level
> `dsh_blender_bridge/` directory containing `blender_manifest.toml`; the legacy single-file
> `dsh_blender_bridge.py` installer is gone. Stop and remove any legacy copy in Blender first, then
> install `dsh_blender_bridge.zip` (see [`../MIGRATIONS.md`](../MIGRATIONS.md)). Upstream
> `MCP for Blender` (module `blender_mcp`) and `blender_mcp_addon` are not supported either.

## What this package is

| Item | Value |
|---|---|
| Package / module | `dsh_blender_bridge.zip` (package root `dsh_blender_bridge/`, with `blender_manifest.toml`) / `dsh_blender_bridge` |
| Source directory | `extension/dsh_blender_bridge/` (`__init__.py` is the entry; subpackages `commands/`, `recorders/`, `assets/`, `integrations/`, `ui/`) |
| Display name | **DSH Blender Bridge** |
| Version / protocol | extension **v2.0.0 / protocol 12** |
| Identifier prefix | `dshbb_` (registered type `bpy.types.dshbb_server`, five `dshbb_use_*` integration switches) |
| Transport | Gateway `127.0.0.1:39877`; the extension dials the Gateway and never listens for inbound connections |
| Command surface | 25 registered commands (18 always-on + 7 integration-gated); see MIGRATIONS for the 3.0 -> 3.1 breaking changes |

## Source and license (GPL-3.0-or-later, upstream MIT)

This package is a **renamed derivative** of [ahujasid/blender-mcp](https://github.com/ahujasid/blender-mcp)
(upstream MIT). The upstream copyright and MIT notice are preserved. The package as a whole is
distributed under **GPL-3.0-or-later** (see the
`license` field in `blender_manifest.toml`, [`LICENSE`](LICENSE), and [`NOTICE`](NOTICE)).

```
# Code created by Siddharth Ahuja: www.github.com/ahujasid © 2025
```

The upstream MIT license requires keeping that copyright line. Both the full GPL text
(`extension/LICENSE`) and the upstream MIT notice (`extension/NOTICE`) are copied into the extension
zip at its package root; the OMP host plugin itself remains BSD-3-Clause (root `LICENSE`).

## Build the zip

The repository commits `extension/dsh_blender_bridge.zip`; rebuild it after changing the sources:

```bash
node scripts/build-extension.mjs          # write extension/dsh_blender_bridge.zip
node scripts/build-extension.mjs --check  # verify the existing zip manifest and versions only
```

The zip contains one package root (`dsh_blender_bridge/`) with `blender_manifest.toml`, `LICENSE`,
`NOTICE` and every `.py` module; it contains no `__pycache__` / `.pyc` files and uses fixed timestamps
so the bytes are reproducible. The build also checks that the manifest, `gateway_schema.py` and
`config/gateway.json` versions agree.

## Install

1. In Blender open `Edit ▸ Preferences ▸ Extensions ▸ Install from Disk...` and choose
   `extension/dsh_blender_bridge.zip` (an extension package, not the directory and not a single `.py`).
   - If an older copy is listed — the legacy single-file add-on with the same module name, or
     `MCP for Blender` / `blender_mcp` / `blender_mcp_addon` — disable and remove it first.
2. Enable **DSH Blender Bridge**.
3. In the 3D Viewport press `N` and find the **DSH Blender Bridge** panel, then connect to the local
   Gateway (`127.0.0.1:39877`).

> The user and the host manage Blender and the Gateway lifecycle: the model surface has no launch tool.
> Start Blender, enable this extension, then use the panel's Connect action. In OMP, `/blender doctor` reports whether the Gateway, extension and Blender are ready.

## Verify

```bash
blender_inspect(command="get_addon_info")     # addon_version should be [2, 0, 0], protocol_version 12
blender_inspect(command="get_activity_state") # idle / human / agent / both
```

Select the objects in Blender and press **Selection → OMP** in the N-panel. In the intended OMP
session, run `/blender selection stage`. The selection is attached once, to your next user message;
the plugin neither edits your draft nor submits a message. Use `/blender selection watch` before
sending from Blender to reserve new selections for that session. Edit-mode mesh components,
pose bones and curve/lattice control points are included under `selection.sub`.

The activity panel is pinned on top (a red warning appears while the agent operates) with a
**Pause AI operations** button. The environment/model-generation parent panels
(Poly Haven / Sketchfab / Poly Pizza; Hyper3D / Hunyuan3D) start collapsed. While paused, the socket only
lets read-only commands through.

## Environment variables (legacy names still work)

The extension dials `ws://127.0.0.1:39877/addon` by default. If OMP uses a different
`DSH_BLENDER_GATEWAY_PORT`, set the matching **Gateway Port** in the Blender extension preferences
or set `DSHBB_GATEWAY_PORT` before launching Blender. Selection sends use the same port unless you
set the scene’s selection Gateway URL or `DSH_BLENDER_BACKEND_URL`.

New names win, old names fall back: `DSHBB_HYPER3D_API_KEY` -> `BLENDERMCP_HYPER3D_API_KEY`, and the
same for `SKETCHFAB` / `POLYPIZZA` / `HUNYUAN3D_*`. Existing legacy variables keep working (key-name
compatibility only; legacy add-ons are still unsupported).
