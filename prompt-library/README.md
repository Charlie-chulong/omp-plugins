# Prompt Library

简体中文：[README.zh-CN.md](./README.zh-CN.md)

A local plugin for **omp-desktop 0.7.15**. Save frequently used prompts as cards, organize and find them by category and tags, copy them to the clipboard, or attach the full body to a chat message. On first launch, 3 Chinese starter prompts are included—you can edit or delete them, and deleting all of them will not restore them.

Sorting and import format use buttons. In the editor and quick panel, click the current category to search and choose one. Enter selects a single match; Escape or an outside click cancels.

## 1. Install from Folder

Requires Node.js 22.5 or newer. Run the following commands in this directory—an `omp-desktop` source checkout is not required:

```sh
npm install
npm run build
```

1. In omp-desktop, open **Plugins → Add Plugin → Install from Folder**. If prompted to choose a target, select **Local Desktop**.
2. Click **Choose Folder** and select the **`prompt-library`** folder containing `package.json` (do not select the `dist` subfolder). It should be detected as `prompt-library` and **Desktop Plugin · Install Locally**.
3. Click **Install → Trust & Install**, then return to the installed list and turn on **Enable prompt-library**. Keep the default install ID so disabling or reinstalling continues to use the same library.

## 2. Usage

| What you want to do | Where to open it |
| --- | --- |
| Manage prompts, categories, and tags; import or back up | Click **提示词库 (Prompt Library)** in the left sidebar, or search **打开提示词库 (Open Prompt Library)** in the Command Center. |
| Search and use prompts while chatting | From the workspace/tab menu or that workspace's Command Center, choose **打开提示词速查面板 (Open Prompt Quick Panel)**. This opens or focuses the quick-panel tab in the current workspace. To view side by side, run **Split Pane Right** in the Command Center first, then open the quick panel in the right pane—or focus the existing quick-panel tab and run **Move Tab Right**. |
| Send a long prompt as an attachment | In the chat composer, click **+ → 提示词库 (Prompt Library)**, search, and select an item. Tags and source notes are optional. The attachment snapshots the full text at selection time; later edits to the prompt will not alter already-attached items. |
| Copy a template | When the body contains placeholders like `{{主题}}`, click **填空并复制 (Fill & Copy)**, fill in the values, and confirm; or copy the raw text directly. Usage count only increments after a successful copy. |

**最近常用 (Recently Used)** lists only prompts that have been used, ordered by most recently used. Deleting a category moves its prompts to **未分类 (Uncategorized)**. The full page and the quick panel share the same local library across different chat hosts.

Saving or importing inside the plugin syncs the full page and quick panel immediately. Opening or searching composer attachments reads the latest prompt body, while already-attached items keep their snapshot content. If you edit the library file externally, reopening the full page/quick panel or switching focus back to the omp-desktop window reloads it automatically. The **重新读取 (Reload)** button is only shown when loading fails.

## 3. Backup and Restore

- **JSON**: Exports the entire library, preserving categories, tags, favorites, source/notes, usage history, and file format version. Imports support choosing a file or pasting text, with merge options to skip matching IDs or assign new IDs to duplicates.
- **Markdown**: Exports a single prompt or the entire library. Exported metadata is stored in HTML comments so the readable body stays clean. Imports also accept Markdown with YAML frontmatter, Markdown split by `##` headings, or a pasted block of text as a single prompt.
- **Storage location**: Inside omp-desktop's local config directory at `desktop-plugins/data/prompt-library/files/prompts.json`. On installed Windows builds, the default config directory is `%APPDATA%\OMP Desktop mini-electron` (or your custom local config directory). Disabling, normal removal, or reinstalling with the same ID preserves this file; **Clear Plugin Data** deletes it.
- **If the library fails to load**: Click **导出原始文件 (Export Raw File)** first to keep a copy. Disable the plugin, then repair `prompts.json` or replace it with a previously exported full JSON backup, and re-enable and reload. On read failure, the plugin keeps the original file intact and will not overwrite it with an empty library. Backups contain full prompt bodies—store them with the same care as your original data.

## 4. Development & Verification

```sh
npm run build
npm test
npm run verify:desktop
```

Installed-app verification requires Desktop and its plugin SDK to match the `@omp-desktop/plugin` version in `package.json`. On Windows, verification looks for `%LOCALAPPDATA%\Programs\OMP Desktop\resources\app` by default; if installed elsewhere, set `OMP_DESKTOP_APP_DIR` to the actual `resources/app` directory. Verification uses temporary data, does not install the plugin, and does not write to your personal prompt library.
