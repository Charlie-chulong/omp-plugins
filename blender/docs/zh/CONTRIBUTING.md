# 为 OMP × Blender 做贡献

[English](../../CONTRIBUTING.md)

感谢你抽出时间参与。这个项目让 AI 助手能直接、可验证地操作一个真实的 Blender 会话。Issue 和 Pull
Request 中英文都欢迎。

动手之前请先读 [中文 README](./README.md)（或 [English README](../../README.md)）和 [AGENTS.md](../../AGENTS.md)。
AGENTS.md 说明各层怎么拼在一起、什么算“装好了”，以及命令的唯一事实源在哪里。

## 可以怎么贡献

- **Bug 报告**：附上复现步骤、`package.json` 里的确切版本，以及 `doctor` 端点的返回。
- **文档**：两个 README、`docs/`、架构说明，以及 `skills/blender-modeling/` 下的随包 skill。面向用户的
  中文指南保持中文；面向 AI 的文档保持英文。
- **测试**：能复现真实 bug 的失败测试，比没有测试的修复更有价值。
- **代码**：`src/`（TypeScript 宿主侧）、`runtime/`（后端）、`extension/`（Blender 侧）。

## 开 issue 之前

1. 先搜索已有 issue 和 README 的常见故障一节。
2. 在最新版本上复现，不要用旧 tag。
3. **安全问题请走 [SECURITY.md](SECURITY.md)**，不要开公开 issue。

比 bug 修复更大的改动——新工具、协议变更、新依赖——请先开 issue 把方向谈清楚，再投入实现。

## 开发环境

前置条件：

- 开发与测试使用 Node.js **24.9** 或更高版本；CI 使用 Node 24。
- Blender **4.2 或更新版本**（扩展清单的最低要求）（GUI 模式需要随包 addon；无头模式只需要可执行文件）。
- Python **3.11+**；`npm run setup:dev` 会创建 `.venv` 并装好 Python 测试依赖。测试会自动
  探测 `.venv`；只有需要换解释器时才把 `PYTHON` 指向别处（Windows 另设
  `PYTHONIOENCODING=utf-8`、`PYTHONUTF8=1`）。
- 验证安装时需要支持原生扩展的 OMP 宿主；构建不依赖宿主源码。

从本地原生 OMP 源码目录准备开发环境：

    npm run setup:dev

`npm run setup:dev` 寻找 Python 3.11+，创建或复用 `.venv`，安装两份 requirements 中的测试依赖。
在 Desktop 工作区中先从仓库根目录运行 `npm install`；在独立检出中，脚本可安装本目录的 npm 依赖。
`--check` 只读检查，`--force` 重建 `.venv`（仅在独立检出中重装 npm 依赖）。生成目录不入库。

构建、typecheck、测试、lint、打包命令只在 [AGENTS.md §1](../../AGENTS.md#1-commands-single-source)
定义一次。请使用那里的命令，不要从更旧的文档里抄变体。正常 clone 已不再携带 `lib/`，本地跑后端前
需要先构建。

Blender 侧：从本包 `extension/dsh_blender_bridge.zip` 安装扩展，启用并点 **Connect**。GUI 路线要求 HTTP `/doctor` 返回 `addon.kind="ok"` 且附着到目标实例后取得原生图片；纯后台路线用 `blender_run` 完成作业并取回预期日志。

## 仓库结构

| 路径 | 是什么 |
|---|---|
| `src/` | 插件宿主侧的 TypeScript 源码，按 tools、host、plan、contracts 拆分 |
| `lib/` | 构建产物——生成物，3.0.0 起不入库，不要手改 |
| `runtime/` | 后端：engine、server、catalog、worker、无头 runner、Python 领域包 |
| `extension/` | Blender addon 包——唯一受支持的 addon |
| `skills/` | 随包的 `blender-modeling` skill，自动注册 |
| `tests/` | 单元、集成、端到端三层；见 [tests/README.md](../../tests/README.md) |
| `docs/` | 安装、配置、建模与架构说明 |

## 测试

分层和各层命令见 [tests/README.md](../../tests/README.md)。迭代时跑与改动对应的那一层，开 PR 前跑完整的
PR 门禁。大多数测试既不需要 Blender 也不需要 GUI；端到端层需要，且只在打标签和发布候选时跑，不进入
每次 PR。

测试失败是信息。不要用 skip、重试或放宽断言让它变绿；修因，或者报告。flaky 测试要有 issue、owner
和到期日。

## 修改 catalog

`runtime/` 里的 catalog 是 family、op 和计数的唯一事实源。改完后按 AGENTS.md §1 的命令刷新计数和
capability lock，再跑契约测试。在 PR 里说明 lock 为什么变；不要手改 lock 文件。

## Pull Request

- 一个逻辑改动对应一个任务；无关的格式调整不要混进 diff。
- 提交标题用约定式：`feat:`、`fix:`、`docs:`、`test:`、`perf:`、`chore:`。
- PR 需说明范围、测试证据、风险、回滚步骤和必要披露。
- PR 完整修复某个 issue 时，在描述里写 `Fixes #123`（每个 issue 一个关键词）；PR 合并进默认分支（`main`）后 GitHub 自动关闭。只修复一部分或仅关联用 `Refs #123`。关键词放在 PR 描述正文，不要放在评论或代码块里。
- [README.md](../../README.md) 与 [中文 README](./README.md) 要同步，
  [CONTRIBUTING.md](../../CONTRIBUTING.md) 与 [中文 CONTRIBUTING](./CONTRIBUTING.md) 同理；它们是同一份
  文档的两个版本，不是各自独立的页面。
- 在 [CHANGELOG.md](../../CHANGELOG.md) 的下一个版本标题下更新；有破坏性变更还要更新
  [MIGRATIONS.md](../../MIGRATIONS.md)。
- 修改边界或契约前先读 [docs/architecture.md](../../docs/architecture.md)，并让架构文档与代码同步。
- AI 协助要在 commit trailer 和 PR 两处披露；见 AGENTS.md §6。
- 不要提交 `node_modules`、虚拟环境、`__pycache__`、`.tgz` 产物或依赖软链。控制评审体积：单个 PR
  目标不超过 400 行改动。

## 发布流程

发布流程由发布清单与 [docs/architecture.md](../../docs/architecture.md) 负责。简言之：先核对发布门禁，同一次改动里更新
`package.json` 与 `src/constants.ts` 的 `PLUGIN_VERSION`，由 `prepack` 构建 `lib/`，把 extension zip 与
npm tarball 挂到 release，并在打 tag 前演练回滚。详细清单保存在本地重构工作区，不随仓库发布。

### 发布授权

当前工作区不包含独立发布工作流。本地安装或 smoke 成功，不代表 tag、npm 包或 GitHub release 已存在。

## 许可

宿主插件与仓库代码使用 [BSD-3-Clause](../../LICENSE)。随包的 Blender 扩展位于 [`extension/`](../../extension/)，
按 GPL-3.0-or-later 分发（见 [extension/LICENSE](../../extension/LICENSE)）；它是 MIT 上游的衍生版本，
归属声明见 [extension/NOTICE](../../extension/NOTICE)。提交贡献即表示你同意按所修改组件的许可证授权。
请保持尊重、假定善意；设计分歧没问题，人身攻击不行。