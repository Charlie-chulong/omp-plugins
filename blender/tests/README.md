# Tests

A test belongs to the cheapest layer that can catch the defect. Current host tests target the native
OMP ExtensionAPI; backend/tools/routes/catalog/Python/addon regressions remain relevant.

## Unit and integration

- `tests/unit/js`: Vitest pure logic, catalog/router/schema behavior and native host boundary fixtures.
- `tests/unit/python`: pytest, pure Python/addon behavior with bpy stubs; no real Blender claim.
- `tests/integration/js` and `tests/integration/python`: backend HTTP, fake addon transport,
  leases/jobs/selection storage, dispatch and route/catalog behavior.

Unit tests do not start Blender, real networks or a user profile. Integration fixtures own their
servers/temporary data; they do not use a real user GUI. Helpers belong in `tests/helpers`, snapshots
in `tests/fixtures` (`capability.lock.json`, `plan_readonly.baseline.json`). Keep helpers assertion-free.
DSH client/TUI/presenter wiring, obsolete facade exports and old source-only client/docs/release/AGENTS
suites are retired, not current requirements. Preserve real catalog/router/schema execution assertions.

## Actual commands

| Command | Scope |
|---|---|
| `npm test` | All Vitest JS tests; **does not run Python** |
| `npm run test:unit` | Vitest unit |
| `npm run test:integration` | Vitest integration |
| `npm run test:contract` | Vitest contract |
| `npm run test:python` | pytest unit/integration; excludes blender/gui markers by default |
| `npm run test:extension-unit` | Python addon unit slice |
| `npm run check:python-static` | Ruff and scoped pyright |

`PYTHON=/absolute/venv/python` selects Python for `test.mjs`. Dependencies come from
`requirements-dev.txt` and `requirements-typecheck.txt`. See [AGENTS.md](../AGENTS.md) for builds/types.
`node scripts/test.mjs all` is a separate combined runner, not the current npm test alias.

## Real Blender and GUI

Native modules under `tests/e2e/blender/native` execute inside real Blender via `native_runner.py`;
`test_native_e2e.py` is the host launcher. GUI modules under `tests/e2e/gui/native` require a working
window/OpenGL capture, launched by `test_native_gui.py`. Markers `blender`/`gui` are excluded from
normal pytest collection. Select the real Blender runners explicitly:

```sh
DSH_BLENDER_EXE=/absolute/blender npm run test:e2e
DSH_BLENDER_EXE=/absolute/blender npm run test:e2e:gui
```

`test_qc_backend.py` only talks HTTP to a running backend; it can skip when absent and does not prove GUI success. Use the isolated SDK smoke below to verify the bundled Blender extension's fresh install and GUI connection.

## Target SDK installation acceptance

Build first, then point at the target SDK package (containing `dist/node/sdk.mjs` and
`dist/node/plugins.mjs`) and a real Blender executable:

```sh
SDK_ROOT=/absolute/target-sdk DSH_BLENDER_EXE=/absolute/blender npm run smoke:install
```

The smoke packs and installs the release in a temporary profile, registers the six native tools,
loads the bundled skill, and checks the catalog (34 families, 228 ops). It runs a real queued
headless Blender script from a second OMP workspace, checks its geometry and output file, and
verifies that a pre-cancelled call did not enqueue work. A selection must reach only the target
session’s next prompt, once, without submitting a message. Closing one session must not kill the
shared Gateway. Cancellation after dispatch ends the client's wait; it does not terminate a job.

With `SMOKE_GUI=1` and a working display, the same driver installs the extension in an isolated
Blender profile and launches a fresh factory scene. It checks the addon instance and process ID
before editing that scene. The GUI run verifies persistent Python state, native viewport PNG,
and the N-panel operator’s actual selection delivery. `SMOKE_GUI_FRAME_PATH=/absolute/frame.png`
retains that PNG. Without `SMOKE_GUI`, the selection input is an HTTP fixture and no GUI or PNG
result is claimed. No operator or model approval is synthesized and no existing Blender session is used.

## Adding tests

Pick the layer by dependencies, reuse existing helpers, and assert observable behavior. Never add
retry, bare skip or collection overrides to hide a failure. Report the exercised SDK/Blender/display
and exact candidate.
