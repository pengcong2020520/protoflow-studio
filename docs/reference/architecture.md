# 实现说明

[工程方案](../PROJECT_BLUEPRINT.md)保留产品设计与示例。以下说明仓库中的实际接口和文件，便于排查实现问题。

## 配置与模型

- `shared/contracts.ts` 定义数据类型，`npm run schemas` 生成 JSON Schema。启动时检查契约是否同步。模型的输出由 Ajv 校验。
- `server/config/loader.ts` 装配五个角色和七个 Skill，计算内容摘要。重载失败保留原配置。
- `server/harness/` 负责执行。agy 1.6.1 使用 `--print=` 和双向 stream-json，提示词通过 stdin 的 user 消息传入。CLI 在独立临时目录运行，仅复制所需图片，调用结束后清理。Pi 通过 SDK 的提供商目录与凭据存储接口登录、刷新，Agent 不挂载文件工具。
- 任务取最近三张适用的参考图，规划阶段采用已提取的摘要。摘要和会话记录存入本机项目。对外仅发送运行阶段和产物，不展示模型内部推理。

## 项目与任务

项目以 `projects/<id>/project.json` 为准。`refs` 保存本地文件索引，`rules` 保存开关，`messages` 保存会话，`rounds` 保存探索和单页候选。`graph.json` 是全景副本，`snapshots/<版本>.json` 保存各次提交的图谱。

`POST /api/projects` 接受 name、brief 和可选的 globalRules 字符串数组。brand 为 true 时从品牌说明或参考图提取统一风格。创建后通过 `GET /api/projects/:id` 读取状态，订阅同一项目下的 `/events` 获取变更通知。任务状态为 queued、running、waiting、done 或 error。一次只运行一个写入流程，对话和参考图可排队追加。前端断开不会取消生成。

## 视觉探索

界面与预览的设计原则见[探索工作台的视觉规范](DESIGN.md)。

- 轮次通过 `visualMode` 区分自由探索和统一风格。`visual-recipes` 契约包含配色、字体、控件形状和图形描述。首屏在可用的四组构图中按需求选一组，已完成的组从候选中移除。用完预设后，在线引擎可继续提出构图。离线引擎使用固定样例。
- 规划阶段分别检查布局骨架、信息层级、操作方式和视觉规范。自由探索会排除已有骨架、主色、名称和近似色板。渲染后校验实际用色，并将可见文字、控件与容器的类型、位置和尺寸与本轮及历史首屏比对。缺少 Chromium 时退回 HTML 结构比对。过于接近时自动重试一次，仍不合格就提示失败。最终可通过跨轮对比判断审美差异。
- 候选 ID 由轮次 UUID、冒号和 A/B/C 组成。选择时传 `variantId`，可用 `expand` 展开下层，或用 `styleOnly` 仅保留视觉。融合时的 `visualFrom` 必须属于选中的首屏。生成首屏时传 `fresh` 可以重新探索视觉。
- `visuals` 随轮次保留，`graphVisuals` 按全景版本记录，恢复快照会取回对应风格。旧项目缺少这些字段时仍可读取原页面。

## 图谱与导出

服务端从节点动作推导边。重塑时把候选和图谱版本绑定，按真实依赖确定可修改的临近页面，重新检查锁定状态。确认接口仅接受已保存的提案 ID 和 selectedImpactIds，拒绝无目标的新跳转。内容按版本写入快照，再用原子重命名提交项目状态。

`shared/layout.ts` 提供画板和导出的共享坐标。可用时以 Chromium 测量按钮中心，否则使用模型提供的比例。预览和离线 HTML 使用沙箱 iframe，PNG 在断网的 Chromium 中渲染已清理、限制样式作用域的 HTML。可通过导出参数 format 和可选 laneId 选择格式与范围。
