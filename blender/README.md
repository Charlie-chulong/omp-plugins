# OMP × Blender

[简体中文](docs/zh/README.md)

`omp-blender-plugin@3.1.0-alpha.1` connects an OMP Desktop conversation to Blender. An agent can inspect an open scene, capture a viewport frame, and run modeling operations against it. Without a GUI, it can submit a fresh background Blender job and collect its logs and artifacts. The two modes do not share a Python kernel.

## Install locally

In an OMP Desktop checkout, install workspace dependencies from the **Desktop repository root**, then build the native session plugin:

```sh
npm install
npm run build -w omp-blender-plugin
```

Install `plugins/blender` as a local **OMP session extension**, rather than as a Desktop UI plugin. Use Node.js **24.9** or later to build. If only the `omp-plugins` repository is checked out, build the package from its own directory with `npm ci --ignore-scripts --legacy-peer-deps && npm run build`.

1. In the OMP Desktop plugin manager, install the **absolute local package directory** containing `package.json` and `lib/index.js`. Reload the extension in the target conversation. With the host's Node SDK, the equivalent is `runNodePluginCommand(['plugin', 'install', absoluteRoot, '--json'])`. This is a host API, not a shell command. No profile, host checkout, or separate skill installation is required.
2. In that conversation, enter `/blender status` and `/blender doctor`. Check that `blender-modeling` is available. Native commands and skill discovery verify host loading, not a connection to Blender.
3. For GUI work, use Blender 4.2 or newer (the extension manifest minimum). In **Preferences > Extensions > Install from Disk**, select this package's [`extension/dsh_blender_bridge.zip`](extension/dsh_blender_bridge.zip), enable it, and click **Connect** in the 3D View's `N` sidebar. Restart Blender after replacing an older bridge. Keep unrelated add-ons enabled. For headless-only work, configure the Blender executable; no Blender extension is needed.

This is a local-directory installation, not an instruction to fetch an npm release or the upstream DSH plugin.

## Verify the route you will use

| Route | Check | What counts as evidence |
|---|---|---|
| GUI | `curl -sS http://127.0.0.1:39877/doctor` | `addon.kind` is `ok`: the Gateway reached Blender. `/health` alone only checks the Gateway. |
| GUI image | Run `blender_session(action="attach", instance_id="<your instance id>")`, then `blender_see(viewpoint="viewport")`. | The selected session returns a native image; check that the image is visible in OMP if display is part of acceptance. |
| Headless job | `blender_run(action="submit", kind="headless", script="print('omp-blender-ok')")`; use the returned ID for `wait` and `collect`. | The job completes and its collected log contains `omp-blender-ok`. GUI doctor need not pass without an add-on. |

The only inbound endpoint is the loopback Gateway, `127.0.0.1:39877` by default. OMP uses HTTP; the Blender extension dials the same port at `/addon` over WebSocket. If you change the port, configure both ends. Do not expose the Gateway to the network.

## Six tools

| Tool | Use it for |
|---|---|
| `blender_session` | List, attach to, and inspect sessions; manage ownership, scoped grants and transactions. Virtual GUI startup needs capability checks and human consent. |
| `blender_op` | Discover the catalog (`op="catalog"`: 34 families / 228 operations) and run modeling, audit, export and delivery operations. |
| `blender_py` | Run Python with a persistent kernel in a ready GUI session; optionally return a frame. |
| `blender_see` | Capture a GUI viewport, camera frame, custom angle or fixed-view sequence. |
| `blender_run` | Submit render or headless jobs, inspect queue state, wait, collect, cancel or tune. |
| `blender_inspect` | List and run the add-on's permitted read-only commands. |

Attach to the intended instance. Respect human pause, session ownership, delegated write scope, and human edits. A selection snapshot is not a write grant. A client timeout is not evidence of cancellation; inspect the original job before retrying.

## Send a selection to one conversation

1. Select objects, a collection, or edit/pose elements in Blender and use the bridge panel's **send selection** or **send collection** button.
2. In the intended OMP conversation, run `/blender selection stage`. To designate that conversation as the exclusive automatic recipient instead, run `/blender selection watch` before pressing the Blender button.
3. Send your own next prompt (for example, “Describe these objects”). OMP delivers the snapshot once as a `blender-selection` custom message. Nothing is written to a draft or sent on your behalf.

`/blender selection show` shows local staging; `clear` discards it and `unwatch` releases automatic receipt. Object names and components describe capture time: inspect again before editing. Closing a conversation does not terminate the shared Gateway or other users' jobs.

## Guides and development

- [Operating guide](docs/操作教程.md) · [Configuration](docs/配置参考.md) · [Deployment and verification](docs/部署SOP.md)
- [Modeling skill](skills/blender-modeling/README.md) · [Architecture](docs/architecture.md) · [Host contract](docs/宿主集成-接口契约.md) · [Upgrading](MIGRATIONS.md) · [Release history](CHANGELOG.md)
- [Contributing](CONTRIBUTING.md) · [Security policy](SECURITY.md). For development, `npm run setup:dev` prepares the Python venv with `pytest`; `PYTHON` selects an alternate interpreter. See the [command table](AGENTS.md#1-commands-single-source) and [test guide](tests/README.md). Do not edit generated `lib/`.

## License and attribution

The host plugin is [BSD-3-Clause](LICENSE). The Blender extension is [GPL-3.0-or-later](extension/LICENSE) and preserves the [upstream notices](extension/NOTICE). The modeling skill is [MIT](skills/blender-modeling/LICENSE); see its [NOTICE](skills/blender-modeling/NOTICE.md). Blender is a trademark of the Blender Foundation. The original project accepts [support on Afdian](https://afdian.com/a/sixtysevenlf).
