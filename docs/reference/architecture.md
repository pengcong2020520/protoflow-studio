# 实现说明

[工程方案](../PROJECT_BLUEPRINT.md)保留早期设计归档。以下说明仓库精简后的单一桌面主线接口与文件。

## 配置与模型

- `shared/contracts.ts` 定义数据类型，`npm run schemas` 生成 13 份 JSON Schema。启动时检查契约是否同步。模型的输出由 Ajv 校验。
- `server/config/loader.ts` 装配 3 个角色（`architect-diverger`、`panorama-composer`、`quality-linter`）和 3 个 Skill（`diverge-3-layouts`、`mobile-ui-html-spec`、`cleverless-prototype-design`），计算内容摘要。重载失败保留原配置。
- `server/harness/` 负责执行。agy 1.6.1 使用 `--print=` 和双向 stream-json，提示词通过 stdin 的 user 消息传入。CLI 在独立临时目录运行，仅复制所需图片，调用结束后清理。本机 CLI 连接不加载 Pi SDK；仅当用户填写 LLM API Key 连接自定义兼容 API 时，才按需懒加载 `@earendil-works/pi-ai` / `@earendil-works/pi-agent-core`，密钥仅驻留进程内存，Agent 不挂载文件工具。
- 探索与校对任务通过 `server/index.ts` 提供 `/api/studio/*` 与 `/api/projects/*`（仅 `GET /`、`POST /`、`GET /:id`、`POST /:id/explore/generate`），`/api/system/*` 显式返回 `404`。对外仅发送运行阶段和产物，不展示模型内部推理。

## 桌面工作区

Electron 主进程使用当前用户数据目录下的 `workspace`。仅工作台主窗口可以通过 preload 读取和写入检查点，窗口销毁后撤销请求权限。每次启动都需要用户主动连接引擎。连接状态与设计存档相互独立。每次验证成功会生成独立连接标识。需要引擎的工作台请求通过 `X-ProtoFlow-Connection` 绑定该标识，工作流及延迟步骤共享连接的取消信号。断开后仍可按原任务 ID 取消。

- `studio/checkpoint.js` 保存候选原稿、选择树、画板、版本和编辑草稿。任务创建时绑定项目、步骤及候选集合。切换视图后仍按原项目合并修改，正常退出前同步提交。
- `desktop/workspace.cjs` 将项目检查点写入 `projects/<id>/studio.json`，将工作区顺序、视图和首页草稿写入 `.local/desktop-index.json`。文件带版本和校验和，用临时文件原子替换，上一份有效副本保留为 `.previous`。
- `studio/behavior.ts` 和 `studio/player.js` 按项目恢复演示数据和导航历史。导出的原型仅携带初始联动方案。
- 原始任务按目录分别校验版本与结构，保存时保留上一份有效的 `project.json.previous`。工作区写入前会核对项目和目录的一一对应关系。重复身份与不可读记录会隔离，恢复方法见[桌面指南](../guides/desktop.md)。

## 项目与任务

项目以 `projects/<id>/project.json` 为准。`refs` 保存本地文件索引，`rules` 保存开关，`messages` 保存会话，`rounds` 保存探索候选。

`POST /api/projects` 接受 name、brief 和可选的 globalRules 字符串数组。brand 为 true 时从品牌说明或参考图提取统一风格。创建后通过 `GET /api/projects/:id` 轮询状态。任务状态为 queued、running、waiting 或 error，单项目同一时间只允许一个写入任务。

## 视觉探索

界面与预览的设计原则见[探索工作台的视觉规范](DESIGN.md)。

[原型设计规范](../../skills/cleverless-prototype-design/SKILL.md)随仓库提供，部署时无需安装个人 Skill。Studio 的「连接引擎」会显示服务端实际加载的名称与角色。切换引擎后使用同一份规范。它只影响新发起的模型任务，已选页面和旧轮次保留原稿。

[任务分配](../../server/config/design.ts)决定每次发给模型的段落。规划先明确主角与主动作，绘制时补充字阶、留白和操作反馈。看图判重只接收观察要点，全景校对只接收跨页事实规则。连接测试和需求解析不带这份规范。产品要求、品牌和用户已确认的选择优先。

维护者更新规范时，可运行 `node scripts/import-design-skill.mjs <本机技能目录>` 预览从原技能及其三个参考文件提取的内容。核对差异与许可后，将输出保存到仓库中的 `SKILL.md` 并重载配置。运行中的服务只读仓库副本。

- 轮次通过 `visualMode` 区分自由探索和统一风格。自由探索时，模型根据需求、规则和参考图自行定义每个方向。`visual-recipes` 契约的 `direction` 包含构图、视觉语言及适用理由，`visual` 描述配色、字体、控件和业务图形。构图与视觉语言采用开放文本。渲染器提供本地字体、圆角和图标等基础能力。
- 工作流只向规划器传入当前项目已完成的历史作为排除项。先核对三套方案的骨架、信息组织和操作方式，再分别检查构图描述、视觉语言、名称、用色和标志性图形。校验未通过时反馈冲突原因，由模型重新构思。失败的轮次不占用后续候选。
- 浏览器可用时，工作流在排版适配后检查文字和按钮。新候选和换肤预览会根据可计算的底色校正低对比度文字，渐变等复杂背景留给人工判断。发现按钮中心被挡、文字与实色背景同色、触控区域过小或多处文字小于 12 px，会在当前绘制的重试额度内反馈给模型。重绘后仍有遮挡或同色问题会中止该轮，轻微尺寸问题会记入任务步骤。
- 渲染后检查用色和实际元素几何位置，缺少位置记录时用 HTML 结构辅助比对。仅靠这些检查无法完成自由探索。工作流还会用离线 Chromium 渲染清洗后的 375 × 706 首屏，在沙箱中生成临时 PNG。每张图放三张本轮页面和最多六张历史页面，超过时分批覆盖。送审前逐格检查截图像素。若某格只有单一颜色，最多再截两次，仍为空白则中止本轮。审查只收到图片及待比对编号，图片不带方案名和规划说明。临时图片在任务结束或失败时清理。
- 「规范体检」通过 `visual-review` 逐对返回排版相似、风格相似和可见依据。校验图片中随机生成的六位编号，以及每对编号是否有效、完整、唯一。校验失败可重新读图一次，仍不合格则本轮未完成。前三轮分别比对 3、12、21 对，复查时重新对照本轮的全部组合。
- 两项判断中任一相似，工作流就选出覆盖所有冲突的最少本轮页面，数量相同优先保留靠前的方案。通过 `visual-replacement` 反馈冲突并重新生成对应页面及视觉信息，重新执行结构校验和截图审查。最多重画三轮，仍冲突时不允许选用或融合。比对结果保存在 `rounds[].reviews`。模型判断可能有遗漏，用户仍可放大检查。
- 旧项目保留各自的方向记录。离线引擎只生成测试样例，在线规划器不会收到离线候选库。不同项目独立探索，不互传设计或业务资料。
- 候选 ID 由轮次 UUID、冒号和 A/B/C 组成。选择时传 `variantId`，可用 `expand` 展开下层，或用 `styleOnly` 仅保留视觉。融合时的 `visualFrom` 必须属于选中的首屏。生成首屏时传 `fresh` 可以重新探索视觉。
- `visuals` 随轮次保留，`graphVisuals` 按全景版本记录，恢复快照会取回对应风格。旧项目缺少这些字段时仍可读取原页面。

## 全景与导出

`shared/layout.ts` 提供画板共享坐标，`server/graph/graph.ts` 保留 `normalize()` 归一化校验。可用时以 Chromium 测量按钮中心，否则使用模型提供的比例。预览和独立导出 HTML 使用禁脚本、禁网络的沙箱 iframe，由 `studio/player.js` 与 `studio/behavior.ts` 驱动跨页状态联动。
