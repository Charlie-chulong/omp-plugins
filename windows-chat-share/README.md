# 微信聊天记录分享（Windows x64）

在电脑版微信里多选需要的消息，点 **合并转发 → 转发到其他应用 → OMP**。文件会先进入本机收件箱。然后在 omp-desktop 打开目标会话，点输入框旁边的 **＋ → 微信聊天记录**，选择 ZIP，确认附件已进入草稿，写下问题后手动发送。

## 记录去了哪里？

- **收件时**：Windows 也可能为其他文件显示 OMP，但接收器只收单个 `.zip` 文件，检查 ZIP 文件头，最多 **50 MiB**。插件原样保留文件，不读取微信数据库，也不自动解压、发送或调用模型。
- **选择附件时**：列表先显示文件名、接收时间和大小。你点选记录后，原始 ZIP 才会像普通文件附件一样上传到当前会话所连的 OMP 主机。使用远程主机时，这一步就会把文件传到该主机；消息仍要自己点击发送。
- **保留原件**：取消、切换会话或上传失败不会删掉 ZIP，可以重新选择。收件箱默认显示最近 50 条匹配结果，旧记录可按原文件名搜索。正常退出 omp-desktop 或停用插件会关闭接收，不清除已有文件；需要转发时请保持 omp-desktop 运行。
- **本机路径**：`<omp-desktop 资料目录>\desktop-plugins\data\windows-chat-share\native\inbox`。插件不会定期清理这些私密文件；使用插件管理页清除数据前，先另存需要的原件。

## 安装与验收

这是可选插件，不随 OMP Desktop 默认安装。需要支持插件文件附件的 OMP Desktop，以及单独签名、由用户自行注册的 Windows 分享接收器。仅安装插件目录不会在微信里新增分享目标，也不会修改 OMP Desktop 的安装包。

1. **构建 OMP 插件**。从 omp-desktop 源码根目录运行下列命令，在包含本改动的桌面宿主中安装 `plugins/windows-chat-share` 文件夹，并明确授予 `native.main`（让插件读取自己的本机收件箱，管理接收开关）。

   ```sh
   node scripts/build-desktop-plugins.mjs packages/plugin
   node plugins/windows-chat-share/build.mjs
   ```

2. **构建并注册 Windows 接收器**。在专用测试用户或一次性 Windows 虚拟机中，按[原生接收器验收说明](../README.md#windows-chat-share-receiver-qualification)构建并注册已签名的 `ShareRegistration.msix`。`receiver` 目录应在上述 `native` 目录下，与 `inbox` 同级。先放好接收器，再启用或重载插件，让它写好 `enabled.txt`，无需手工改该文件。
3. **验证两次分享**。先从资源管理器分享一份合成 ZIP，确认 OMP 出现在系统菜单里、原件已进入收件箱、能从会话的 **＋** 菜单加入草稿。再在待验证版本的 Windows 微信中，使用只含测试文字和图片的记录，走 **多选 → 合并转发 → 转发到其他应用 → OMP**。确认收到正确原件后，才能宣称该微信版本可直转。测试结束时注销专用测试用户的接收器注册。

**停用与卸载**：停用插件后不再收件，但 Windows 分享菜单中的 OMP 项仍可能存在；要移除该入口，需要单独注销 `ShareRegistration.msix`。插件不会自动清理收件箱，需要保留的 ZIP 请先另存，再清除插件数据。

**Windows 11 26200.9974 / 微信 4.2.0.53 实测**：

- **资源管理器**：点 **共享 → OMP** 后，原生接收器收到合成 ZIP。通过 OMP 附件读取链路读回 **310,273 字节**，与源文件逐字节一致。
- **微信**：将两条测试消息合并转发给 OMP，收到 **1 份 232 字节的 ZIP**，其中的文本包含两个预期标记。
- **桌面交接**：两次分享均唤起隔离测试程序。加入会话草稿曾在隔离浏览器验证，本轮未更换或安装日常使用的 omp-desktop，也未发送消息给模型。

**签名验证**：只在当前用户下信任自签证书时，`SignTool` 可以验签，但本机安装服务曾以 `0x800B0109` 拒绝注册。测试按[微软 MSIX 签名指南](https://learn.microsoft.com/en-us/windows/msix/package/create-certificate-package-signing)使用临时本机公证书；正式分发使用受信任的发布签名。

## 只读检查 Windows 能否发现 OMP

从 Visual Studio x64 原生工具命令行运行以下脚本。它自行生成测试 ZIP，直接让 Windows 枚举可接收的应用，既不打开分享菜单，也不发送文件。需要包含 `TransferTargetWatcher` 的 Windows SDK 和系统版本。

```powershell
powershell.exe -NoProfile -File plugins/windows-chat-share/windows/discover-share.ps1
```

结果包含 `default`（系统默认数量）和 `expanded`（上限 20）；当前用户有且只有一个 OMP 测试接收器时，还会运行 `exact`（只查该接收器的应用身份）。只报告总数与 OMP 是否匹配，不输出其他应用名称或 ID。本机未装测试接收器时，默认上限为 0、返回 0 个；指定上限 20 后返回 7 个。因此不能只凭默认查询为空判断注册失败，也不能把未注册时查不到 OMP 当作清单故障。

### Windows 11 26200.9974 对照结果

两版分别注册后用同样的合成 ZIP 查询，包身份、签名者、接收器二进制和 `StorageItems` 声明均相同。唯一差别是 `SupportedFileTypes`：原版只声明 `.zip`，测试版声明 `SupportsAnyFileType`。

| 查询方式 | 原版：仅 `.zip` | 测试版：所有文件类型 |
|---|---|---|
| 默认上限 0 | 0 个 | 0 个 |
| 指定上限 20 | 7 个，没有 OMP | 8 个，包含可用的 OMP |
| 按已注册的 OMP 身份查询 | 0 个 | 1 个，OMP 可用 |

因此正式清单现在用 `SupportsAnyFileType` 参与 Windows 菜单匹配，接收器的 ZIP 检查保持不变。上表是只读枚举证据；实际点击和原件读回见上面的实收记录。
