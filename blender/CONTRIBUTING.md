# Contributing to OMP × Blender

[简体中文](docs/zh/CONTRIBUTING.md)

Thanks for taking the time to help. This project gives AI agents a direct, verifiable interface to a live
Blender session. Issues and pull requests are welcome in **English or Chinese**.

Before you start, read [README.md](README.md) (or [docs/zh/README.md](docs/zh/README.md)) and [AGENTS.md](AGENTS.md).
AGENTS.md explains how the pieces fit together, what "installed correctly" means, and where the canonical
commands live.

## Ways to contribute

- **Bug reports** with a reproduction, the exact version from `package.json`, and the output of the
  `doctor` endpoint.
- **Documentation**: both READMEs, `docs/`, the architecture guide, and the bundled skill under
  `skills/blender-modeling/`. The Chinese user guides stay Chinese; AI-facing docs stay English.
- **Tests**: a failing test that reproduces a real bug is more valuable than a fix without one.
- **Code**: `src/` (TypeScript host), `runtime/` (backend), `extension/` (Blender side).

## Before you open an issue

1. Search existing issues and the troubleshooting section of the README.
2. Reproduce on the latest release, not on an old tag.
3. **Security issues go to [SECURITY.md](SECURITY.md)**, never to a public issue.

For anything larger than a bug fix — a new tool, a protocol change, a new dependency — open an issue first
so the shape can be agreed before you spend time on the implementation.

## Development setup

Requirements:

- Node.js **24.9** or newer for development and tests; CI runs on Node 24.
- Blender **4.2 or newer** (extension manifest minimum). GUI mode needs the bundled addon; headless mode only needs the executable.
- Python **3.11+**; `npm run setup:dev` creates `.venv` and installs the Python test stack.
  Tests auto-detect `.venv`; point `PYTHON` at another interpreter only when needed
  (`PYTHONIOENCODING=utf-8` and `PYTHONUTF8=1` on Windows).
- An OMP host with native extension support for installation checks. A host checkout is not a build dependency.

From the local native OMP checkout:

    npm run setup:dev

`npm run setup:dev` finds Python 3.11+, creates or reuses `.venv`, and installs both sets of Python test requirements. In Desktop, run `npm install` from the workspace root first. In a standalone checkout the script can install the local npm dependencies. `--check` verifies without writing; `--force` recreates the venv and reinstalls npm dependencies only outside Desktop. Generated directories stay out of Git.

The build, typecheck, test, lint, and package commands are defined once in
[AGENTS.md §1](AGENTS.md#1-commands-single-source). Use those commands; do not copy variants from older
documents. A normal clone no longer ships `lib/`: build it before running the backend locally.

Blender side: install the addon package from this checkout’s `extension/dsh_blender_bridge.zip`, enable it, and click **Connect**. The
installation is good checked per route: HTTP `/doctor` reports `addon.kind="ok"` and an attached GUI returns a native image, or `blender_run` completes a headless job with the expected log.

## Repository layout

| Path | What it is |
|---|---|
| `src/` | TypeScript source for the plugin host side, split into tools, host, plan, and contracts |
| `lib/` | Build output — generated, never committed after 3.0.0, never hand-edited |
| `runtime/` | Backend: engine, server, catalog, worker, headless runner, Python domains |
| `extension/` | The Blender addon package — the only supported addon |
| `skills/` | The bundled `blender-modeling` skill, registered automatically |
| `tests/` | Unit, integration, and end-to-end layers; see [tests/README.md](tests/README.md) |
| `scripts/` | Developer build/check/test tooling; see [scripts/README.md](scripts/README.md) |
| `docs/` | Installation, configuration, modeling, and architecture guides |

## Tests

The layers and their commands are described in [tests/README.md](tests/README.md). Run the layer that
matches your change while iterating, and the full pull-request gate before opening a pull request. Most
tests need neither Blender nor a GUI; the end-to-end layer does, and it runs on labels and release
candidates rather than on every pull request.

A test that fails is information. Do not add a skip, a retry, or a looser assertion to make it pass; fix
the cause or report it. Flaky tests need an issue, an owner, and an expiry date.

## Changing the catalog

The catalog in `runtime/` is the single source of truth for families, operations, and counts. After
changing it, regenerate the counts and the capability lock with the commands in AGENTS.md §1, then run the
contract tests. Explain in the pull request why the lock changed; never hand-edit the lock file.

## Pull requests

- One logical change, one task. Keep unrelated formatting out of the diff.
- Conventional commit subjects: `feat:`, `fix:`, `docs:`, `test:`, `perf:`, `chore:`.
- In a pull request, include scope, test evidence, risks, rollback steps, and required disclosures.
- If the pull request fully resolves an issue, add `Fixes #123` to the description (one keyword per issue); GitHub closes the issue when the PR is merged into the default branch (`main`). Use `Refs #123` for partial or related work. Keep the keyword in the PR description, not in a comment or code block.
- Keep [README.md](README.md) and [docs/zh/README.md](docs/zh/README.md) in sync, and the same for
  [CONTRIBUTING.md](CONTRIBUTING.md) and [docs/zh/CONTRIBUTING.md](docs/zh/CONTRIBUTING.md). They are two versions
  of one document, not independent pages.
- Update [CHANGELOG.md](CHANGELOG.md) under the next version heading, and [MIGRATIONS.md](MIGRATIONS.md)
  for any breaking change.
- Read [docs/architecture.md](docs/architecture.md) before changing a boundary or contract.
- Disclose AI assistance in both the commit trailer and the pull request; see AGENTS.md §6.
- Do not commit `node_modules`, virtualenvs, `__pycache__`, `.tgz` artifacts, or symlinks to
  dependencies. Keep a review-sized diff: the target is at most 400 changed lines per pull request.

## Release process

The release flow is owned by the release checklist and by [docs/architecture.md](docs/architecture.md). In short: verify the release gates, bump the version in
`package.json` and `PLUGIN_VERSION` in the same change, let `prepack` build `lib/`, attach the extension zip
and the npm tarball to the release, and rehearse the rollback before tagging. The detailed checklist is
kept in the local refactor workspace, not in this repository.

### Release authorization

This workspace does not ship a standalone release workflow. A successful local install or smoke check is not evidence that a tag, npm package, or GitHub release exists.

## License

The host plugin and repository code are [BSD-3-Clause](LICENSE). The bundled Blender extension under
[`extension/`](extension/) is GPL-3.0-or-later (see [extension/LICENSE](extension/LICENSE)) because it is a
derivative of an MIT-licensed upstream (attribution in [extension/NOTICE](extension/NOTICE)). By contributing
you agree that your contribution is licensed under the license of the component you modify. Be respectful and
assume good faith; disagreements about design are fine, personal attacks are not.