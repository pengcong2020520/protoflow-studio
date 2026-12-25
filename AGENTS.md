# ProtoFlow Studio — 仓库开发规范

本项目是本机运行的桌面全景原型工作台，当前架构以 [docs/reference/architecture.md](docs/reference/architecture.md) 为权威源；[docs/PROJECT_BLUEPRINT.md](docs/PROJECT_BLUEPRINT.md) 仅作早期设计归档。

## 核心架构纪律
1. **单一产品主线**：`desktop/`（Electron 外壳与原子工作区存储）+ `studio/`（引导式探索画布、无限全景画板、组件编辑与交互预览播放器）+ `server/`（回环本机服务与工作流引擎）。不得重新引入第二套前端或多余服务端控制台。
2. **统一执行层与安全隔离**：
   - 所有模型调用必须经由 `server/harness/` 的统一 `HarnessAdapter` 接口（`agy-cli` / `codex-cli` / `opencode-cli` / `claude-cli` / `kimi-cli` / `pi-cli` / 内存态 `compatible` 自定义 API / 离线测试 `mock`）；
   - 桌面端默认不自动连接引擎，必须由用户主动触发并完成 `probe` 校验；`/api/system/*` 保持显式返回 `404`；
   - CLI 在独立临时目录中执行，禁用工具与会话持久化，报错经脱敏分类返回；自定义 API 密钥仅驻留进程内存。
3. **三件事分开放**：
   - `agents/` 与 `skills/` 为受信只读配置（3 个 Agent、3 个 Skill），严禁允许模型写入；
   - 确定性 Workflow 引擎负责调度、校验、盲审去重与实机验证；
   - `projects/` 为用户本机数据工作区，桌面端通过 `desktop/workspace.cjs` 做版本与校验和原子落盘。
4. **结构化渲染与契约同步**：所有模型输出必须符合 `shared/contracts.ts` 与 `schemas/*.schema.json`；修改契约后必须运行 `npm run schemas` 保持同步；原型 HTML 经白名单清洗后在禁脚本/禁网络的沙箱 iframe 中渲染。
5. **排版与连线质量**：自动泳道排版必须保证一条链路一排、子页正下方分叉、正交 SVG 箭头零交叉且终点不压 `.frame-tag` 标题文字。

## 验证与交付流程
每次改动后至少执行：
- `npm run schemas && git diff --exit-code -- schemas`
- `npm run build`
- `npm test`
- 涉及 `desktop/`、`studio/` 或 `server/index.ts` 时运行 `node scripts/desktop-smoke.mjs`

向远端交付时严禁直推 `main`（已启用分支保护），必须走完整闭环：
1. 从最新 `main` 切出独立特性分支（`feat/...`、`fix/...`、`docs/...`、`refactor/...`）；
2. 本地验证并提交后推送分支，通过 `gh pr create` 创建 PR；
3. 等待 GitHub Actions CI（`verify`）全部通过后合并 PR 并删除远端分支；
4. 切回 `main` 执行 `git pull --ff-only` 同步最新代码到本地，并安全删除本地已合并分支。
