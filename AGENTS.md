# ProtoFlow Studio — 仓库开发规范

本项目是本地运行的「全景原型链路交互生成器」Web 应用，完整架构设计以 `docs/PROJECT_BLUEPRINT.md` 为唯一权威源。

## 核心架构纪律
1. **组合 B 执行层纪律（不自造底层协议）**：所有模型调用必须经由 `server/harness/` 下的统一 `HarnessAdapter` 接口；首期默认用本机官方 `agy-cli` 复用 Google 订阅（严禁在第三方 SDK 中私自挂载 Google 个人 OAuth），OpenAI 订阅与多模型通道通过 `@earendil-works/pi-ai` + `@earendil-works/pi-agent-core`（内置 `openai-codex` OAuth）实现，同时保留可选 `codex-cli` 适配器，支持网页端一键切换与自动回退。
2. **三件事分开放**：
   - `agents/` 与 `skills/` 为受信配置，严禁允许模型写入；
   - 确定性 Workflow 引擎负责调度、校验、落盘与人工确认门禁（可以提议，不能自批）；
   - `projects/` 为用户数据工作区，每个项目自包含且每次变更前自动打快照。
3. **结构化渲染优先**：所有原型页面必须符合 `schemas/` 下的 JSON Schema 并由 HTML/CSS 实时渲染；严禁生成 Emoji；默认启用「严格唯一入口」与「零孤立按钮」Linter 检查。
4. **排版与连线质量**：自动泳道排版必须保证一条链路一排、子页正下方分叉、正交 SVG 箭头零交叉且终点不压 `.frame-tag` 标题文字。

## 里程碑推进顺序
严格按 `docs/PROJECT_BLUEPRINT.md` 第 9 节的 `M1 → M2 → M3 → M4` 顺序开发；每个里程碑完成后必须补齐对应离线单测（使用 `mock.adapter.ts`）并在本地浏览器完成真实 `agy-cli` 端到端验收后再进入下一阶段。
