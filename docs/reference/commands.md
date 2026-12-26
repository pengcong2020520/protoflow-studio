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

Mac 测试传入应用内的 `Contents/MacOS/ProtoFlow Studio`，Windows 传入安装后的 `ProtoFlow Studio.exe`。桌面工作流在 PR 中对 Mac 通用应用和安装后的 Windows 应用分别运行启动与桌面回归测试。合入 `main`、打 `v*` 标签或手动触发后，Windows 测试包在 GitHub Actions 保留 2 天。

## 开发与校验

| 命令 | 结果 |
| --- | --- |
| `npm ci` | 按锁文件安装依赖 |
| `npm run studio` | 在 4517 端口启动桌面界面的浏览器预览版 |
| `npm run build` | TypeScript 类型检查通过后构建桌面端产物到 `.local/desktop` |
| `npm run build:desktop` | 打包 `ProtoFlow-Studio.html`、`backend.mjs` 与 `check-player.js` |
| `npm run setup:renderer` | 下载锁文件对应的 Playwright 无头截图组件。桌面打包时会自动准备本平台需要的版本 |
| `npm test` | 运行测试。未安装专用组件时部分截图测试会跳过，提交前请检查跳过数为零 |
| `node --import tsx scripts/desktop-regression.mjs` | 构建后用临时用户目录、真实桌面窗口和回环测试服务回归跨项目保存与连接切换 |
| `npm run schemas` | 修改 `shared/contracts.ts` 后重新生成 `schemas/*.schema.json` |
