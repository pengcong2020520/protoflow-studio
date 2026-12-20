# 本地命令

在仓库根目录执行，使用 Node.js 24 或更高版本。

| 命令 | 结果 |
| --- | --- |
| `npm ci` | 按锁文件安装依赖 |
| `npm run dev` | 启动本机服务和 Vite 前端 |
| `npm run build` | TypeScript 类型检查通过后构建前端到 dist |
| `npm start` | 在本机运行已构建版本 |
| `npm test` | 运行离线单元测试 |
| `npm run schemas` | 修改 shared/contracts.ts 后重新生成 schemas 契约 |
| `npm run test:browser -- m1` | 对已启动的服务进行浏览器引擎测试，默认使用 agy |
| `npm run test:browser -- m2` | 新建测试项目，上传参考图、换一换、融合、展开并刷新 |

浏览器脚本默认访问 http://127.0.0.1:4318，可用 `BASE` 改地址。使用真实引擎会消耗额度。为了隔离测试数据，建议在单独的终端执行 `PORT=4338 PROTOFLOW_DATA=.local/test npm start`，在对应的设置中选离线示例，再运行 `BASE=http://127.0.0.1:4338 EXPECT_ENGINE=离线示例 npm run test:browser -- m2`。
