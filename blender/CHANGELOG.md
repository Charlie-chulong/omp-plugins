# CHANGELOG — omp-blender-plugin

## omp-blender-plugin 3.1.0-alpha.1（本地 OMP 适配）

- 使用原生 OMP 扩展入口加载插件，自动发现 `blender-modeling` 技能，并以原生文本和图片返回工具结果。无需 DSH profile、Web 客户端或 TUI 适配。
- 使用六个工具：`blender_session`、`blender_op`、`blender_py`、`blender_see`、`blender_run`、`blender_inspect`。Blender 扩展 2.0.0（协议 12）主动连到本机 Gateway，默认地址为 `127.0.0.1:39877`。无 GUI 的独立脚本和渲染走后台作业队列。
- Blender 选区在指定 OMP 会话暂存，随用户下一条消息交付一次，不更改草稿。保留会话归属、人工暂停和写入授权。
- 移除上游重构规格、历史验收报告、旧探针及独立技能安装和发布脚本。安装、升级与验收从 [README](README.md) 进入，继续随包提供 Blender 桥接扩展和建模技能。

更早版本的改动见[上游 DSH Blender 更新日志](https://github.com/sixtysevenlf/dsh-blender-plugin/blob/main/CHANGELOG.md)。
