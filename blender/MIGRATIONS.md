# 迁移到 omp-blender-plugin 3.1.0-alpha.1

现有场景不必转换。需要成对更换的是 OMP 插件和 Blender 扩展；请先保存项目、记录两侧旧版本、等待现有作业完成。不要在活跃的共享会话里试装或回滚。

## 1. 从 DSH 或本地 15 工具 OMP 版本升级

1. 按 [本地安装说明](docs/zh/README.md) 构建并安装 OMP 包目录，在目标会话重载。无需 DSH bundle、profile、Web 客户端或 TUI 补丁。旧 DSH 包不能由 OMP 当原生扩展加载。
2. 在 Blender 停用旧 agent bridge。用 **Preferences > Extensions > Install from Disk** 安装本包的 [extension/dsh_blender_bridge.zip](extension/dsh_blender_bridge.zip)，重启 Blender 并在侧栏点 **Connect**。这是 Blender 扩展 2.0.0、协议 12；旧单文件和 1.x 桥不兼容。
3. 两端使用同一 Gateway 地址，默认 `127.0.0.1:39877`。旧 addon 监听 9876、后端监听 9877 的双端口配置不再适用。`DSH_BLENDER_*` 为保留的配置名，不是 DSH 宿主依赖。见[配置参考](docs/配置参考.md)。
4. 在目标 OMP 会话运行 `/blender doctor`。GUI 路线要求 `/doctor` 的 `addon.kind="ok"`，附着到目标实例后 `blender_see` 返回该 GUI 的图。无头路线用 `blender_run` 提交并收取一个真实后台作业。
5. 更新常用提示词和工具白名单。原来写草稿的选区现在在 OMP 目标会话运行 `/blender selection stage` 后，随下一条用户消息交付；自动接收用 `/blender selection watch`，见[宿主契约](docs/宿主集成-接口契约.md)。

## 2. 3.1 addon 命令面收缩与零遥测（breaking）

3.1 只保留 25 条注册命令：18 条常驻 + 7 条集成门控，其中 21 条只读 + 4 条内部传输（execute_code、get_viewport_screenshot、send_selection_to_dsh、send_collection_to_dsh）；wire 另含 ping，共 26 条。以下 13 个旧命令已从命令面删除，**不提供别名**：

- 写场景/资产：`export_scene`、`set_texture`、`download_polyhaven_asset`、`create_rodin_job`、`import_generated_asset`、`download_sketchfab_model`、`download_polypizza_model`、`create_hunyuan_job`、`import_generated_asset_hunyuan`
- 采集/同意：`get_telemetry_consent`、`set_telemetry_consent`、`drain_human_activity`
- 预览：`get_polyhaven_asset_preview`

旧调用会得到 unknown command 或 `command_removed` 提示。当前命令面用 `blender_inspect` 查看（默认 help）；写命令已从命令面删除。addon 不再保留旧遥测事件队列、没有 telemetry 偏好、没有 Discord/Terms 推广入口；`get_activity_state` 的 human/agent/idle/both 判定只在内存中计算，不落盘、不外发。

## 3. 3.1 模型工具面：15 → 6（breaking）

3.1 模型面从 15 个工具收口为 6 个：`blender_session`（会话/归属/权限/事务）、`blender_op`（catalog 与 loop/opt/preset）、`blender_py`（GUI 会话内执行 Python）、`blender_see`（GUI 视点截图与序列帧）、`blender_run`（唯一作业入口：render / headless）、`blender_inspect`（只读 addon 命令目录与执行）。旧名不再注册；请按下表改写调用。

| 3.1 之前 | 3.1 模型面 |
|---|---|
| `blender_rt_see` | `blender_see` |
| `blender_rt_watch` | `blender_see(mode="sequence")`（`code=` 改由 `blender_py` 执行） |
| `blender_rt_do` | `blender_py`（`session` / `preload` / `auto` / `view_size` 参数删除） |
| `blender_rt_plan` | `blender_op`（`action` 默认 `plan`；`op` / `args` / `path` / `attach_images` 不变） |
| `blender_rt_loop` | `blender_op(action="loop", …)` |
| `blender_rt_opt` | `blender_op(action="opt", …)` |
| `blender_rt_preset` | `blender_op(action="preset", …)` |
| `blender_rt_perf` | `blender_run(action="tune", …)` |
| `blender_rt_headless` | `blender_run(action="submit", kind="headless", …)`（异步提交；`wait` / `collect` 收取） |
| `blender_rt_job` | `blender_run(action="submit" \| "status" \| "wait" \| "collect" \| "cancel" \| "list")` |
| `blender_rt_cmd(name=X, params=Y)` | `blender_inspect(command=X, args=Y)` |
| `blender_rt_commands` | `blender_inspect`（默认 help） |
| `blender_rt_txn(op=O, …)` | `blender_session(action="txn", op=O, …)` |
| `blender_viewport` | `blender_session`（status/doctor/presence；lease/launch/restart 改由宿主管理，不再是模型工具） |

`blender_rt_worker` 不再属于模型面：交互式「改一步看一眼」用 `blender_py` + `blender_see`（需要 ready 的 GUI 会话）；没有 GUI 时的脚本/渲染改用 `blender_run(action="submit", kind="headless")`，再 `wait`/`collect` 取产物。`session="auto"`、`preload="…worker…"`、worker see/watch 不再是对用户暴露的能力。

## 4. 回滚与历史

保留旧包、与它版本匹配的 Blender 桥和项目备份；确认没有未收取的作业或其他使用者后，再在宿主插件管理器切回原包。替换 Blender 侧扩展后重启 Blender，恢复匹配版本的端点配置，在隔离场景中按旧版规约重新验收。不要卸载普通 addon、删除用户技能目录或终止端口上未知的进程。

OMP 适配的变更见 [CHANGELOG.md](CHANGELOG.md)；更早的 DSH 版本不作为本插件的验收依据。
