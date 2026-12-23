# 本地命令

在仓库根目录执行，使用 Node.js 24 或更高版本。

## 桌面客户端

从源码启动需要仓库访问权限和 npm。以下命令使用桌面预览分支，首次运行时会下载 Electron。

```bash
git clone --branch codex/studio-local-connection https://github.com/pengcong2020520/protoflow-studio.git
cd protoflow-studio
npm ci
npm run desktop
```

看到右上角「连接」和习惯打卡示例即为启动成功。真实生成需要[本机引擎](configuration.md)。

| 目标 | 命令 | 输出 |
| --- | --- | --- |
| macOS 通用测试包 | 在 Mac 上运行 `npm run package:desktop -- --mac` | `.local/installers/ProtoFlow-Studio.dmg` |
| Windows x64 测试包 | 在 Windows 上运行 `npm run package:desktop -- --win` | `.local/installers/ProtoFlow-Studio-Setup.exe` |
| 测试已安装的应用 | `node scripts/desktop-smoke.mjs "<可执行文件路径>"` | 用独立配置和临时 CLI 检查启动、连接、重开、断开和外部请求隔离 |

Mac 测试传入应用内的 `Contents/MacOS/ProtoFlow Studio`，Windows 传入安装后的 `ProtoFlow Studio.exe`。Windows desktop 工作流会在临时运行器上安装并测试，成功后将安装包作为私有构建产物保留 7 天。此流程不发布公开版本。

## 开发与浏览器回归

| 命令 | 结果 |
| --- | --- |
| `npm ci` | 按锁文件安装依赖 |
| `npm run studio` | 在 4517 端口启动桌面界面的浏览器开发版，读取可选的本机示例清单 |
| `npm run dev` | 启动本机服务和 Vite 前端 |
| `npm run build` | TypeScript 类型检查通过后构建前端到 dist |
| `npm start` | 在本机运行已构建版本 |
| `npm test` | 运行离线单元测试，首屏截图测试需要 Chrome 或 Chromium |
| `npm run smoke` | 构建后用独立临时目录和离线引擎运行浏览器全流程，需要 Chrome |
| `npm run schemas` | 修改 shared/contracts.ts 后重新生成 schemas 契约 |
| `npm run test:browser -- m1` | 对已启动的服务进行浏览器引擎测试，默认使用 agy |
| `npm run test:browser -- m2` | 新建测试项目，上传参考图、连续换两次、对比九版、指定融合视觉、展开并刷新 |

`npm run test:browser` 默认访问 http://127.0.0.1:4318，可用 `BASE` 改地址。使用真实引擎会消耗额度。真实全景测试用 `m3`，再用 `m4` 打开该测试项目校验单页替换和回滚。日常开发用 `npm run smoke`，默认占用 4389 端口，结束后删除临时项目。
