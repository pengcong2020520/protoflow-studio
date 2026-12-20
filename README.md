# ProtoFlow Studio

面向产品经理和交互设计师的本地原型工作台。输入业务需求，比较三套手机界面，把选定的路径展开成多泳道全景图，再按页调整和交付。

![探索工作台中的今日清单、专注卡片和数据看板三种首屏](docs/images/studio.png)

| 想完成的事 | 在工作台里怎么做 |
| --- | --- |
| 探索不同路径 | 上传参考图，换一批方案，或勾选其中两三张并说明如何融合 |
| 看完整流程 | 从任意阶段生成全景，检查按钮、入口和连线，锁定满意的链路 |
| 改一页并同步关联页 | 再生成三版，逐项核对联动确认单，必要时恢复快照 |
| 交付评审 | 下载整图或单条链路的 2 倍 PNG、自包含 HTML |

## 开始使用

准备 Node.js 24 或更高版本。默认生成引擎为已登录的 agy CLI，导出 PNG 需要本机 Chrome 或 Chromium。无需 Docker。

```bash
git clone https://github.com/pengcong2020520/protoflow-studio.git
cd protoflow-studio
npm ci
npm run dev
```

打开 [本机工作台](http://127.0.0.1:4318)，首次进入会看到上图的习惯打卡示例。点右上角引擎名称，再点「测试当前引擎」，确认返回 `ready`。

点「新建我的项目」，填写需求并选择「创建并生成 3 版」。三张卡片出现后，选定一张，点「立即生成全景图」查看业务链路。

项目保存在本机。选择在线引擎会发送相关需求与图片。只想体验操作时，可在设置中选择使用固定内容的「离线示例」。

## 进一步了解

- [探索与融合](docs/guides/explore.md) · 使用截图、全局规则、历史轮次和分支
- [画板和交付](docs/guides/board.md) · 检查连线、重塑单页、确认联动和导出
- [引擎与配置](docs/reference/configuration.md) · 选择 agy、Pi、Codex CLI 和回退通道
- [本地命令](docs/reference/commands.md)与[排查常见问题](docs/reference/troubleshooting.md)
- [产品与工程方案](docs/PROJECT_BLUEPRINT.md) · 原始设计、契约示例与里程碑

## 开发

在分支上修改代码，运行构建、单元测试和浏览器回归后提交 PR。流程与实际文件格式见[实现说明](docs/reference/architecture.md)。此仓库为私有项目，未声明开源许可。
