# 排查常见问题

| 现象 | 如何处理 | 成功标志 |
| --- | --- | --- |
| 下载链接显示 404 | 打开[公开下载页](https://github.com/pengcong2020520/protoflow-studio-releases/releases/latest)，选择对应平台的安装包 | 无需登录即可下载 DMG、EXE 和校验文件 |
| agy 显示「已安装，待验证」 | 有多个本机工具时，首次点 agy 右侧的「验证并连接」。关闭面板也会继续验证 | 右上角显示 agy CLI |
| agy 验证失败 | 同一系统用户在终端运行 `agy --version` 和 `agy usage --json`。按提示处理登录、版本、网络或额度问题后点「重试」 | 重新打开连接面板，agy 显示「已验证」 |
| 旧版关窗时提示 Object has been destroyed | 退出旧进程并安装最新桌面版，保留原工作区 | 再次打开后可以验证并正常退出 |
| 保存失败或提示从上一份恢复 | 保留现有文件，检查磁盘空间与写入权限。详见[恢复与备份](../guides/desktop.md) | 保存状态显示「已保存到本机」 |
| 找不到 Chrome | 安装 Chrome、Edge 或 Chromium，或通过环境变量 `CHROME_PATH` 指定可执行文件路径后重启 | 截图判重与交互预览验证可正常运行 |
