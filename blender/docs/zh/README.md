# OMP × Blender

[English](../../README.md)

`omp-blender-plugin@3.1.0-alpha.1` 把 OMP Desktop 会话接入 Blender。助手可以读取已打开的场景、截取视口并执行建模操作。没有 GUI 时，可提交独立的 Blender 后台作业，按 ID 取回日志和产物。两条通路不共享 Python 内核。

## 本地安装

在 **OMP Desktop 仓库根目录**安装工作区依赖，再构建 Blender 插件。构建需要 Node.js **24.9** 或更新版本：

```sh
npm install
npm run build -w omp-blender-plugin
```

安装目录选 `plugins/blender`。它是 **OMP 会话扩展**，不是 Desktop 界面插件。若只检出了 `omp-plugins` 仓库，从 `blender/` 运行 `npm ci --ignore-scripts --legacy-peer-deps && npm run build`。

1. 在 OMP Desktop 插件管理器选择含 `package.json` 和 `lib/index.js` 的**本地包目录绝对路径**。在目标会话里重载扩展。使用宿主 Node SDK 时，对应调用是 `runNodePluginCommand(['plugin', 'install', absoluteRoot, '--json'])`，不是 shell 命令。无需配置 profile、链接宿主仓库或另装 skill。
2. 在该会话输入 `/blender status`、`/blender doctor`，检查能否发现 `blender-modeling`。能用命令、能看到技能，只证明宿主加载成功，不证明已连到 Blender。
3. GUI 使用 Blender 4.2 或更新版本（扩展清单的最低要求）。在 **Preferences > Extensions > Install from Disk** 选本包的 [`extension/dsh_blender_bridge.zip`](../../extension/dsh_blender_bridge.zip)，启用后在 3D 视图按 `N` → **Connect**。替换旧桥后请重启 Blender；不必停用普通建模、渲染插件。仅用后台作业时只需配置 Blender 可执行文件，不用安装 Blender 扩展。

以上是本地目录安装流程，不是从 npm 或上游仓库下载 DSH 插件的说明。

## 按实际通路验收

| 通路 | 检查 | 合格证据 |
|---|---|---|
| GUI 连接 | `curl -sS http://127.0.0.1:39877/doctor` | `addon.kind` 为 `ok`，表示 Gateway 已与 Blender 往返。单独 `/health` 成功仅说明 Gateway 在运行。 |
| GUI 图片 | `blender_session(action="attach", instance_id="<目标实例 ID>")`，再 `blender_see(viewpoint="viewport")` | 目标会话返回原生图片。如果还要验收界面显示，应在 OMP 中实际看到图片。 |
| 后台作业 | `blender_run(action="submit", kind="headless", script="print('omp-blender-ok')")`；用返回的 ID 调 `wait`、`collect` | 作业完成，取回的日志含 `omp-blender-ok`。未启用 Blender 扩展时不要求 GUI doctor 通过。 |

唯一入站端点是本机 Gateway（默认 `127.0.0.1:39877`）。OMP 走 HTTP，Blender 扩展主动连同一端口上的 WebSocket `/addon`。改端口要两端一致，不要向公网或局域网开放。

## 六个工具

| 工具 | 用途 |
|---|---|
| `blender_session` | 查看、附着、认领会话，管理授权范围与事务。启动虚拟 GUI 前要通过能力检查并由人确认。 |
| `blender_op` | 用 `op="catalog"` 发现 34 family / 228 op，执行建模、审计、导出、交付操作。 |
| `blender_py` | 在 ready 的 GUI 会话里运行 Python；内核跨调用保留，可随结果取帧。 |
| `blender_see` | 获取 GUI 视口、相机帧、自定义视角或固定机位序列。 |
| `blender_run` | 提交渲染或无头作业，查看状态、等待、收取、取消或调优。 |
| `blender_inspect` | 列举并执行扩展允许的只读命令。 |

附着到正确的实例后再工作。写入须尊重人类暂停、会话归属、授权范围和人类编辑；暂存选区不是授权。客户端等超时不等于作业已取消，应先查原作业再决定是否重试。

## 选区只交给指定会话

1. 在 Blender 选对象、集合或编辑／姿态元素，点侧栏里的发送选区或集合按钮。
2. 在目标 OMP 会话输入 `/blender selection stage`。若要让该会话独占自动接收，请先用 `/blender selection watch` 指定，再点 Blender 按钮。
3. 用户自己发送下一条消息（例如“描述这些对象”）。OMP 仅随该消息交付一次 `blender-selection` 快照；不会写草稿或替用户提交。

`/blender selection show` 查看暂存，`clear` 丢弃快照，`unwatch` 释放自动接收。选区名和子元素是捕获时的状态，编辑前应复核。关闭一个会话不会终止共享 Gateway 或其他人的作业。

## 文档与开发

- [操作教程](../操作教程.md) · [配置参考](../配置参考.md) · [部署与验收](../部署SOP.md)
- [建模技能](../../skills/blender-modeling/README.md) · [架构](../architecture.md) · [宿主契约](../宿主集成-接口契约.md) · [迁移指南](../../MIGRATIONS.md) · [版本历史](../../CHANGELOG.md)
- [贡献指南](CONTRIBUTING.md) · [安全策略](SECURITY.md)。`npm run setup:dev` 创建带 `pytest` 的 Python venv；要改解释器时指定 `PYTHON`。详见[命令表](../../AGENTS.md#1-commands-single-source)和[测试说明](../../tests/README.md)。不要手改生成的 `lib/`。

## 许可与归属

宿主插件使用 [BSD-3-Clause](../../LICENSE)。Blender 扩展使用 [GPL-3.0-or-later](../../extension/LICENSE) 并保留[上游声明](../../extension/NOTICE)。建模技能使用 [MIT](../../skills/blender-modeling/LICENSE)，见 [NOTICE](../../skills/blender-modeling/NOTICE.md)。Blender 是 Blender Foundation 的商标。可通过[爱发电](https://afdian.com/a/sixtysevenlf)支持原项目。
