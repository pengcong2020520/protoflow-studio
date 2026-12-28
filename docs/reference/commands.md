# 本地命令

在仓库根目录执行，使用 Node.js 24 或更高版本。

## 桌面客户端

从源码启动需要 Git 和 npm。以下命令使用主分支，首次安装依赖时会下载 Electron。

```bash
git clone https://github.com/pengcong2020520/protoflow-studio.git
cd protoflow-studio
npm ci
npm run setup:renderer
npm run desktop
```

看到右上角「连接」和习惯打卡示例即为启动成功。真实生成需要[本机引擎](configuration.md)。

| 目标 | 命令 | 输出 |
| --- | --- | --- |
| macOS 通用测试包 | 在 Mac 上运行 `npm run package:desktop -- --mac` | `.local/installers/ProtoFlow-Studio.dmg` |
| Windows x64 测试包 | 在 Windows 上运行 `npm run package:desktop -- --win` | `.local/installers/ProtoFlow-Studio-Setup.exe` |
| 测试已安装的应用 | `node scripts/desktop-smoke.mjs "<可执行文件路径>"` | 使用独立配置，从「连接」扫描并验证已登录的本机 agy，验证失败即停止 |

Mac 测试传入应用内的 `Contents/MacOS/ProtoFlow Studio`，Windows 传入安装后的 `ProtoFlow Studio.exe`。每个 PR 和主线提交都会测试从 DMG 复制的应用和由 EXE 安装的应用。主线和手动运行的 Windows 测试包保留 2 天。开发版本带提交号，未提交的改动标为 `dirty`，源码压缩包标为 `source`。正式版另走[签名发布流程](../guides/releases.md)。

## 开发与校验

| 命令 | 结果 |
| --- | --- |
| `npm ci` | 按锁文件安装依赖 |
| `npm run studio` | 在 4517 端口启动桌面界面的浏览器预览版 |
| `npm run format:check` | 检查源代码、样式、工作流和构建配置的格式 |
| `npm run check:scripts` | 用 TypeScript 的 `checkJs` 校验桌面入口、工作台、播放器与脚本 |
| `npm run build` | 严格校验 TypeScript，再检查 JS 脚本，构建桌面端到 `.local/desktop` |
| `npm run build:desktop` | 打包 `ProtoFlow-Studio.html`、`backend.mjs` 与 `check-player.js` |
| `npm run setup:renderer` | 下载锁文件对应的 Playwright 无头截图组件。桌面打包时会自动准备本平台需要的版本 |
| `npm test` | 运行测试。未安装专用组件时部分截图测试会跳过，提交前请检查跳过数为零 |
| `node scripts/desktop-smoke.mjs` | 构建后用独立桌面配置执行一次真实 agy 连接验证 |
| `npm run test:desktop` | 本机 agy 生成风格，检查三个窄窗口尺寸的操作区域，再生成首屏与详情、补齐分支并生成全景。在播放器中收藏、返回、取消收藏并核对首页。最后编辑单页，逐次核对按钮和快捷键操作后的磁盘草稿与撤销历史 |
| `node scripts/desktop-regression.mjs "<可执行文件路径>"` | 对已安装的应用执行同样的 agy 实测。使用与安装包同版本的源码 |
| `npm run test:desktop:contracts` | CI 在临时工作区用固定响应验证接口、故障处理、离线示例、会话隔离和恢复。此项不提供模型生成质量证明 |
| `npm run schemas` | 修改 `shared/contracts.ts` 后重新生成 `schemas/*.schema.json` |

### 本机 agy 实测

先运行 `npm run build`，确认已安装并登录 agy。启动实测会向该 CLI 提交示例需求、生成的原型和截图，消耗服务额度。没有可用的 CLI、登录失效或看图未通过时命令返回失败，运行期间不会改用其他引擎。源码版使用后台窗口，已安装的客户端仍按正常方式显示窗口。

每次运行将记录与截图写入 `.local/agy-evidence/` 下独立的目录。需要录制窗口时，运行命令前将环境变量 `PROTOFLOW_RECORD` 设为 `1`。证据只保留在本机。GitHub 托管机不使用开发者的登录凭据，线上检查和本机实测独立记录。
