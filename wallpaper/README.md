# Wallpaper

An optional folder-installed plugin for [OMP Desktop](https://github.com/iris-cat-dev/omp), providing a local candidate library, file/URL backgrounds, transparency controls, and load recovery. It is not included in the default application.

## Set a wallpaper

Install a compatible wallpaper package through **Settings → Plugins → Discover** first; see [Plugin management](https://github.com/iris-cat-dev/omp/blob/main/docs/features/tools-and-plugins.md#plugin-management-and-native-commands). Then open that installation's **Configure**, enable it, choose **File**, and use **Add files** with the system picker. Configuration remains available while disabled. Ctrl/Shift multi-selection and files from different folders work. Candidates persist across restarts; originals remain where they are. Adding a candidate does not apply it: select a card manually.

Choose a source with the three buttons or use the arrow keys, Home, and End. You can switch again while a save is pending: the last choice wins, and repeating the same choice does not queue another save.

Saving a file or URL does not select the plugin as Desktop's background provider. Use **Set as current background** above the plugin settings or select Wallpaper under **Appearance → Background provider**. **Retry** checks the selection again; provider changes also take effect automatically.

The summary shows the saved file and path or the actual URL and detected media type. A configured candidate has a secondary marker. Only an enabled, selected provider whose media has loaded gets the applied checkmark and accent border. Disabled, unselected, loading, failed and empty states are shown separately.

In **URL**, enter an HTTP(S) link and press Enter or **Apply**. Leaving the field also saves a changed valid link. Clearing the field removes it. An invalid draft remains editable and does not replace the saved link.

Media, candidate records, and Desktop selection stay on this computer. Pairing a phone/tablet does not copy them. A Web browser can independently configure URL wallpaper in browser-local settings; that is not Desktop synchronization. Remote connections, project switching, and pairing do not transmit local resources, paths, selections, or playback authorization. For connecting clients see [Remote hosts](https://github.com/iris-cat-dev/omp/blob/main/docs/remote-hosts.md) and [Deployment](https://github.com/iris-cat-dev/omp/blob/main/docs/deployment.md).

With Wallpaper enabled, the home screen hides decorative-motion controls and its poster overlay so media stays visible. Turning it off restores the control and previous value. Project/conversation shortcuts remain available either way.

## Candidate management and formats

The candidate grid is continuously scrollable and virtualized, not paginated or limited to 48 entries. Covers are static, including video covers. There is no rotation. Candidate IDs and their order are preserved.

Search by file name or path and combine the search with **All**, **Images** or **Videos**. Filters are local to this view; clearing them restores the library order. Selections in **Manage** include hidden results. Use **Clear selection** to start over. Removal requires confirmation in the panel. Escape cancels before deletion starts and returns focus to the removal button; after deletion focus moves to the nearest visible candidate, the search field if no matches remain, or **Add files** for an empty library.

Arrow keys, Home, and End move keyboard focus. Enter or Space applies the focused card, or toggles it in **Manage**; holding either activation key acts only once, while held arrow keys continue navigating. If scrolling removes the focused card, Enter and Space do nothing until a card receives focus again.

**Manage** selects/removes multiple records, including offscreen candidates, without deleting source files. Removing the active candidate restores theme background rather than choosing another. Re-adding the same file makes a new candidate and does not reactivate the old selection. Missing/undecodable files remain listed: restore and retry or remove the record. After restoring a file, select its card again or use **Retry** to refresh both playback and its cover without reopening Settings.

Accepted file extensions: `jpg`, `jpeg`, `png`, `gif`, `webp`, `bmp`, `avif`, `mp4`, `m4v`, `webm`, `mov`, `ogv`. Playback depends on the runtime and codec; Desktop does not transcode. **URL** accepts HTTP(S) images/videos and detects type from pathname, including signed video URLs with query strings. Query strings and fragments are preserved.

**Windows runtime limits:** the verified mini-electron 0.1.28 package lacks a media-player factory; valid MP4 and WebM files fail with “error creating media player” even over HTTP. The 0.1.48 package also failed an independently validated VP9 WebM clip with that player-creation error, while PNG backgrounds worked. Changing a filename or codec cannot supply the missing player. These are version-specific results; newer runtime/video support still requires actual Windows artifact verification.

## Transparency and loading

**Interface transparency** spans 0–100%. At 0% regular surfaces use solid theme backgrounds; increasing reveals media, and 100% removes sidebar/titlebar/composer veils. Slider changes preview without persisting every intermediate value. Dragging preserves Settings mount, focus, and scroll position.

Release the slider or move focus away to save. The **0%**, **50%**, **85%** and **100%** presets save immediately.

Base workspaces become transparent only after media loads, including newly selected tabs. Each window waits for its current image/video to be truly ready; a successful load in another window does not establish readiness. With transparency `p`, media alpha is `p`, normal-panel alpha is `1-p`, and the base canvas becomes fully transparent only after readiness. Floating menus, palettes, tooltips, dialogs, notifications, and model lists stay opaque. Text still follows theme: match wallpaper/theme or reduce transparency if contrast suffers. Load errors appear in Wallpaper settings and retain normal surfaces. Source switching or load recovery preserves focused inputs and pet-creation drafts. Background/theme/transparency changes do not rebuild conversations or lose input identity, focus, selection, drafts, or scroll position. Selected media and committed transparency persist across restarts.

Local media uses app-scoped opaque IDs rather than whole-file renderer IPC. The mini-electron 0.1.28 protocol adapter buffers each response before delivery, so that runtime does not provide end-to-end media streaming. Files use durable authorized resource references; playback URLs and handles are temporary and must not be persisted.

Windows/Linux native caption controls use a transparent overlay on the HTML titlebar, not an opaque patch; the top resize strip remains inside titlebar bounds and aligned with the right edge when restored/maximized. Model lists and Thinking/Fast/Context window settings remain opaque, theme-matched, and readable over media.

## Persistence and integration

This plugin owns candidate-library behavior, file/URL selection, configuration, and retry UI. It publishes background intent to the generic host. The background root, appearance policy that preserves the business component tree, authorized native media route, and resource-lifecycle mechanisms remain host responsibilities; see the [host plugin design](https://github.com/iris-cat-dev/omp/blob/main/docs/desktop-plugin-system-design.md) and [native runtime contracts](https://github.com/iris-cat-dev/omp/blob/main/docs/packaging.md#native-runtime-contracts).

For installed plugins, committed configuration is authoritative in local main-process/profile storage through scoped SDK storage. Field patches carry revisions. Transparency previews stay in the current window; commits broadcast to other windows. Renderer drafts and media readiness remain local. Integration reuses document epochs, independent background/preview revisions, bounded preview leases, Range reads, and acquire/release semantics. Releasing or failing one window must not interrupt media reads already accepted in another.

Linked installations and cleared plugin data can start with an empty configuration. Missing fields use the defaults (`source: "none"`, `candidateId: null`, `url: null`, `opacity: 0.85`) without writing them back. Explicit zero opacity is preserved. Invalid values and unknown keys still produce a configuration error.

Original configuration, candidate IDs, revisions, and import markers remain saved without automatically mounting a background. Explicit installation, authorization, and enablement are required. Old `wallpaperEnabled` restoration input does not become an enabled plugin selection; actual trusted installation, plugin enablement, background selection, and media readiness are separate conditions. Removal preserves configuration but stops execution; reinstallation does not automatically restore a removed background selection. Removing a candidate still never deletes the original file.

If data import is offered, validate the source and report failures explicitly. Preserve old restoration input and existing data rather than replacing damaged data with an empty library. Plugin-specific migration and storage are not a second host settings authority.

## Build and qualification

Build from an initialized Desktop checkout root with this repository at `plugins/`:

```sh
npm run build --workspace=@omp-desktop/plugin-wallpaper
```

The existing external-package builder also accepts this package explicitly:

```sh
node scripts/build-desktop-plugins.mjs plugins/wallpaper
```

The builder clears the selected package's `dist` and preserves an already staged release SDK; `build:server` selects the development SDK instead. Build/deployment machinery stays documented by the [host development guide](https://github.com/iris-cat-dev/omp/blob/main/docs/development.md).

A successful build does not qualify native input or media support. Use the [plugin regression requirements and historical qualification evidence](docs/qualification.md), including known version-specific limits and paused acceptance scenarios. Source entry points are [plugin declaration](src/builtin.ts), [client](src/client.tsx), and [controller](src/controller.ts).
