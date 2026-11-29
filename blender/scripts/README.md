# scripts/ — developer tooling

This directory is the project's **engineering tool layer**. It is not product code and is not included in the
npm package. npm scripts in package.json call these files; tests live under tests/.

## Rules for new scripts

1. Name checkers check-<topic>.mjs, test runners test*.mjs, build steps build-*.mjs.
2. Exit 0 only on success; exit non-zero on failure. Write failures to stderr.
3. Do not write product files; temporary output goes under coverage/ or an OS temp directory.
4. Register the script in package.json or in an existing composed check. A script with no caller is dead.
5. Add one row to the table below with its caller and side effects.
6. Bootstrap scripts (build.mjs, typecheck.mjs, test.mjs, ensure-build.mjs) stay JavaScript. Do not make
   them TypeScript or import a compiled artifact before the build exists.

## Script inventory

### Build and packaging

| Script           | Purpose                                                                                      | Main caller                                | Writes                                                                    |
| ---------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------- |
| build.mjs        | Compile the standalone Gateway and the native OMP extension via tsc                          | npm run build / build:host / build:runtime | lib/                                                                      |
| build-extension.mjs  | Build and verify the extension zip                                                               | npm run build:extension / check:extension          | extension zip                                                                 |
| ensure-build.mjs | Ensure lib/ exists and is fresh before tests/checks                                          | imported by checkers and test helpers      | lib/                                                                      |
| gen-routes.mjs   | Generate the plan routing tables from config/routing.json                                     | npm run build                              | runtime and extension route tables                                      |
| build-win-helper.mjs | Build and self-test the Windows hidden-desktop helper with MSVC; Windows only | npm run build:win-helper / Windows CI | tools/win-hidden-desktop/out/ |
| check-win-helper.mjs | Verify the staged helper's version, source commit, source/protocol, and sha256 against HEAD, then optionally that npm pack includes it | npm run check:win-helper / Windows CI / Manual CD | none (reads vendor/win-hidden-desktop) |

### Test entry points

| Script                    | Purpose                                                                          | Main caller               | Writes                |
| ------------------------- | -------------------------------------------------------------------------------- | ------------------------- | --------------------- |
| test.mjs                  | One entry for unit, integration, contract, python, extension-unit and e2e modes      | npm test / test:*         | none (test temp dirs) |
| install-smoke.mjs         | Pack and install in a clean prefix, then verify the native OMP SDK and Blender | npm run smoke:install     | temporary package, profile, and runtime |
| smoke-driver.mjs          | Exercise the packaged OMP extension against an isolated Gateway and Blender    | install-smoke.mjs         | isolated Blender assets and report output |
| python_function_budget.py | Emit Python function line counts as JSON; invoked by the function-budget checker | check-function-budget.mjs | stdout only           |

### Quality gates

| Script                      | Purpose                                                                      | Main caller                                  | Writes                                   |
| --------------------------- | ---------------------------------------------------------------------------- | -------------------------------------------- | ---------------------------------------- |
| check-any.mjs               | Explicit-any AST gate                                                        | npm run lint / check:any                     | stdout only                              |
| check-build.mjs             | Verify the native extension and Gateway artifacts and six tool entry points | npm run check:build                          | stdout only                              |
| check-coverage.mjs          | Check collected coverage reports                                             | manual: node scripts/check-coverage.mjs     | stdout only                              |
| check-doc-paths.mjs         | Check doc links, commands, inbound links and nonexistent path refs; --enforce ratchets against config/doc-links-baseline.json (orphan list intentionally empty) | npm run check:doc-paths / check:finalization | stdout only |
| check-exceptions.mjs        | Validate config/exceptions.json: kind enum, path exists, owned and unexpired | npm run lint / check:exceptions              | stdout only                              |
| check-ports.mjs             | Reject the legacy 9877 Gateway default in current docs/config; tests, archives and migration history are exempt | npm run lint | stdout only |
| check-routes.mjs            | Assert the generated route tables match config/routing.json byte for byte    | npm run check:routes                         | stdout only                              |
| check-function-budget.mjs   | File and function line budgets; 80-120 line functions register in config/function-budget-allowlist.json | check:function-budget / check:finalization | stdout only |
| check-git-hygiene.mjs       | Ensure lib/ is untracked; requires a git checkout                            | npm run check:git-hygiene / CI               | stdout only                              |
| check-import-boundaries.mjs | Layer boundaries for host, runtime and addon                                 | check:finalization                           | stdout only                              |
| check-no-shims.mjs          | No flat compatibility shims or retired dual-entry files; config/facades.json lists registered public facades | check:finalization | stdout only |
| check-parity.mjs            | Compare with the original Blender Git history. In the workspace, set `DSH_PARITY_REPOSITORY` to that checkout. | npm run test:parity | stdout only |
| check-python-static.mjs     | Ruff baseline plus pure-logic pyright                                        | npm run check:python-static                  | stdout only                              |
| check-runtime-layout.mjs    | modules.json is the only Python module map; every module resolves            | check:finalization                           | stdout only                              |
| check-structure.mjs         | Entry/file map, module budgets and import cycles                             | npm run check:structure / check:finalization | stdout only                              |

### Typecheck and development utilities

| Script          | Purpose                                                                                       | Main caller                     | Writes                                |
| --------------- | --------------------------------------------------------------------------------------------- | ------------------------------- | ------------------------------------- |
| setup-dev.mjs   | Prepare Python tooling and check Node dependencies. In Desktop, use the root npm install. | npm run setup:dev | .venv/ and, only in a standalone checkout, node_modules/ |
| typecheck.mjs   | Reproducible tsc lookup and typecheck entry                                                   | npm run typecheck / typecheck:* | lib/runtime when build is requested   |
| sync_counts.mjs | Refresh catalog counts in display text; --dry reports drift                                   | manual plus single-source test  | docs/AGENTS text (normal mode)        |

## Checked scripts and type coverage

The following scripts are included in tsconfig.scripts.json and run through npm run typecheck:scripts:

- check-coverage.mjs
- check-structure.mjs

They use // @ts-check and JSDoc at dynamic boundaries. The config starts with strict disabled so the
existing JavaScript can be checked without a mass rewrite; the next tightening step is to enable
strictNullChecks and noImplicitAny file by file. Do not add // @ts-nocheck to make this pass.

Build/test bootstrap scripts intentionally stay out of this config.
