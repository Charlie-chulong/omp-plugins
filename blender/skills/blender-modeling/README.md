# blender-modeling（随插件捆绑）

> 本 skill 随原生 `omp-blender-plugin` 3.1.0-alpha.1 捆绑，通过 `omp.skills` 与 `resources_discover` 发现。
> 安装并在 OMP 会话加载扩展即可使用，不需要单独下载、软链或安装 DSH 宿主。

## 用户怎么用

- 在目标 OMP 会话加载或重载插件后，`blender-modeling` 出现在原生技能目录中。
- 建模、参考图还原、装配体检等任务按 `SKILL.md` 的流程选择工具；可手动让模型加载该技能确认。
- 如有单独安装的同名技能副本，在宿主的技能目录中检查实际加载路径。

> ⚠ `SKILL.md` **必须保留 YAML frontmatter**（`name` / `description` / `license`）——加载器靠它建技能目录。

## 内容（v2.6 · 架构优先）

- `SKILL.md` —— **插件架构优先的建模/装配作业指导书**：先 catalog → plan op → GUI 实例或后台作业 → 回执/verdict → 门/交付；含标准状态机、工具选择矩阵、参考图量测、装配修复/门/导出、白模与 Seedance 参考包、同机位 QC、缺陷评估、GUI 序列帧、多 Agent 协议与反模式。通用 Blender 配方降为附录 A（深水参考，不是首选路径）。
- `references/modeling-overview.md` —— 上游英文原文收录（深水参考；不替代插件架构）。
- `references/multiview-calibration.md` —— 三视图联立标定脚本（可 `--selftest`；与 img_calib/shapesolve 配套）。
- `references/参考图通用还原SOP.md` —— 参考图还原九步（优先 img_digest/probe/measure/calib；无标定不写 mm）。
- `references/验收清单.md` —— 独立验证子代理专用（优先 audit/asm_gate/gate_run/visualreport/eval；约 4.2k 字符）。
- `references/曲面算法.md` —— surface_* 曲面包速查：loft/sweep/patch → tessellate → validate → export，verdict 三态与 M3/M5 限制。

> **架构优先**：有 plugin op 就不许手写等价几何/验收；catalog 里没有对应能力才写 bpy，并且仍必须回插件门验收。

## 许可与来源

- 本目录内容：**MIT**（见 [LICENSE](LICENSE)），Copyright © 2026 sixtyseven67。
- 派生自两个 MIT 项目（决策树 / 配方 / 坑表 / 六步总纲等），工具调用已改写为本插件的六工具调用：
  [RobLe3/cc-blender-skill](https://github.com/RobLe3/cc-blender-skill) ·
  [arjun988/blender-skills](https://github.com/arjun988/blender-skills)。
- 完整归属与本地改动见 [NOTICE.md](NOTICE.md)。
- 独立分发镜像（历史仓库）：<https://github.com/sixtysevenlf/dsh-skill-blender-modeling>。

---

**同步口径**：v2.6（2026-10-21）已按插件架构重写 SKILL.md 并校正 references；此后**以本仓库为真源**维护，独立仓库仅作镜像/历史。
