# Desktop pet

An optional folder-installed plugin for [omp-desktop](https://github.com/iris-cat-dev/omp). A single 2D spritesheet companion expands into a 2.5D Team Stage with a Lead, Workers and Reviewers. Install the folder package and assets through [Plugin management](https://github.com/iris-cat-dev/omp/blob/main/docs/features/tools-and-plugins.md#plugin-management-and-native-commands). The pet requires the native app.

## Contents

- [Enable and interact](#enable-and-interact)
- [气泡风格与即时预览](#气泡风格与即时预览)
- [多会话实时总览](#多会话实时总览)
- [Team Stage](#team-stage)
- [Task status and freshness](#task-status-and-freshness)
- [Iris animation](#iris-animation)
- [Import pets](#import-pets)
- [Independent custom bubbles](#independent-custom-bubbles)
- [Build and integration](#build-and-integration)
- [Data preservation](#data-preservation)
- [Qualification and historical evidence](docs/qualification.md)

## Enable and interact

Open the pet installation's **Configure** page under **Settings → Plugins**. Enable it to show Iris in a separate transparent window. Size (**Small**, **Medium**, **Large**), the gallery, **Import folder** and **Refresh** remain available while disabled. Disabling preserves configuration.

Pet packages, selection, visibility, size, and position are local to this computer. Multiple main windows share one pet.

The plugin declares seven capabilities: `native.main`, `files.scoped`, `native.dialog`, `native.navigation`, `agents.events`, `agents.prompt`, `agents.permissions`. The host requires a trusted, enabled installation with `native.main` granted to start the stage.

桌宠舞台打开时不抢占键盘焦点。在支持的系统上，舞台可跨工作区显示，包括全屏应用所在的工作区。历史运行时验证见[兼容性记录](docs/qualification.md#runtime-support-boundary)。

- **拖动角色或脚下的平台**移动整个窗口。移动达到 4 个逻辑像素后开始拖拽。本地鼠标跟随系统光标；触屏和远程串流使用指针事件，屏幕坐标不变时仍可按窗口内坐标移动。拖拽期间的舞台尺寸变化会等到松手后再应用。
- **单击、双击或连点角色和底座**都只会摸头，不打开会话。拖拽结束不会触发摸头。头顶气泡、迷你状态角标和字幕只供阅读，悬停可查看全文；开启空白区穿透后也能悬停，按住这些文字不会拖动舞台。
- **打开会话**请点成员脚下的名牌胶囊，或使用底部会话栏的**打开**和会话列表。单宠模式使用底栏。内联审批卡上的**去对话**直达相应请求。
- **右键菜单**的分段选项分为**编队、尺寸、气泡**三行。每行高亮当前选择，悬停可查看全名。团队展开时，顶部还可**收起团队舞台**或切换团队。下方依次是三个开关、**重置宠物位置**和**关闭桌宠插件**。
- **始终置顶**（`alwaysOnTop`，默认开启）切换窗口置顶状态。**锁定位置**（`positionLocked`，默认关闭）只禁止拖拽，不影响点击操作。
- **空白区穿透** (`clickThroughEmpty`) is off by default. On a tablet controlling the desktop, touch a pet or its platform and drag directly without hovering first. Enable pass-through in settings or the right-click menu to send clicks on empty space to other apps; a touch that starts there may not reach the pet window. An active drag keeps the window interactive until release.

舞台和菜单实时跟随 omp-desktop 的浅色、深色或自定义主题，角色保留图集原色。

右键或从托盘打开菜单时，窗口默认从光标右下方 2 个逻辑像素处展开。靠近右边缘时向左翻，靠近下边缘时向上翻；空间不足时优先使用较宽的一侧，窗口不超出所在屏幕的工作区。方向键逐项移动焦点，`Home` / `End` 跳到首项 / 末项，`Enter` 或空格选择，`Esc` 或 `Tab` 关闭。

右键菜单、托盘菜单和会话列表在其他窗口获得焦点时关闭。菜单显示后每 50 毫秒检测一次光标；光标首次进入菜单或其外缘 14 像素范围后，连续离开该范围 350 毫秒即关闭。由托盘打开时，可先将光标移到菜单，不会因初始位置在菜单外而提前关闭。

## 气泡风格与即时预览

在**配置 → 气泡风格**选择一种样式，或右键桌宠，在**气泡**一行选择**胶囊、字幕**或**漫画**。切换时，已打开的桌宠会立即演示约 4.5 秒；团队舞台上领队先说，约 400 毫秒后另一名成员接话。再次点击高亮的气泡样式可重播。样式保存在本机，演示不写入会话，也不改变任务状态。

| 样式 | 显示方式 |
| --- | --- |
| 毛玻璃胶囊（`capsule`，默认） | 半透明气泡在头顶轻浮，尖尾对准角色；思考气泡用两颗圆点。 |
| 极简字幕条（`subtitle`） | 头顶只显示工作中的三点、等待输入的 `?`、阻塞的 `!`、完成的 `✓` 或摸头的 `♥`，闲置时隐藏。单宠顶部、舞台底部最多保留最新两条带名字的单行字幕，普通字幕显示 4.2 秒。 |
| 漫画打字机（`comic`） | 彩色名字角标、实线描边和硬投影。每约 38 毫秒显示一个字，按字数和标点停留 3.2～6 秒。 |

单宠居中显示。默认小Iris 空闲时不挂常驻气泡；摸头、拖动、优先任务或状态变化、工作吐槽及预览会临时发言。头顶台词最多两行，字幕每条一行；悬停查看全文。气泡靠近边缘时向内收，给皇冠、名牌和翻页按钮留空间。启用系统“减少动态效果”后，台词直接显示全文，取消浮动、跳动和位移，仅淡出。

## 多会话实时总览

有活跃团队或单聊任务时，角色下方常驻**紧凑会话底栏**；没有活跃会话时自动隐藏。底栏显示状态点、当前会话名、轮次和进度或状态，以及其他会话数 `+N`。**打开**直达当前会话；有团队时可**收起**或**展开 N人**。

旧设置中的 `sessionViewStyle` 无论是 `pill` 还是 `bar`，重载插件后都按 `bar` 显示。无需手动改设置；设置页和右键菜单不再提供会话样式切换。

底栏优先显示当前团队；没有团队时，显示优先级最高的单聊。其他会话有待确认请求时，`+N` 显示为黄色，悬停可查看待确认数。单击会话名或角标，在独立弹窗中查看全部会话；上方空间不足时向下弹出，再次单击可收起。列表按**待确认 → 受阻 → 工作中 → 已完成 → 待命**排列，同状态最近活跃的在前，打开期间随状态更新。每个团队只占一行，同一主机上的总控不会再列为单聊。

- 选择其他团队，或在收起时选择任一团队：切换到该团队并展开舞台。
- 选择当前已展开的团队或任一单聊：在主窗口打开对应会话。

底栏占用独立空间：单宠 30 像素，团队舞台 36 像素。单宠显隐底栏时脚底位置不变；团队字幕位于名牌与底栏之间。锁定位置和空白区穿透不影响底栏上的按钮。

## Team Stage

在**配置 → 团队舞台与默认编队**选择自动随团队展开或单宠紧凑模式。团队成员站在带有状态标识的平台上，派工连线、协作消息气泡、内联审批可分别设置。会话栏不提供暂停、停止或协作频道按钮，悬停成员也不会弹出详情卡。需要查看任务或参与协作时，点击成员名牌进入会话。

右键选择**收起团队舞台**返回单宠；点击**展开 N人**或托盘中的**桌宠与团队舞台**重新展开。多个团队同时活跃时，也可在展开状态下通过右键菜单选择团队。旧配置中的 `showTeamControls` 字段仍可读取，但不再影响显示。

展开、收起、翻页、增减成员、显示或隐藏审批卡、切换气泡风格或尺寸时，舞台尽量保持总控脚底的屏幕位置不变。当前显示器工作区放不下时，窗口会临时向内移动或缩小；收起后会回到原处。

跨屏拖动时，舞台按目标显示器的可用宽高缩放，拖回大屏会恢复原尺寸。即使拖动途中显示器分辨率或工作区发生变化，松手时也会按所在屏幕的实际总控脚底位置保存等价的单宠左上角坐标。**重置宠物位置**以主屏右下角的默认单宠位置为准。

三种编队的名牌和发言人都优先显示团队配置名，拟人皮肤名不作为团队姓名。总控名牌另显示工作区或会话标题，成员名牌另显示任务名；同名只显示一次。例如，总控会话标题为“基米王”，工作区标题为“排查桌宠不可见原因”时，名牌同时显示这两项。未取得总控配置名时，优先使用有效的显式会话标题，再用工作区显示名。成员或审查员也可从“名字 · 任务”中提取名字。仍无可靠名字时，按角色显示“领队”“成员”或“审查”。

每页最多显示 12 名成员；人数超出时，总控在每一页都可见，翻页按钮显示总人数和当前页码。

The six built-in pets are 小Iris, Claude娘, ChatGpt娘 (呆萌白龙娘, `persona-codex`), Gemini娘, DeepSeek娘 (冬装蓝色大肥鱼鲸鱼娘) and Reviewer娘. Gemini娘 now represents both Gemini and Antigravity; the separate Antigravity娘 package has been removed.

Choose one of two built-in rosters or map pets yourself:

- **一群小Iris** (`iris-squad`, default): every member uses the original cherry-blossom pink 小Iris sprite without hue shifts. Platform halos, the Lead’s crown, the Reviewer’s shield and member names distinguish the team. This preset ignores model-family skins.
- **Agent 拟人化小队** (`agent-personas`): model identifiers take precedence over provider and display name, including custom providers and relay paths such as `my-relay/anthropic/claude-sonnet-4-5`, `openrouter/openai/gpt-5.3-codex` and `volcengine/ds-v3`. Antigravity without an explicit model uses Gemini娘. A generic proxy such as `openai-compatible` does not imply ChatGpt娘. With an unrecognized model, Workers fall back to 小Iris and Reviewers to Reviewer娘.
- **自定义角色装扮** (`custom`): assign library pets to roles, model families or individual Worker slots. Slot assignments override family assignments. Unassigned Workers can rotate through the library by slot; disable rotation to use the selected companion instead. **跟随预设** clears an override. Both built-in and imported pets can be assigned.

In the persona roster, a Reviewer with a recognized explicit model wears that model’s skin; otherwise it uses Reviewer娘. An explicit Reviewer skin overrides both. The Reviewer keeps its purple badge and shield.

审查时，六套内置皮肤的审查员都会放下电脑，朝向成员，挑眉坏笑、露出小虎牙，用抬起的手握鞭。被点到的成员即使已经完成任务，也会红着脸、眼角含泪地装作害怕；鞭梢落下时，成员缩身轻颤，飞出几颗小泪花。摸头或拖拽优先。

审查每 1.8 秒轮换一名可见成员，打回时改为 1.2 秒并切换配色和拟声词。通过后改为绿色 `PASS ✓`。开启系统“减少动态效果”时只显示静态击中姿势或通过标记。这些动作不发送指令，也不改变审查结果。

自定义皮肤即使只有一行图，或多个动作共用两行图，也会保留挥鞭与受击效果。审查员优先使用与工作姿势不同的动作，受击成员优先避开工作和庆祝姿势。如果图集中没有独立动作，则复用已有画面。

Inline approvals (`agents.permissions`) show pending shell, file and question requests. Select an offered answer, allow or deny as applicable, or open the conversation for details. Multiple requests can be paged. Enabling the display does not automatically approve anything.

同一团队开始新一轮时，舞台重置消息跟踪，不延续上一轮的气泡和消息连线。窗口领取审批指令后若断开连接，队列拒绝该指令，不会让另一窗口重复执行。

插件通过 `omp.teams.watch` 获取团队快照，订阅变更后通过 `get` 刷新，团队移除或主机断连时释放订阅。协作记录读取失败不影响已有名单。成员优先按任务里显式给出的配置名识别，再按提供方、模型或继承设置、思考档位和账号匹配；若多份配置完全相同且没有显式姓名，按本轮顺序轮流显示，无法保证与派单选择一一对应。

## Task status and freshness

单宠任务列表按主会话统计。同一工作区的独立主会话分别计数；子代理即使跨工作区或找不到父会话，也不会单独计数。

**收起团队后，总控仍反映全队进度。** 当前团队的待确认请求、受阻状态、工作中、已完成按此顺序汇总为一条总控任务，不重复计算总控。只要成员仍在排队、启动、执行或等待下级，即使其他成员已经完成，仍按工作中显示。动作、微状态和台词使用同一条优先任务；其他会话有待确认请求或错误时仍优先提醒。

**休眠只从桌宠舞台和底栏移除对应条目，不删除会话或清除未读状态。** 时间从最近一次活动或提醒起算。团队中只要还有人在运行或仍有实时权限请求，就不按下表休眠。

| 状态 | 显示时限 |
| --- | --- |
| 轮次已结束（`ready`、`completed`、`stopped`、`interrupted`） | 30 秒；历史报错、失败成员、审查打回不会延长时限 |
| 首次派工前待命（已有配置成员） | 10 分钟 |
| 团队暂停或等待用户（`paused`、`awaiting_user`） | 30 分钟 |
| 尚未取得团队快照，或既无轮次也无配置成员 | 总控和成员分别计时：未读完成保留 30 秒；报错、没有实时请求的权限提醒保留 30 分钟 |
| 单聊未读完成或受阻 | 30 分钟；运行中和待确认任务不设时限 |

总控明确切回非团队模式后，旧成员记录不再唤起团队，除非仍有成员在运行或等待实时权限确认。

Task names follow workspace tabs: primary conversations use renamed workspace titles, while other independent conversations retain their own names. Renames refresh immediately without new activity.

Connected hosts supply real task state. Permissions outrank errors, unread completions, and running work. Neither task state nor animation triggers model calls.

On daemons supporting directory revisions, completed directory reads determine freshness, not window arrival order. Older reports cannot restore acknowledged/archived tasks. Identity is host plus conversation, not a shared workspace entry. Closing a publishing window does not discard known pending work while another window remains connected to that host.

## Iris animation

In single-pet mode, while the highest-priority task runs, 小Iris displays a random work caption every 30–60 seconds (five seconds in capsule mode):

- `智商变高了！`
- `不想上班...`
- `大佬！`
- `wooo！wow！`
- `Tibo什么时候重置...`

Work captions change only the bubble text. 小Iris keeps typing in the `running` pose throughout each caption; neither the pose nor the task status changes. Captions stop as soon as work ends, a higher-priority task needs attention, the host disconnects, or the pet is dragged or petted. Custom pets retain their own bubble behavior.

小Iris has six four-frame sequences at 3–6 fps. Idle, waiting, completed and blocked poses pause between cycles. Working and carried poses loop. System reduced-motion preference keeps the pose static.

## Import pets

Choose **Import folder** and select the directory containing `pet.json` (UTF-8, up to 64 KiB) and a transparent PNG such as `sprites.png` (up to 20 MiB and 4096 × 4096 pixels). The plugin copies the validated manifest and image into its local library without running other files or replacing existing pets. Use **Refresh** to reload the gallery, then select the pet. Importing does not enable the plugin or change your selection.

Example `pet.json` for a 640 × 960 `sprites.png` with four frames per row:

```json
{
  "version": 1,
  "name": "Comet",
  "spritesheet": "sprites.png",
  "frameWidth": 160,
  "frameHeight": 160,
  "animations": {
    "idle":        { "row": 0, "frames": 4, "fps": 4 },
    "running":     { "row": 1, "frames": 4, "fps": 8 },
    "needs_input": { "row": 2, "frames": 4, "fps": 4 },
    "ready":       { "row": 3, "frames": 4, "fps": 6 },
    "blocked":     { "row": 4, "frames": 4, "fps": 4 },
    "dragging":    { "row": 5, "frames": 4, "fps": 8 }
  }
}
```

Use a plain PNG filename (ASCII letters, digits, `_` and `-` before `.png`), not a path. The sheet must contain visible and transparent pixels and divide evenly into frames measuring 16–1024 pixels per side. Rows are zero-based (0–127); each animation uses 1–128 frames from the left of its row at 1–30 fps. All frames must fit the sheet. Only `dragging` is optional among the six animations. See the [manifest schema](src/manifest-schema.ts).

## Independent custom bubbles

The optional `bubble` profile must include `appearance` and all eight `states`: `idle`, `offline`, `running`, `needs_input`, `ready`, `blocked`, `dragging`, and `petted`.

- Capsule mode uses the profile’s background, text and border colors, `speech` (pointer), `rounded` (no pointer) or `thought` (two dots), typography, padding, corner radius, maximum width and entry animation. Width, padding and type size are bounded by the available space. Comic mode keeps the palette and maximum width but uses its own panel, pointer and reading time. Subtitle mode uses the speaker color and shared strip.
- Each state owns plain-text messages, initial delay, visible duration, and delay before repetition. An empty message list explicitly means silence; it never falls back to Iris's dialogue.
- In capsule mode, duration zero persists until a real state/event change. The other two styles keep their own display times. Repeat delay zero means no repetition. Petting is a one-shot event and cannot repeat; a timed response can outlast the physical gesture. Dragging and relevant task changes interrupt stale responses.
- Unchanged activity snapshots, task renames, and secondary-task updates do not restart the current message clock. The real highest-priority task still controls attention and click targets; persona text does not change task status.

Profiles are bounded, strictly validated data: hex colors and enumerated style choices, not executable CSS, HTML, scripts, or model-call instructions. Runtime dialogue is local and makes no API requests. Version-1 packages without profiles remain supported without rewriting stored packages.

## Build and integration

构建前请使用与目标宿主匹配的 `@omp-desktop/protocol` 和 `@omp-desktop/client` 构建产物。客户端声明需导出 `OmpTeamWatch`，且 `teams.watch()` 返回带 `view` 和 `unsubscribe()` 的独立租约。将本仓库放在已初始化的桌面端检出目录的 `plugins/` 下，在桌面端根目录运行：

```sh
npm run build --workspace=@omp-desktop/plugin-desktop-pet
```

Distribute `dist`, `src`, `assets` and the runtime dependencies, including `sharp` and its native libraries for the target OS/architecture. The build regenerates the ESM, CommonJS and declaration trees, then bundles the sandbox preload separately.

The [native entry](src/native.ts) uses `native.main` to own the transparent [stage window](src/stage-window.ts) and a separate [menu window](src/menu-window.ts). Both use the separately bundled, sandboxed, context-isolated [preload](src/stage-preload.ts). The native entry checks commands against the current team and granted capabilities, then routes them through a connected client for that host.

The [service](src/service.ts) uses `manage` to expose the list, import and selected-pet RPCs while disabled. `setup` and the native entry use the same `registerPetLibrary` function. Service workers use `OMP_ELECTRON_USER_DATA_DIR`; the native entry uses the app’s user-data directory. Validated sprite PNGs are delivered as data URLs, not executable pet content.

The client uses only public plugin context APIs and shared modules, not a fixed builtin or an extra host configure call. Shared settings publication remains independent of the pet switch. Activity publication obtains actual window identity through authorized `client.identity` and reuses the application's workspace-directory subscription without taking it over. Update the host runtime as well as the plugin when adopting this integration; plugin reload alone cannot add the host environment or `client.identity` support. Generic host lifecycle, navigation, and native authorization contracts remain in the [host plugin design](https://github.com/iris-cat-dev/omp/blob/main/docs/desktop-plugin-system-design.md).

## Data preservation

Old `settings.pet`, plugin-private configuration, original pet resources and IDs remain saved. They do not install or execute the plugin. Explicit same-ID folder reinstallation retains record configuration and generation; a local installation starts disabled. Existing `pet.enabled` restoration input is not converted into an enabled selection: execution requires an actual trusted, enabled installation. Removal preserves configuration but stops execution, and reinstallation does not automatically restore a removed selection.

If the plugin offers data import, it must validate the source and report failures explicitly. Keep old restoration input; damaged data must not be replaced with an empty library or default Iris. User resources and workspaces are not deleted by the default-distribution cutover.
