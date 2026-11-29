# OMP × Blender 部署与自检

首次安装或升级后，在指定 OMP 会话验证宿主加载，再按实际使用场景验证 GUI 或后台作业。请用空白测试项目；不要在用户正在编辑的场景里验证写入、重启或取消。

## 1. 本地目录安装

使用提供的原生 OMP 包目录。若只有源码，按 [README](zh/README.md) 安装依赖并构建，确认目录含 `lib/index.js`。在 OMP Desktop 插件管理器安装该绝对目录，在目标会话重载扩展。若用 Desktop 的 Node SDK：

```js
await runNodePluginCommand(['plugin', 'install', absoluteRoot, '--json'])
```

在 OMP 中运行 `/blender status`、`/blender doctor`、`/blender jobs`；确认发现 `blender-modeling` 和六工具，`blender_op(op="catalog")` 返回 34 family / 228 op。命令、技能和目录加载证明宿主侧可用，不能代替 Blender 验收。

## 2. 分别验收 GUI 和后台

**GUI。** 在 **Preferences > Extensions > Install from Disk** 安装 `extension/dsh_blender_bridge.zip`（2.0.0 / protocol 12）。旧桥不热更新；替换后重启 Blender。在 3D 视图按 `N` 点 **Connect**。扩展主动连接 Gateway 的 `/addon`，默认使用同一回环端口 39877。

- HTTP `GET /health` 验证 Gateway 存活；`GET /doctor` 的 `addon.kind="ok"` 才表示 Blender 通道可用。若返回多个实例，先识别目标，不要抢占其他实例来让检查通过。
- 用 `blender_session(action="attach", instance_id="实际实例 ID")` 附着到获准的测试场景，`blender_see(viewpoint="viewport")` 获取图片。区分原生 ImageContent、磁盘 PNG、Desktop 实际显示，分别记录。

**后台。** 不需要安装 Blender 扩展；Gateway 进程需能找到 Blender 可执行文件。提交 `blender_run(action="submit", kind="headless", script="print('omp-blender-ok')")`。用返回的 ID 执行 `action="wait"`、`action="collect"`，检查终态和日志中的标记。提交成功不是任务成功；等待超时不要重发任务。

## 3. 验收选区与隔离

用测试场景的 Blender 侧栏发送选区。仅在目标 OMP 会话用 `/blender selection stage`，再用 `show` 检查。用户自行发送下一条消息后应收到一次 `blender-selection`；其他会话、输入草稿均不受影响。自动接收用 `/blender selection watch`，完成后 `unwatch`；不要抢另一会话的接收权。

## 4. 失败与交接

交接时记录实际系统、OMP 与 Blender 版本、桥接协议、已脱敏的 doctor 结果及作业 ID，并标明未验收的通路。按[配置参考](配置参考.md)核对端口、可执行文件与工作目录。需要回滚时，使用[迁移指南](../MIGRATIONS.md#4-回滚与历史)成对替换旧插件和匹配的 Blender 扩展。
