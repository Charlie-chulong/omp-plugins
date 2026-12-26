# omp-plugins

Optional folder-installed plugins and source examples for [OMP Desktop](https://github.com/iris-cat-dev/omp).

Contributing: [插件开发与验收规范（简体中文）](CONTRIBUTING.md)

- [agent-speed/](agent-speed/README.md): native local monitor, floating orbs, history, pricing, and leaderboards.
- [wallpaper/](wallpaper/README.md): wallpaper selection, loading, and transparency.
- [desktop-pet/](desktop-pet/README.md): desktop pet, authoring workflow, and bundled Iris assets.
- [qqbot/](qqbot/README.md): QQ gateway, account UI, agent conversations, image quotas, and external game integration.
- [schedules/](schedules/README.md): scheduled agents, existing-agent heartbeats, run history, and multi-host management.
- [blueprint-canvas/](blueprint-canvas/README.md): Infinite Canvas workspace panel for runnable node graphs and image-fed agent turns.
- [vibe-learning/](vibe-learning/README.md): Pick a local Desktop project, then learn with illustrated answers and teach-back using the built-in OMP agent.
- [blender/](blender/README.md): native OMP session tools for Blender viewport capture, modeling, selection handoff, and headless jobs.
- [QQ Ask Notifier](ask-notifier/README.md): optional Windows QQ reminders for questions, plan reviews, and other decisions awaiting your input, with phone, Pad, or both-device delivery.
- [windows-chat-share/](windows-chat-share/README.md): optional Windows plugin that adds explicitly shared ZIPs to the selected OMP conversation draft.
- [prompt-library/](prompt-library/README.md): local prompt library with instant search, template filling, composer attachments, and portable backups. Run `npm install && npm run build` in `prompt-library/` without a Desktop checkout.
- `examples/`: Catppuccin, Linear attachments, and the local counter plugin.

## Build in a Desktop checkout

Desktop pins this repository as its root `plugins/` Git submodule and includes its packages in npm workspaces. Desktop UI plugins use the shared SDK in `packages/plugin`, not a second copy. Keep their exact `@omp-desktop/plugin` peer versions aligned with that package (currently `0.7.15`), and update Desktop's root `package-lock.json` when plugin workspaces or their dependencies change.

From the Desktop checkout root:

```sh
git submodule update --init --recursive
npm install
npm run build:plugin
node plugins/agent-speed/build.mjs
node scripts/build-desktop-plugins.mjs plugins/wallpaper plugins/desktop-pet
node plugins/qqbot/build.mjs
node plugins/schedules/build.mjs
npm run build --workspace=omp-blender-plugin
npx tsc --noEmit -p packages/plugin/tsconfig.examples.json
```

Source-plugin examples use an id-only `omp-plugin.json` and import `@omp-desktop/plugin` or `@omp-desktop/plugin/server`. Load them from `plugins/examples/<name>` in Desktop.

Plugin callbacks access the host through `context.omp`; React surfaces use `useOmp()`. The client SDK exposes `OmpApi`, `OmpAgent`, `createOmpApi()` and `createOmpClient()`. Host-launched plugin workers/helpers and the Desktop development launcher use `OMP_ELECTRON_USER_DATA_DIR` to select the user-data directory. Plugin hosts and callers must use these names together; obsolete aliases are not provided.

Blender is an OMP **session** extension (`omp.extensions`), not a Desktop UI or native-main plugin (`ompDesktop`). Build it from this checkout with `npm run build -w omp-blender-plugin`, then install the local `plugins/blender` directory through OMP's native plugin manager. See the [Blender install and upgrade guide](blender/docs/zh/README.md) for the companion Blender extension.

Commit and push changes here before updating Desktop's submodule pointer. Generated `dist/` and `node_modules/` directories stay out of this repository.

## Windows chat-share receiver qualification

`windows-chat-share/windows/` builds the standalone x64 receiver, displayed as **OMP** in the Windows Share Sheet. It saves one explicitly shared ZIP of up to 50 MiB to the test profile, without extracting it or sending a message. Install the [companion OMP plugin](windows-chat-share/README.md) to select that ZIP from a conversation's attachment picker.

From a Visual Studio 2022 x64 Native Tools prompt with the Windows SDK, build both the executable and its external-location MSIX with an approved code-signing certificate in `CurrentUser\My`. The script only publishes its output after verifying both signatures. Use a fresh or empty directory:

```powershell
powershell.exe -NoProfile -File plugins/windows-chat-share/windows/build.ps1 `
  -OutputDirectory $ReceiverDir -SigningThumbprint $SigningThumbprint -PluginVersion 0.1.0
```

Qualify the receiver only in a disposable Windows VM or dedicated Windows test user. `$ReceiverDir` is `<test profile>\desktop-plugins\data\windows-chat-share\native\receiver`. Follow [Microsoft's external-location registration instructions](https://learn.microsoft.com/en-us/windows/apps/desktop/modernize/grant-identity-to-nonpackaged-apps). For a manual test, `enabled.txt` in the receiver directory contains two UTF-8 lines: the absolute path to the isolated OMP executable and the absolute path of its test profile. Share a synthetic ZIP from Explorer first, then share a synthetic conversation from the exact WeChat version under test. WeChat qualifies only if the menu shows **OMP** and the receive directory contains the ZIP with the expected test content. Remove the test registration when finished.

## License

AGPL-3.0-or-later, except components carrying their own license. `qqbot/LICENSE` retains its MIT license; see [Blender licensing](blender/README.md#license-and-attribution) for the host plugin, Blender extension and bundled skill.