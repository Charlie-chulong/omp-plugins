# Vibe Learning for OMP Desktop

从 OMP Desktop 侧栏打开 **Vibe Learning**，选一个本机项目，再问「这个项目从哪里启动？」。Desktop 智能体会用已配置的模型回答。选择项目、解释和图解都在中央内容区，左侧仍可切回项目、历史记录或其他插件。无需安装命令行工具，也不用打开浏览器。

## 1. 安装或升级

在 `omp-desktop` 源码目录构建插件：

```bash
npm run build --workspace=@omp-desktop/plugin-vibe-learning
```

在 Desktop 打开**设置 → 插件 → 发现 → 从文件夹安装**，将目标选为**本机 Desktop**，选择 `plugins/vibe-learning`。确认授权后启用 Vibe Learning。问答使用本机 Desktop 的智能体和模型配置。

从旧版升级时，从同一目录重新安装，沿用原安装 ID（默认为 `vibe-learning`），重新授予新增的智能体权限，再启用插件。不用清除数据，也不用重启后端。

已安装当前版本且权限未变时，在插件详情点**重启／重载**即可更新插件代码。中央内容区和侧栏布局由 Desktop 前端控制，须使用包含本次修复的 Desktop 前端。

## 2. 开始学

首页只显示本机 Desktop 项目和已有学习项目。进入项目后，点输入框左下角的模型名称，可搜索本机的 OMP 模型或 **Antigravity CLI (AGY)** 模型。AGY 要在本机安装并登录；如果模型列表暂不可用，完成登录后在下拉框中点**重试**。不切换就使用 Desktop 的 OMP 默认模型。

按 Enter 或点右下角的圆形箭头发送，Shift+Enter 换行。回答时，箭头变成停止按钮；取消会把问题放回输入框。选中的模型无法启动时，问题会留在输入框，插件不会换一个模型代答。

回答里的图解跟随 Desktop 的深色／浅色主题。分步图翻页时只显示当前步骤的说明，已经画出的流程节点仍可保留；如果说明没画在图里，就显示在图下方。选中文字点**追问**，或点**复述**用自己的话讲一遍。复述页里的图可以收藏到该项目的**思维模型**。

## 3. 数据与权限

- **学习记录**：仍位于 Desktop 用户数据目录的 `desktop-plugins/data/<安装 ID>/native/`。已有问答、复述和收藏沿用原数据。手动迁移独立版时，先停用插件，再把 `~/.vibe-learning/` 中含 `topic.json` 的项目目录复制到这里。
- **智能体权限**：`agents.events`、`agents.create` 和 `agents.prompt` 用于列出本机项目、建立学习会话、接收回答和取消。OMP 使用询问模式和 Chat 工作流；AGY 沿用 Antigravity CLI 的权限规则。插件不会代你批准额外权限。
- **本机权限**：`native.main` 用于保存本机学习记录、读取旧版资料，以及在你主动点击时打开资料链接或旧版课程视频。保存的 Markdown 写入学习数据目录，而非所选项目。

学习交互和回答格式来自 [Vibe Learning](https://github.com/Tasihi89/vibe-learning)，保留其 [MIT 许可](LICENSE)。
