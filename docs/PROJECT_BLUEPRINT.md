# ProtoFlow Studio — 全景原型链路交互生成器 · 工程落地总方案

> [!NOTE]
> **归档说明**：本文档记录早期 M1–M4 双轨（Web + 组合 B）设计方案，现已收敛为单一 **ProtoFlow Studio 桌面客户端**（`desktop/` + `studio/` + `server/`）。当前实际实现与架构以 [docs/reference/architecture.md](reference/architecture.md) 为准。

> **适用方式**：本文档为可直接放入新 GitHub 仓库（如 `docs/PROJECT_BLUEPRINT.md`）的完整工程实施方案（**组合 B 最终版**）。首期定位为 **本地运行的 Web 应用**（Node.js ≥ 24，零 Docker 依赖），完整纳入 **强制异构 3 选 1、换一换、多选融合、上传参考图、随时一键生成全景图、单页再出 3 版与联动影响替换、链路锁定、随时会话补充、高清 PNG/HTML 导出**；架构吸收 [`learn-codex-harness`](https://github.com/pengcong2020520/learn-codex-harness) 的声明式 Agent/Skill/Workflow 分层，执行层采用 **组合 B**：首期默认通过本机 **`agy CLI`** 复用 Google 订阅跑通全链路，同时引入 **[`earendil-works/pi`](https://github.com/earendil-works/pi)**（`@earendil-works/pi-ai` + `@earendil-works/pi-agent-core`）原生接入 **OpenAI（ChatGPT Plus/Pro）`openai-codex` OAuth 订阅** 及数十个主流 API Key 模型，并预留可选 `Codex CLI` 适配器，支持在网页端随时一键切换。

---

## 1. 背景复盘：这套工作流为什么有效

「店小助 · 智聊」接入名册工作台时需要统一的视觉规范。通用工作台要同时支持新产品的自由探索和已有平台的视觉延续。以下六项操作贯穿原型设计和评审。

1. **首屏探索与换一换**　自由探索每轮提供三套不同的构图和视觉语言，连续换两次后能比较九版。选定风格或沿用已有品牌后，再在统一视觉下探索布局、信息层级与操作方式。
2. **多选融合**：在探索过程中高频出现“取图 1 的顶部卡片 + 图 2 的复盘 + 图 3 的左侧排程”，支持勾选 2–3 张卡片加融合指令生成新 3 版。
3. **随时上传参考图 + 对话补充**：随时贴入一张参考图（如收件箱、话术抽查卡片）或补充业务节奏与红线（如禁止一切 Emoji、微信头像聊天气泡、严格唯一入口）。
4. **任意步骤「立即生成全景图」**：不必强制走完所有层级，选好主干方向后一键推演并展开完整的多泳道全景交付画板（一条业务链路一排，单页多子页向下正交展开）。
5. **单页重生成 3 版 + 智能联动传播**：对全景图中任意单页不满意，可针对该页再出 3 版；选定替换后自动推演对上下游页面、入口按钮、连线的连锁影响，人工确认后连带同步替换。
6. **链路锁定 + 结构化规范体检**：已满意的链路可锁定保护（不被误改）；所有原型采用 **结构化 Graph DSL + 实时 HTML/CSS 渲染**（而非模糊生图），自动检查孤立按钮、重复入口与全局红线，支持导出无损高清 PNG 与离线 HTML。

---

## 2. 总体架构（吸收 `learn-codex-harness` 核心理念）

### 2.1 五条核心工程原则

1. **Agent = 模型 + Harness（不自造底层协议与循环）**：Google 订阅侧直接复用本机官方 `agy CLI`（规避第三方 Google OAuth 封号与审批限制）；OpenAI 订阅与多模型侧直接引入 `@earendil-works/pi-ai` / `@earendil-works/pi-agent-core`（内置 `openai-codex` OAuth 与统一多模型流式 SDK），业务代码专注做队列、图谱联动与人工审批。
2. **s03–s04 服务化与 SSE 事件流**：本地常驻 Node.js 服务持有任务队列与执行状态，客户端刷新不丢进度；通过 SSE 实时向前端推送每个 Agent 的阶段、并行进度与产物。
3. **s05 声明式 Agent 装配与版本校验**：每个 Agent 由独立的 `agent.json` + 角色 Markdown + 绑定的 Skills 装配，启动时通过 JSON Schema 校验配置与文件哈希。
4. **s10 三件事分开放 + 可以提议，不能自批**：
   - **Skill（`skills/*/SKILL.md`）**：只教方法、模板与规则，**绝不授予写权限**，放在受信代码目录中。
   - **Workflow（服务端确定性状态机）**：**只管边界、并行调度、人工确认门禁（`waiting`）与结果验收**，不管内部思考路径。
   - **Workspace（`projects/<project-id>/`）**：只存放用户项目数据、上传参考图、图谱与版本快照。
   - **审批门禁**：模型只能「提议」（如产出 3 选 1 候选方案、产出《联动变更确认单》），只有用户在网页点击确认后，服务端才写入主图谱并打快照。
5. **混合 Harness 架构（本地吃订阅 + 未来零改上云）**：统一 `HarnessAdapter` 接口——本地开发默认走 `agy-cli`（Google 订阅）+ `pi-sdk`（`openai-codex` 订阅，无需另装 Codex CLI）；未来部署上云只需在 `pi-sdk` 中切换为标准 API Key Provider（如 `google` / `openai` / `anthropic` / `openrouter`），上层 Agent/Skill/Workflow 一行代码不改。

### 2.2 系统分层架构图

```mermaid
flowchart TB
    subgraph WEB["本地 Web 前端（React + TypeScript + Tailwind，http://127.0.0.1:4318）"]
        V1["探索画布<br/>3选1 / 换一换 / 多选融合 / 参考图"]
        V2["全景交付画板<br/>多泳道排版 / 正交SVG箭头 / 链路锁定 / PNG导出"]
        V3["单页重塑面板<br/>局部再出3版 / 联动变更确认单"]
        V4["常驻会话侧栏 & 引擎设置<br/>对话补充 / 全局红线 / agy与Pi-OpenAI一键切换"]
    end

    subgraph SRV["本地常驻服务（Node.js 24 + Fastify/Express + SSE）"]
        API["REST API + SSE 事件总线"]
        WFE["确定性 Workflow 状态机<br/>排队 / 3路并行 / waiting审批门禁 / 验收"]
        GRP["Graph DSL 引擎<br/>依赖图 / 联动Diff / 规则Linter / 快照回滚"]
        LAY["自动泳道排版与正交避障 SVG 路由引擎"]
        EXP["高清导出服务（Playwright / Headless Chrome → PNG / HTML）"]
    end

    subgraph DEF["声明式配置层（受信目录，热校验）"]
        AG["5 个声明式 Agent（agents/*.json + roles/*.md）"]
        SK["8 个方法论 Skill（skills/*/SKILL.md）"]
        SC["JSON Schema 强约束契约（schemas/*.schema.json）"]
    end

    subgraph HAR["组合 B 执行层（统一 HarnessAdapter 接口）"]
        H1["AgyCliAdapter（首期默认 · Google 订阅）<br/>agy --print --output-format stream-json --json-schema"]
        H2["PiSdkAdapter（@earendil-works/pi-ai + pi-agent-core）<br/>内置 openai-codex OAuth（OpenAI 订阅）+ 全主流 API Key 模型"]
        H3["CodexCliAdapter（可选备选 · 官方 Codex CLI）<br/>codex exec --output-schema / codex app-server"]
    end

    WEB <-->|"REST + SSE"| API
    API --> WFE
    WFE --> GRP
    GRP --> LAY
    LAY --> EXP
    WFE -->|"装配角色+Skill+Schema"| DEF
    DEF -->|"按全局或单Agent配置路由"| HAR
```

---

## 3. GitHub 仓库推荐目录结构

新建独立仓库时，直接按如下结构初始化：

```text
protoflow-studio/
├── AGENTS.md                           # 给编码 Agent 的仓库级开发规范（见第 10 节）
├── README.md                           # 启动说明、本机 agy/codex 环境检测指南
├── package.json                        # Root workspace（Node >= 24）
├── docs/
│   └── PROJECT_BLUEPRINT.md            # 本文档（唯一架构权威源）
├── agents/                             # s05 声明式 Agent 装配目录
│   ├── intake-analyst/
│   │   ├── agent.json
│   │   └── role.md
│   ├── architect-diverger/
│   │   ├── agent.json
│   │   └── role.md
│   ├── panorama-composer/
│   │   ├── agent.json
│   │   └── role.md
│   ├── ripple-coordinator/
│   │   ├── agent.json
│   │   └── role.md
│   └── quality-linter/
│       ├── agent.json
│       └── role.md
├── skills/                             # s10 受信方法论 Skills（可独立迭代）
│   ├── parse-brief/SKILL.md
│   ├── extract-reference-ui/SKILL.md
│   ├── diverge-3-layouts/SKILL.md
│   ├── fuse-prototypes/SKILL.md
│   ├── build-panorama-graph/SKILL.md
│   ├── ripple-impact-analysis/SKILL.md
│   └── mobile-ui-html-spec/SKILL.md
├── schemas/                            # JSON Schema 强校验输出结构
│   ├── agent-definition.schema.json
│   ├── intake-context.schema.json
│   ├── three-variants.schema.json
│   ├── panorama-graph.schema.json
│   └── ripple-proposal.schema.json
├── server/                             # 本地 Node.js 24 服务端
│   ├── index.ts                        # HTTP + SSE 入口（默认 127.0.0.1:4318）
│   ├── config/
│   │   ├── loader.ts                   # 加载校验 agents/*.json + 计算内容哈希
│   │   └── runtime-settings.ts         # 持久化默认引擎与按 Agent 路由配置
│   ├── harness/
│   │   ├── types.ts                    # 统一 HarnessAdapter 接口
│   │   ├── agy-cli.adapter.ts          # 本机 agy CLI 适配器（首期默认 · Google 订阅）
│   │   ├── pi-sdk.adapter.ts           # @earendil-works/pi-ai + pi-agent-core（OpenAI OAuth + API Key）
│   │   ├── pi-oauth-manager.ts         # 本地 OAuth 登录桥接（openai-codex 浏览器回调 + auth.json）
│   │   ├── codex-cli.adapter.ts        # 可选：本机官方 Codex CLI / App Server 适配器
│   │   ├── registry.ts                 # 引擎路由 + doctor 连通性体检
│   │   └── mock.adapter.ts             # 离线单测用确定性 Mock 适配器
│   ├── workflow/
│   │   ├── engine.ts                   # 确定性状态机与队列调度
│   │   ├── sse-bus.ts                  # 按 projectId/jobId 广播事件流
│   │   └── pipelines/                  # explore / fuse / panorama / ripple 四条主流水线
│   ├── graph/
│   │   ├── store.ts                    # 本地文件系统读写与 snapshots 版本快照
│   │   ├── diff-ripple.ts              # 基于依赖图计算上下游影响与锁定冲突
│   │   ├── linter.ts                   # 规则体检仪（孤立按钮 / 重复入口 / Emoji）
│   │   ├── layout-engine.ts            # 自动泳道排版 + 正交避障 SVG 路由
│   │   └── html-renderer.ts            # 将 Graph DSL 渲染为独立全景 HTML
│   └── export/
│       └── png-exporter.ts             # 调用本机 Chrome Headless / Playwright 导出无损 PNG
├── web/                                # React + TypeScript + Vite + Tailwind 前端
│   └── src/
│       ├── pages/WorkspacePage.tsx
│       ├── components/
│       │   ├── ExploreCanvas/          # 树状 3 选 1、换一换、多选融合栏、参考图上传
│       │   ├── PanoramaBoard/          # 无限画布、泳道锁定、SVG 箭头层、节点卡片
│       │   ├── NodeReshapeDrawer/      # 单页再出 3 版 + 联动变更确认单
│       │   ├── CopilotSidebar/         # 常驻会话补充、参考图上传、全局红线、Agent 进度条
│       │   ├── LintBadgePopover/       # 规范体检问题清单与定位高亮
│       │   └── SettingsModal/          # agy / Pi(OpenAI OAuth & API Key) / Codex 一键切换与体检
│       └── services/api.ts             # REST + EventSource 封装
├── projects/                           # 用户本地项目数据目录（加入 .gitignore）
└── tests/                              # 离线单元测试与端到端冒烟脚本
```

---

## 4. 核心数据模型与 JSON Schema 契约

采用 **结构化 Graph DSL** 是整个系统能够实现「高清晰渲染 + 单页重生成 + 自动联动 + 孤立按钮检测」的基石。

### 4.1 项目上下文（`projects/<id>/project.json`）

```json
{
  "id": "proj_20261220_01",
  "name": "店小助·智聊重构",
  "createdAt": "2026-12-20T22:00:00Z",
  "businessContext": [
    "核心定位：1对1私聊营销工作台，非无反馈群发",
    "月度营销节奏：前期团品订货 → 小单拉新与追单翻单 → 大单复购"
  ],
  "globalRules": [
    { "id": "no-emoji", "label": "禁止一切 Emoji 表情", "enabled": true, "enforcedByLinter": true },
    { "id": "unique-entry", "label": "严格唯一入口（禁止两处跳同一页）", "enabled": true, "enforcedByLinter": true },
    { "id": "zero-orphan-actions", "label": "零孤立按钮（每个按钮必有目标页或明确状态态）", "enabled": true, "enforcedByLinter": true },
    { "id": "wechat-chat-style", "label": "所有聊天页使用微信左右头像气泡风格", "enabled": true, "enforcedByLinter": false }
  ],
  "references": [
    {
      "id": "ref_01",
      "filePath": "references/inbox-style.png",
      "scope": "node",
      "targetHint": "先清漏看收件箱",
      "extractedSummary": "顶部4个状态Tab（全部/转人工/订货/已处理）+ 每卡底部3操作按钮"
    }
  ],
  "harnessPreference": {
    "defaultAdapter": "agy-cli",
    "piProvider": "openai-codex",
    "piModel": "gpt-5.4",
    "agentOverrides": {
      "intake-analyst": "agy-cli",
      "architect-diverger": "agy-cli",
      "panorama-composer": "pi-sdk",
      "ripple-coordinator": "agy-cli"
    }
  }
}
```

### 4.2 强制异构 3 选 1 响应契约（`schemas/three-variants.schema.json`）

自由探索时，模型根据业务需求独立提出空间构图、视觉语言与适用理由。初次规划和重新探索视觉时，工作流先按 `schemas/visual-recipes.schema.json` 取得三个方向。已有明确视觉来源时，使用 `recipes` 契约并继承所选规范。

自由探索的首屏在渲染后进入看图比对。工作流将本轮与本项目已完成的自由探索首屏合成带编号的截图，通过「规范体检」取得 `visual-review` 逐对判断。排版或风格相似时，工作流选出需重画的本轮方案，通过 `visual-replacement` 重新生成构图、视觉和页面，再次截图比对。通过后才允许选定或融合。具体规则见[视觉探索](reference/architecture.md#视觉探索)。

每次 3 选 1、换一换、多选融合或单页再出 3 版，工作流汇总并校验三张候选卡片。

```json
{
  "stepId": "explore_l1_round_2",
  "excludedRecipesApplied": ["single-list+time+manual"],
  "variants": [
    {
      "variantKey": "A",
      "title": "今日节奏清单（主线推进型）",
      "recipe": {
        "layoutSkeleton": "vertical-priority-checklist",
        "infoDimension": "daily-marketing-rhythm",
        "interactionModel": "ai-copilot-with-manual-gate"
      },
      "designRationale": "按早中晚节奏排优先级，把最紧急的漏看放顶部，底部保留语音快捷入口。",
      "htmlFragment": "<div class=\"frame\">...</div>",
      "actions": [
        { "actionId": "act_clear_inbox", "label": "去处理 ›", "kind": "navigate", "suggestedTargetTitle": "先清漏看收件箱" },
        { "actionId": "act_voice", "label": "长按说话", "kind": "drawer", "suggestedTargetTitle": "AI 助手抽屉" }
      ]
    }
  ]
}
```

### 4.3 全景原型图谱契约（`projects/<id>/graph.json`）

```json
{
  "version": 12,
  "lanes": [
    { "id": "lane_01", "order": 1, "code": "链路 01", "title": "首屏与日常漏看处理", "locked": true },
    { "id": "lane_02", "order": 2, "code": "链路 02", "title": "月度营销节奏与自动排程", "locked": false }
  ],
  "nodes": [
    {
      "id": "node_1_1",
      "code": "1.1",
      "laneId": "lane_01",
      "level": "L1",
      "title": "智聊首屏（今日节奏清单）",
      "parentNodeId": null,
      "placement": "main-row",
      "recipe": { "layoutSkeleton": "vertical-priority-checklist", "infoDimension": "daily-marketing-rhythm", "interactionModel": "ai-copilot" },
      "htmlFragment": "<div class=\"frame\">...</div>",
      "actions": [
        { "actionId": "act_inbox", "label": "去处理 ›", "kind": "navigate", "targetNodeId": "node_1_2", "anchorYRatio": 0.42 },
        { "actionId": "act_toggle_confirm", "label": "已确认 ✓", "kind": "inline-state", "stateDesc": "卡片切换为绿色已确认态" }
      ]
    }
  ],
  "edges": [
    {
      "id": "edge_1_1__1_2",
      "fromNodeId": "node_1_1",
      "fromActionId": "act_inbox",
      "toNodeId": "node_1_2",
      "label": "① 点「去处理 ›」",
      "color": "red"
    }
  ]
}
```

### 4.4 联动变更确认单契约（`schemas/ripple-proposal.schema.json`）

遵循 `s10`「可以提议，不能自批」原则：选中新单页替换后，先输出本结构供用户在网页端勾选审批，再执行原子替换：

```json
{
  "proposalId": "rip_001",
  "targetNodeId": "node_2_3",
  "chosenVariantKey": "B",
  "summary": "新页面移除了底部「确认名单」按钮，改为顶部勾选即时生效+底部语音微调。",
  "impacts": [
    {
      "impactId": "imp_1",
      "scope": "upstream",
      "affectedNodeId": "node_2_2",
      "laneLocked": false,
      "changeType": "update-edge-and-copy",
      "reason": "父页 2.2 中「确认排程」提示已不需要，同步简化为卡片内绿色确认态",
      "autoSelected": true,
      "patchedNode": { "...": "完整更新后的节点结构" }
    },
    {
      "impactId": "imp_2",
      "scope": "downstream",
      "affectedNodeId": "node_2_3_confirm",
      "laneLocked": false,
      "changeType": "archive-orphan-node",
      "reason": "原「确认成功页」已无入口按钮指向，建议从全景图移除",
      "autoSelected": true
    },
    {
      "impactId": "imp_3",
      "scope": "cross-lane",
      "affectedNodeId": "node_1_1",
      "laneLocked": true,
      "changeType": "warning-locked-lane",
      "reason": "链路 01 已锁定，默认跳过自动修改，若需同步请手动勾选放行",
      "autoSelected": false
    }
  ]
}
```

---

## 5. 组合 B 执行层详细设计（`agy CLI` 默认 + `earendil-works/pi` SDK + 可选 `Codex CLI`）

### 5.1 为什么采用组合 B？
- **Google 订阅侧（必须走 `agy CLI`）**：经核查 `earendil-works/pi` 最新源码，旧版 `google-gemini-cli` / `google-antigravity` OAuth 已移除，现存 `google-ai-ultra` 要求应用向 Google 单独申请获批专属 `peruserquota` OAuth Client；因此本地复用 Google 订阅最安全、合规、开箱即用的唯一路径就是调用本机官方 **`agy CLI`**。
- **OpenAI 订阅与多模型侧（用 `earendil-works/pi` SDK）**：`@earendil-works/pi-ai`（`v1.10.0`）原生内置 `openaiCodexProvider()`（直接支持 ChatGPT Plus / Pro 订阅 OAuth 登录），同时内置 Google AI Studio、OpenAI、Anthropic、DeepSeek、OpenRouter 等数十个标准 API Key Provider，既能免装 Codex CLI 直接用 OpenAI 订阅，又天然打通了未来上云的 API Key 路线。

### 5.2 统一适配器接口（`server/harness/types.ts`）

```ts
export type HarnessId = 'agy-cli' | 'pi-sdk' | 'codex-cli';

export interface HarnessRunRequest {
  runId: string;
  agentId: string;
  workspaceDir: string;          // 严格限定在 projects/<projectId>
  systemInstructions: string;    // role.md + 已授权 SKILL.md 拼接
  userPrompt: string;            // 当前任务指令 + 上下文 JSON
  schemaPath: string;            // 强制结构化输出的 JSON Schema 文件路径
  imagePaths?: string[];         // 用户上传的参考图本地绝对路径（用于多模态读图）
  conversationId?: string;       // 可选：会话接续 ID
  piOverride?: { providerId: string; modelId: string }; // 仅 pi-sdk 生效
  timeoutMs?: number;
  onEvent?: (evt: HarnessStreamEvent) => void;
}

export interface HarnessRunResult<T = unknown> {
  harness: HarnessId;
  providerLabel?: string;        // 如 agy-cli / pi:openai-codex / pi:google
  conversationId?: string;
  structuredOutput: T;           // 已通过 JSON Schema 校验的结果
  rawText: string;
  durationMs: number;
}

export interface HarnessAdapter {
  id: HarnessId;
  displayName: string;
  doctor(): Promise<{ available: boolean; version?: string; authenticated?: boolean; detail: string }>;
  run<T>(req: HarnessRunRequest): Promise<HarnessRunResult<T>>;
}
```

### 5.3 `AgyCliAdapter`（首期默认 · 复用本机 Google 订阅）

基于本机已实测可用的 `agy 1.6.1`：
- **核心启动命令**：
  ```bash
  agy --print \
    --output-format stream-json \
    --json-schema "<schemaPath>" \
    --add-dir "<workspaceDir>" \
    [--conversation "<conversationId>"] \
    --mode auto
  ```
- **Prompt 与参考图传递**：
  - 将 `systemInstructions + userPrompt` 通过 `stdin` 写入（避免超长命令参数被 shell 截断）。
  - 当 `imagePaths` 非空时，将参考图保存在 `<workspaceDir>/references/` 并在 prompt 中显式提供绝对路径，利用 `agy` 原生多模态读图能力解析界面布局、组件结构与视觉层级。
- **流式事件解析**：逐行读取 stdout 的 NDJSON，提取思考进度转为 `HarnessStreamEvent` 经 SSE 推送到网页端；结束后用 `Ajv` 做一次服务端 Schema 二次校验。
- **`doctor()` 自检**：执行 `agy --version`，确认命令可用且已登录。

### 5.4 `PiSdkAdapter`（组合 B 核心 · `@earendil-works/pi-ai` + `@earendil-works/pi-agent-core`）

直接作为项目 npm 依赖安装：
```bash
npm install @earendil-works/pi-ai @earendil-works/pi-agent-core
```
- **OpenAI 订阅 OAuth 接入（`pi-oauth-manager.ts`）**：
  - 使用 `@earendil-works/pi-ai` 内置的 `openaiCodexProvider()` 及其 OAuth 流程（`openai-codex`），在网页设置页点击「登录 OpenAI（ChatGPT Plus/Pro）」时，服务端启动本地回环回调服务并返回授权 URL，用户在浏览器完成登录后，凭据安全落盘到本地未提交的 `.local/auth.json`（加入 `.gitignore`），后续自动刷新 Token。
- **结构化输出与多模态读图**：
  - 通过 `@earendil-works/pi-ai` 统一流式调用接口（或 `@earendil-works/pi-agent-core` 的 `Agent` 实例，不挂载任何写文件工具以严守 `s10` 边界），将参考图转为 base64 image block 随消息发送；
  - 将 `schemaPath` 注入结构化输出约束，并配合服务端 `Ajv` 校验与自动重试 1 次纠错机制，流式 `text_delta` / `thinking_delta` 实时映射为 `HarnessStreamEvent` 推向前端 SSE。
- **未来无缝上云**：
  - 同一套 `PiSdkAdapter` 天然支持切换为任意内置 API Key Provider（`google`、`openai`、`anthropic`、`deepseek`、`openrouter` 等），日后部署服务器时只需配置对应环境变量即可直接切换，上层业务零改动。

### 5.5 `CodexCliAdapter`（可选备选 · 官方 Codex CLI）

如未来希望 OpenAI 侧也完全走官方 CLI（避免第三方 OAuth 变动），保留轻量备用实现：
- 支持 `codex exec --json --output-schema "<schemaPath>" --sandbox read-only -C "<workspaceDir>" [-i "<refImage>"] -`（与 `agy --print` 对称）；
- 亦可扩展支持 `codex app-server` JSON-RPC 模式（与 `learn-codex-harness` 一致）。

### 5.6 并行与降级策略
- 3 选 1 生成采用 **两阶段流水线**：
  1. 先调 1 次模型产出 3 组严格互斥的 `recipe`（耗时短、且能全局比对 `excludedRecipes` 防重复）；
  2. 再并行起 3 个子调用（`Promise.all`）按各自 `recipe` 生成高保真 `htmlFragment` + `actions[]`，实时通过 SSE 一张一张亮出卡片，大幅缩短用户等待体感；
  3. 某路引擎触发限流时，支持按配置自动回退到另一路已登录引擎（如 `agy-cli` ↔ `pi-sdk:openai-codex`）。

---

## 6. 五个声明式 Agent 与八个 Skill 的分工规格

| Agent ID | 角色职责 | 绑定 Skills | 允许写入 Workspace？ | 人工审批门禁 |
| --- | --- | --- | --- | --- |
| `intake-analyst` | 解析需求文本、会议纪要、参考图与会话补充，输出增量上下文与全局红线建议 | `parse-brief`<br/>`extract-reference-ui` | 否（服务端合并写入 `project.json`） | 仅红线变更时提示 |
| `architect-diverger` | 执行「强制异构 3 选 1」「换一换（排除历史配方）」「多选融合（2–3 卡取长补短）」 | `diverge-3-layouts`<br/>`fuse-prototypes`<br/>`mobile-ui-html-spec`<br/>`cleverless-prototype-design` | 否（写入候选池） | **必须人工 3 选 1** |
| `panorama-composer` | 基于当前已选定主干节点，补齐全部业务泳道、L1/L2/L3 页面、按钮与跳转连线 | `build-panorama-graph`<br/>`mobile-ui-html-spec`<br/>`cleverless-prototype-design` | 否（先经 Linter 校验后由服务端落盘） | 生成后进入画板可随时改/锁 |
| `ripple-coordinator` | 对指定单页再出 3 版；选定替换后分析依赖图，产出《联动变更确认单》与受影响页面补丁 | `diverge-3-layouts`<br/>`ripple-impact-analysis`<br/>`mobile-ui-html-spec`<br/>`cleverless-prototype-design` | 否（严守「可以提议，不能自批」） | **必须经确认单 `/confirm` 放行** |
| `quality-linter` | 确定性规则引擎 + 可选语义复核：检测孤立按钮、重复入口、Emoji 违规、文案缺漏 | `mobile-ui-html-spec`<br/>`cleverless-prototype-design` | 否（只输出诊断报告） | 一键触发自动修复提议 |

> **关键设计（参考 `s05`）**：启动时对每个 `agents/<id>/agent.json`、`role.md` 和关联 `SKILL.md` 计算 SHA-256 哈希；网页端设置页支持查看当前加载的 Agent 与 Skill 版本，改完 Skill Markdown 点击「重载 Agent 配置」即可立即生效。

---

## 7. 服务端 REST API 与 SSE 事件协议

### 7.1 核心 REST 接口

| 方法与路径 | 用途 |
| --- | --- |
| `GET /api/system/doctor` | 检测本机 `agy CLI`、`Pi SDK（OpenAI OAuth 登录态 / API Key）`、`Codex CLI` 及导出环境状态 |
| `POST /api/system/pi/oauth/openai-codex/start` | 触发 `@earendil-works/pi-ai` 内置 `openai-codex` OAuth 浏览器登录流并保存本地凭据 |
| `PATCH /api/system/harness` | 切换默认引擎、Pi Provider/Model 或按 Agent 指定引擎（`agy-cli` / `pi-sdk` / `codex-cli`） |
| `POST /api/projects` | 新建项目（支持初始需求文本 + 全局红线） |
| `POST /api/projects/:id/chat` | 常驻会话补充（自动识别：补充背景 / 追加红线 / 局部改单页） |
| `POST /api/projects/:id/references` | 上传参考图（multipart），自动触发 `intake-analyst` 解析布局特征 |
| `POST /api/projects/:id/explore/generate` | 生成当前层级的强制异构 3 选 1（支持 `parentNodeId`、`reroll: true` 换一换） |
| `POST /api/projects/:id/explore/fuse` | 多选融合（传入 `selectedVariantIds[]` + `fusionPrompt`），返回新 3 选 1 |
| `POST /api/projects/:id/explore/select` | 选定某张候选卡，推进探索树节点 |
| `POST /api/projects/:id/panorama/generate` | **立即生成全景图**（任意探索阶段均可调用，一次性展开完整图谱） |
| `PATCH /api/projects/:id/lanes/:laneId/lock` | 锁定 / 解锁某条业务泳道 |
| `POST /api/projects/:id/nodes/:nodeId/reshape` | 针对全景图单页 **再生成 3 版**（可附文字要求或参考图 ID） |
| `POST /api/projects/:id/nodes/:nodeId/propose-ripple` | 选中 3 版中的 1 版，生成《联动变更确认单》（不立即修改图谱） |
| `POST /api/projects/:id/proposals/:proposalId/confirm` | 用户在确认单勾选放行项后，原子执行连带替换 + 保存版本快照 |
| `POST /api/projects/:id/snapshots/:version/restore` | 一键回滚至任意历史版本快照 |
| `GET /api/projects/:id/lint` | 运行规范体检（孤立按钮 / 重复入口 / Emoji 违规） |
| `POST /api/projects/:id/export` | 导出整图高清 PNG / 按泳道分图 PNG / 离线自包含 HTML |

### 7.2 SSE 实时进度流（`GET /api/projects/:id/events`）

前端通过 `EventSource` 订阅以下结构化事件，避免等待黑盒：
- `job.queued` / `job.started`：显示当前调度了哪个 Agent、正在使用哪个执行通道（`agy-cli` / `pi-sdk:openai-codex` / `codex-cli`）与 Skill
- `agent.step`：流式展示阶段进度（如“正在规划 3 套互斥架构配方…” → “并行渲染方案 A/B/C（2/3）…”）
- `variant.ready`：单张卡片一完成就立刻在界面亮出，不必等 3 张全完
- `proposal.waiting_approval`：联动变更确认单就绪，前端自动弹出审批抽屉
- `graph.updated`：全景图谱与自动排版坐标更新，画布平滑刷新
- `lint.report`：最新体检角标数字更新

---

## 8. 自动泳道排版、正交连线与前端交互规格

### 8.1 自动泳道排版算法（彻底告别手工调像素）

基于本次交付「方案 E」验证过最清晰易读的布局规则，将其固化为确定性算法（`server/graph/layout-engine.ts`）：
1. **固定手机画框尺寸**：宽 `375px`，高 `706px`（内容紧凑页如抽查浮层支持自适应高度），画框上方 `28px` 预留给 `.frame-tag` 标题行。
2. **泳道纵向堆叠**：每条业务链路占一个泳道块；泳道内部分为 **主排（`main-row`）** 与 **分叉副排（`sub-row`）**。
   - 主排按 `L1 → L2 → L3` 从左向右展开，横向间距 `175px`（左起点 `60px` → `610px` → `1160px`）。
   - 当某页展开 2–3 个子页或状态页时，自动排布在父页下方 `118px` 的副排中，并按父节点位置做防交叉水平错位分配。
3. **正交避障 SVG 箭头**：
   - 同排右向箭头：起点精确锚定在父页对应按钮的 `anchorYRatio`，终点停在目标页左侧边缘 `8px` 处。
   - 向下分叉箭头：采用正交 `┳` / `┗` 折线，**箭头终点强制停在目标 `.frame-tag` 标题行上方 `6px` 处**，绝不压字；不同父节点的下展走廊分配独立通道，确保绝对零交叉。
4. **高清无损导出**：`html-renderer.ts` 将当前 `graph.json` + 自动排版坐标拼装为与方案 E 同等级的自包含 HTML，由 `png-exporter.ts` 调用本机 Chrome Headless（`--disable-http-cache` + 动态画布高度）输出高清无损 PNG。

### 8.2 前端核心交互体验细节

1. **顶部常驻动作条**：
   - 左侧：视图切换（`探索模式` / `全景画板`）+ 版本快照下拉（一键撤回）
   - 中间：规范体检角标（如 `0 孤立按钮 · 0 重复入口`）
   - 右侧：高亮主按钮 **`立即生成全景图`**（探索模式常驻） / **`导出高清 PNG / HTML`**（全景模式常驻）+ **引擎状态徽章**（显示 `agy CLI · 已连接` 或 `Pi · OpenAI OAuth 已连接`，点击可秒切或发起 OAuth 登录）
2. **探索画布（3 选 1 卡片组）**：
   - 新建项目默认「自由探索」，可改选「沿用已有风格」。卡片色板可查看视觉规范。「只选风格」保留视觉并重新探索布局，「选定并展开下层」同时保留路径。
   - 自由探索时点「换一换」追加三个独立方向，可跨轮对比和回选。统一风格时「换一换」更新布局，「换风格」重新探索视觉。
   - 勾选同轮 2–3 张首屏后可融合，跨风格融合需指定保留的视觉。
3. **全景画板 + 单页重塑抽屉**：
   - 点击任意原型卡片，高亮其入边与出边连线，右侧展开「单页重塑面板」：支持输入修改要求 / 贴参考图 → 点击 `针对此页再出 3 版` → 选中满意的一版 → 弹出 **《联动变更确认单》**（分「上游同步 / 下游补建 / 废弃清理 / 已锁定链路冲突警告」四组列出 diff）→ 点击 `确认替换并同步联动`。
4. **常驻会话补充侧栏**：
   - 支持直接粘贴截图（`Cmd+V`）或拖入图片作为参考图；支持快捷点击顶部「全局红线胶囊」开关（默认启用「禁止 Emoji」「严格唯一入口」「零孤立按钮」）。

---

## 9. 分阶段开发计划与验收标准（M1–M4）

建议按以下 4 个里程碑推进，每个里程碑都可以独立跑通并验收：

| 里程碑 | 核心交付内容 | 验收标准（Definition of Done） |
| --- | --- | --- |
| **M1：骨架与组合 B 引擎底座** | 仓库脚手架、`agents/*.json`、`skills/*/SKILL.md`、`schemas/*.json`、`AgyCliAdapter`（默认）、`PiSdkAdapter`（`@earendil-works/pi-ai` + `openai-codex` OAuth）、可选 `CodexCliAdapter`、`doctor` 自检与 SSE 服务 | `npm run dev` 启动本地服务；网页设置页可检测到 `agy CLI` 可用并跑通一次结构化 JSON 返回；可在设置页完成 `Pi · OpenAI (ChatGPT Plus/Pro)` OAuth 登录并热切换执行一次结构化生成；单测覆盖 `mock.adapter.ts` |
| **M2：探索模式全闭环** | 需求录入 + 参考图上传解析 + 强制异构 3 选 1 + 换一换去重 + 多选融合 + 常驻会话补充侧栏 | 输入一个需求并上传 1 张参考图 → 生成 3 张布局/逻辑完全不同的首屏卡片 → 连续点两次「换一换」，对比九版的布局及视觉，确认跨轮无重复 → 勾选 2 张做「多选融合」生成新 3 版 → 选定后可继续向下展开下一层 3 版 |
| **M3：全景画板、体检与导出** | 「立即生成全景图」流水线 + 自动泳道排版与正交避障 SVG 路由 + 链路锁定 + 规则体检仪 + 高清 PNG/HTML 导出 | 任意探索节点点「立即生成全景图」→ 生成多泳道全景画板，零箭头交叉、零压字、零 Emoji → 体检仪准确标出测试构造的孤立按钮/重复入口 → 成功导出高清 PNG 长图和独立 HTML |
| **M4：单页重生成 + 智能联动闭环** | 单页再出 3 版 + 依赖图联动 Diff + 《联动变更确认单》人工审批门禁 + 锁定链路保护 + 版本快照回滚 | 点击全景图某页「再出 3 版」→ 选中带新增/删除按钮的新版本 → 弹出确认单准确列出上下游影响与已锁链路警告 → 点击确认后连带更新相关页面与箭头 → 点击「撤回上一版本」完整恢复 |

---

## 10. 可直接复用的新仓库 `AGENTS.md` 模板

当你新建 GitHub 仓库后，可将下面这段内容直接保存为根目录 `AGENTS.md`，让 Codex / Antigravity 严格按本蓝图高质量落地：

```markdown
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
```
