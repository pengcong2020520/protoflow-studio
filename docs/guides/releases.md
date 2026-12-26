# 从主分支发布桌面版

向用户分享[公开下载页](https://github.com/pengcong2020520/protoflow-studio-releases)。下载仓库保留独立历史。PR 和主线测试构建使用带提交号的开发版本，不更新下载页。已发布的 v0.2.0 附件保留原状。

## 生成正式版草稿

1. 在发版 PR 中同步递增 `package.json` 和 `package-lock.json` 的版本。等 `verify`、`installer`、`mac-universal` 通过再合并，确认新 `main` 的同名检查也全部成功。
2. 选择主分支上的 [Signed desktop draft](../../.github/workflows/signed-draft.yml)，填写 `vX.Y.Z`。工作流核对主线、合并时间、PR 的最终提交和检查记录。版本不符、标签已存在或缺少受信发布者时会停止。
3. 两台 GitHub 托管运行器从同一提交制作安装包。Mac 校验通用架构、Developer ID、[苹果公证](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution)和装入 DMG 后复制的应用。Windows 校验安装程序及已安装程序的[签名、证书指纹](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.security/get-authenticodesignature)和时间戳。两端都要完成启动、退出恢复及交互回归。
4. 核对草稿的版本、提交和附件。可以补充更新说明，请保留正文中唯一的 `ProtoFlow build …` 来源行。工作流不会公开草稿。维护者确认后，在应用仓库的 Releases 页面发布正式版。

草稿只收录同一次运行、同一次尝试中安装回归通过的 `ProtoFlow-Studio.dmg`、`ProtoFlow-Studio-Setup.exe` 和生成的 `SHA256SUMS.txt`。签名工作流的验收记录保存在 Actions，保留期设为 90 天，仍受仓库的保留上限约束。请在记录有效期内完成发布和同步。

## 首次配置

在[应用仓库 Actions 设置](https://github.com/pengcong2020520/protoflow-studio/settings/secrets/actions)中配置。将证书和密钥放在 Secrets，禁止提交到 Git。仅在发版的签名步骤注入机密。日常构建和 PR 不需要发布证书。

| 用途 | Variables | Secrets |
| --- | --- | --- |
| Mac Developer ID Application | `MAC_TEAM_ID` 为 10 位团队标识 | `MAC_CERT_BASE64` 为含私钥的 P12，`MAC_CERT_PASSWORD` 为导出密码 |
| Apple 公证 | 同上 | `NOTARY_KEY_BASE64` 为 App Store Connect 团队密钥 P8，另设 `APPLE_API_KEY_ID` 和 `APPLE_API_ISSUER` |
| Windows 签名 | `WINDOWS_SIGNER` 为受信证书的 40 位十六进制指纹，不含空格 | `WINDOWS_CERT_BASE64` 为 PFX，`WINDOWS_CERT_PASSWORD` 为导出密码 |

证书及 P8 内容均按 Base64 编码。此流程需要能在托管运行器中使用的证书。若证书仅允许使用硬件或云签名服务，请先接入对应的签名方式，保留发布者和安装验证。

## 同步和排错

[通知工作流](../../.github/workflows/public-release.yml)只处理正式发布。它从应用库读取签名工作流的验收记录，检查标签提交、运行编号、尝试次数、两端任务和全部附件的名称、大小、摘要。草稿、预发布、缺少凭证的版本和替换过的文件均无法通过。登录状态不会影响下载公开版。

| 情况 | 处理方式 |
| --- | --- |
| 两端中一端失败 | 查看对应步骤，修复后重跑全部签名任务。不能混用不同尝试的安装包 |
| 已发布版本未同步 | 先查 [Publish desktop downloads](https://github.com/pengcong2020520/protoflow-studio/actions/workflows/public-release.yml) 日志。需要重试时对 `main` 手动运行该工作流，提供原正式标签 |
| 公开下载库已有标签且同步中断 | 核实应用库来源检查通过后，重跑[对应的下载任务](https://github.com/pengcong2020520/protoflow-studio-releases/actions/workflows/publish.yml) |
| 验收记录过期或摘要不一致 | 停止补发，查明原因。需要重新构建时递增版本并重新验证 |
| 发布完成 | 在同一目录下载三个附件，运行 `shasum -a 256 -c SHA256SUMS.txt`，两个文件应均显示 `OK` |

应用库公开时，`DESKTOP_DOWNLOAD_TAG_KEY` 是下载库专用的可写部署密钥。通知工作流只给下载库自身的 `main` 提交创建同名标签。下载库检查安装包格式和摘要后上传附件，不复制应用库的代码或发布正文。

将应用库转为私有前，先配置 `PUBLIC_RELEASE_TOKEN`，只授予下载仓库 Contents 读写权限。私有模式使用固定提交的同步工具，由应用库读取并验证附件，再用该令牌上传。转私有后撤销原部署密钥。在应用库重试同步，不向下载库提供源码读取权限。
