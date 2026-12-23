const { app, BrowserWindow, dialog, session, Menu } = require('electron')
const { join, delimiter } = require('node:path')
const { homedir } = require('node:os')

let win
function activate() {
  if (!win || win.isDestroyed()) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

async function start() {
  const root = app.isPackaged ? join(process.resourcesPath, 'runtime') : app.getAppPath()
  process.chdir(root)
  process.argv = [process.execPath, '--studio', '--desktop']
  process.env.PROTOFLOW_DATA = join(app.getPath('userData'), 'workspace')
  // Finder does not inherit the user's interactive shell PATH. CLI scripts may
  // themselves need node or python. Do not source shell profiles.
  if (process.platform === 'darwin') {
    process.env.PATH = [
      process.env.PATH,
      '/opt/homebrew/bin',
      '/usr/local/bin',
      join(homedir(), '.local/bin'),
    ]
      .filter(Boolean)
      .join(delimiter)
  }
  const { listening, desktopToken } = await import('../.local/desktop/backend.mjs')
  const origin = await listening
  const local = session.fromPartition('studio')
  local.setPermissionRequestHandler((_contents, _permission, respond) => respond(false))
  local.setPermissionCheckHandler(() => false)
  local.webRequest.onBeforeSendHeaders({ urls: ['http://*/*', 'https://*/*'] }, (details, respond) => {
    if (new URL(details.url).origin !== origin || details.webContentsId !== win?.webContents.id)
      return respond({ cancel: true })
    respond({ requestHeaders: { ...details.requestHeaders, 'X-ProtoFlow-Session': desktopToken } })
  })
  win = new BrowserWindow({
    title: 'ProtoFlow Studio',
    width: 1440,
    height: 960,
    minWidth: 850,
    minHeight: 610,
    backgroundColor: '#f5f7f6',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      session: local,
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      webviewTag: false,
      devTools: !app.isPackaged,
    },
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  win.webContents.on('will-redirect', (event) => event.preventDefault())
  win.on('closed', () => app.quit())
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
      { role: 'editMenu' },
      { role: 'windowMenu' },
    ]),
  )
  await win.loadURL(origin)
  activate()
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', activate)
  app.on('activate', activate)
  app.on('window-all-closed', () => app.quit())
  app.enableSandbox()
  app
    .whenReady()
    .then(start)
    .catch((err) => {
      console.error(err)
      dialog.showErrorBox('ProtoFlow Studio', '无法启动本机工作台，请检查安装是否完整和数据目录是否可写。')
      app.quit()
    })
}
