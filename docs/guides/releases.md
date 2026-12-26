# 发布桌面版

对外分享[固定下载页](https://github.com/pengcong2020520/protoflow-studio-releases)。下载仓库只提供安装说明、配图、同步流程及正式版附件，不和应用仓库共享 Git 历史。日常提交、PR、开发标签、草稿和预发布版本不会更新下载页。

## 发一个正式版

1. 从经过 PR 和 CI 的合并提交构建[两端安装包](../reference/commands.md)。核对版本号、安装测试、打包清单和构建来源。
2. 将两个安装包放到同一目录，生成摘要。在应用仓库为对应的合并提交创建 `vX.Y.Z` 草稿，上传两个安装包和 `SHA256SUMS.txt`。
3. 通过 GitHub 网页或本机 `gh release create` 发布正式版。打开 [Publish desktop downloads](https://github.com/pengcong2020520/protoflow-studio/actions/workflows/public-release.yml)，确认任务成功。

```sh
shasum -a 256 ProtoFlow-Studio.dmg ProtoFlow-Studio-Setup.exe > SHA256SUMS.txt
```

[通知工作流](../../.github/workflows/public-release.yml)只从下载仓库获取其自己的 `main` 提交，给该提交打同名标签。下载库收到标签后用自身的 Actions 令牌读取公开附件，核对文件名、安装包格式、SHA-256 和 GitHub 摘要。三个附件都检验通过后才发布。公开版说明使用固定模板，其他附件、发布正文和应用代码不会复制到下载库。

## 验证和补发

在未登录 GitHub 的浏览器中打开下载页，分别下载两个安装包和校验文件。在同一目录运行 `shasum -a 256 -c SHA256SUMS.txt`，两个文件应均显示 `OK`。

| 遇到的情况 | 如何处理 |
| --- | --- |
| 版本已发布，下载库没有对应标签 | 在本仓库运行 `gh workflow run public-release.yml --ref main -f tag=v0.2.0`，将版本号换为实际值 |
| 下载库已有标签，但上传中断 | 先排查[下载库的运行日志](https://github.com/pengcong2020520/protoflow-studio-releases/actions/workflows/publish.yml)，再运行 `gh workflow run publish.yml -R pengcong2020520/protoflow-studio-releases --ref main -f tag=v0.2.0` |
| 同名附件校验不一致 | 停止发布，核对来源。若需变更已发布文件，使用新版本号 |
| 改用其他工作流内置的 `GITHUB_TOKEN` 创建 Release | [GitHub 会抑制后续事件](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow)。发布者需要显式触发上面的通知工作流 |

重试会补传草稿中缺失的文件，已发布且摘要一致时跳过。补发历史版本不会将其标为最新版。

## 授权与仓库可见性

当前两个仓库都公开。应用库只在发送标签那一步使用 Actions 密钥 `DESKTOP_DOWNLOAD_TAG_KEY`。它对应下载库专属的可写部署公钥。轮换时新建一对专用密钥，先给下载库添加新公钥，再更新应用库的 Actions 密钥，验证后撤销旧公钥。私钥不得进入 Git 或构建产物。

**将来把应用库转私有时**，先在[应用库 Actions secrets](https://github.com/pengcong2020520/protoflow-studio/settings/secrets/actions) 设置 `PUBLIC_RELEASE_TOKEN`。使用[细粒度令牌](https://github.com/settings/personal-access-tokens/new)，只选择下载库并授予 Contents 读写权限。转私有后撤销原部署密钥。在应用库重跑通知工作流验证，不在下载库补传。

私有模式会在应用库内获取固定提交的同步脚本，先用内置令牌读取已发布附件，再用下载库专属令牌上传通过校验的文件。下载库无需持有私有源码的读取凭据。同步脚本升级后，复核其变更并更新通知工作流中的提交号。
