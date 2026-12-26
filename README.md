# ProtoFlow Studio

面向产品经理和交互设计师的本机原型工作台。描述一个业务场景，先比较三种视觉方向，再沿着用户操作逐页设计，最后导出可以点开体验的全景交互原型。

**下载桌面版**　[Mac 通用版 DMG](https://github.com/pengcong2020520/protoflow-studio-releases/releases/latest/download/ProtoFlow-Studio.dmg) · [Windows x64 EXE](https://github.com/pengcong2020520/protoflow-studio-releases/releases/latest/download/ProtoFlow-Studio-Setup.exe) · [版本说明与校验文件](https://github.com/pengcong2020520/protoflow-studio-releases/releases/latest)

![桌面客户端首页。右上角可连接本机引擎，中央可输入设计需求，下方有习惯打卡示例。](docs/images/desktop.png)

| 想完成的事 | 在桌面版里怎么做 |
| --- | --- |
| 确定风格 | 比较三种方向，点「换一换」继续探索。模型会对照已生成的页面截图检查相似性 |
| 逐页设计 | 选定风格再做首屏，选择下级入口，随时回上一级或把剩余选择交给 AI |
| 检查完整流程 | 在全景画板检查入口与连线，预览跨页面操作，反馈联动问题后重新验证 |
| 中途离开 | 自动保存到本机，重开后接着改组件、选页面或走查跨页操作 |
| 交付评审 | 导出可独立打开的交互 HTML，评审者从初始演示数据开始体验 |

## 用桌面版完成第一次设计

准备一个已经登录、支持读图的本机 CLI，或一组兼容的 API 配置。公开下载的 v0.2.0 仍依赖本机浏览器。当前主分支使用独立的截图组件，详见[源码启动说明](docs/reference/commands.md)。

1. 从上方链接下载安装包，无需登录 GitHub。Mac 用户将 DMG 中的 **ProtoFlow Studio** 拖入「应用程序」，Windows 用户运行 EXE 按提示安装。v0.2.0 的 Mac 包使用临时签名，尚未公证。该版 Windows 包未签名，系统可能提示发布者未验证。
2. 打开客户端，点右上角「连接」。只有一个可用的 CLI 时会自动验证，有多个时首次选一个。连接成功后，右上角显示引擎名称。
3. 输入自己的需求，点「生成 3 版」并选择「从新需求生成三种风格」。例如，输入「为周末散步设计一款应用，首页展示路线、时长和距离，可以查看路线详情或收藏夹」。

想先看看界面，可以直接打开「日常 · 习惯打卡」示例。生成时，所选服务会收到任务所需的需求和截图。重开客户端无需连接即可继续查看和编辑，生成新内容时再点「连接」。

## 进一步了解

- [连接本机引擎或自定义 API](docs/reference/configuration.md)与[排查常见问题](docs/reference/troubleshooting.md)
- [恢复进度、备份项目与分享原型](docs/guides/desktop.md)
- [本机源码启动与打包](docs/reference/commands.md)和[实现说明](docs/reference/architecture.md)
- [产品与工程方案（历史归档）](docs/PROJECT_BLUEPRINT.md)包含早期设计背景与演进记录

## 开发

在特性分支上修改代码，完成本地验证后提交 PR，通过 `verify` 和 Mac、Windows 安装回归后合入 `main` 并同步本地。维护者可查看[发布桌面版](docs/guides/releases.md)。向用户分享[公开下载页](https://github.com/pengcong2020520/protoflow-studio-releases)即可。
