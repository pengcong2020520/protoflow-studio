# 本地命令

在仓库根目录执行，使用 Node.js 24 或更高版本。

| 命令 | 结果 |
| --- | --- |
| `npm ci` | 按锁文件安装依赖 |
| `npm run dev` | 启动本机服务和 Vite 前端 |
| `npm run build` | TypeScript 类型检查通过后构建前端到 dist |
| `npm start` | 在本机运行已构建版本 |
| `npm test` | 运行离线单元测试，首屏截图测试需要 Chrome 或 Chromium |
| `npm run smoke` | 构建后用独立临时目录和离线引擎运行浏览器全流程，需要 Chrome |
| `npm run schemas` | 修改 shared/contracts.ts 后重新生成 schemas 契约 |
| `npm run test:browser -- m1` | 对已启动的服务进行浏览器引擎测试，默认使用 agy |
| `npm run test:browser -- m2` | 新建测试项目，上传参考图、连续换两次、对比九版、指定融合视觉、展开并刷新 |

`npm run test:browser` 默认访问 http://127.0.0.1:4318，可用 `BASE` 改地址。使用真实引擎会消耗额度。真实全景测试用 `m3`，再用 `m4` 打开该测试项目校验单页替换和回滚。日常开发用 `npm run smoke`，默认占用 4389 端口，结束后删除临时项目。
