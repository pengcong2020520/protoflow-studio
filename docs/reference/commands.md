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
| 测试已安装的应用 | `node scripts/desktop-smoke.mjs "<可执行文件路径>"` | 用独立配置和临时 CLI 检查启动、连接、退出恢复、断开和窗口关闭后的请求隔离 |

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
| `npm run test:desktop` | 构建后用临时用户目录、桌面窗口和回环测试服务回归离线示例、规则、保存、请求、连接切换、审查及分支跳转 |
| `node --import tsx scripts/desktop-regression.mjs "<可执行文件路径>"` | 对已安装应用单独执行交互回归。使用与安装包同版本的源码 |
| `npm run schemas` | 修改 `shared/contracts.ts` 后重新生成 `schemas/*.schema.json` |
