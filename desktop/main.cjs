const { app, BrowserWindow, dialog, session, Menu, ipcMain } = require('electron')
const { workspace } = require('./workspace.cjs')
const { join, delimiter } = require('node:path')
const { homedir } = require('node:os')

// Only development builds started with an explicit, separate user-data
// directory may render a test window without taking over the desktop.
const backgroundTest =
  !app.isPackaged &&
  app.commandLine.hasSwitch('protoflow-background-test') &&
  !!app.commandLine.getSwitchValue('user-data-dir')
if (backgroundTest && process.platform === 'darwin') app.setActivationPolicy('prohibited')
let win
function activate() {
  if (backgroundTest || !win || win.isDestroyed()) return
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
  // Type-check the server source, even on a second build with an existing
  // esbuild bundle. Electron still loads the packaged ESM entry at runtime.
  const entry = '../.local/desktop/backend.mjs'
  /** @type {typeof import('../server/index')} */
  const { listening, desktopToken, unavailableProjects } = await import(entry)
  if (!desktopToken) throw Error('桌面会话初始化失败')
  const origin = await listening
  const store = workspace(process.env.PROTOFLOW_DATA, unavailableProjects)
  // The session outlives the BrowserWindow. A request can still be dispatched
  // after closing the last window, when reading win.webContents would throw.
  let ownerId = null
  for (const action of ['load', 'save']) {
    ipcMain.on('studio:' + action, (event, payload) => {
      try {
        const sender = event.senderFrame
        if (
          !sender ||
          ownerId === null ||
          event.sender.isDestroyed() ||
          event.sender.id !== ownerId ||
          sender !== event.sender.mainFrame ||
          new URL(sender.url).origin !== origin
        )
          throw Error('非法来源')
        event.returnValue = { ok: true, data: store[action](payload) }
      } catch {
        event.returnValue = { ok: false }
      }
    })
  }
  const local = session.fromPartition('studio')
  local.setPermissionRequestHandler((_contents, _permission, respond) => respond(false))
  local.setPermissionCheckHandler(() => false)
  local.webRequest.onBeforeSendHeaders({ urls: ['http://*/*', 'https://*/*'] }, (details, respond) => {
    if (ownerId === null || details.webContentsId !== ownerId || new URL(details.url).origin !== origin)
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
      preload: join(__dirname, 'preload.cjs'),
      session: local,
      nodeIntegration: false,
      backgroundThrottling: !backgroundTest,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      webviewTag: false,
      devTools: !app.isPackaged,
    },
  })
  ownerId = win.webContents.id
  win.webContents.once('destroyed', () => {
    ownerId = null
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  win.webContents.on('will-redirect', (event) => event.preventDefault())
  win.webContents.on('will-prevent-unload', (event) => {
    const choice = dialog.showMessageBoxSync(win, {
      type: 'warning',
      buttons: ['返回工作台', '放弃未保存的修改并退出'],
      cancelId: 0,
      message: '本地保存失败，请检查可用空间与目录权限。',
    })
    if (choice === 1) event.preventDefault()
  })
  win.once('closed', () => {
    ownerId = null
    win = null
    app.quit()
  })
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(process.platform === 'darwin' ? [/** @type {const} */ ({ role: 'appMenu' })] : []),
      { role: 'editMenu' },
      { role: 'windowMenu' },
    ]),
  )
  // Quitting during the initial navigation rejects loadURL. Do not open
  // a blocking error dialog for a window the user has already closed.
  let shuttingDown = false
  const closing = () => {
    shuttingDown = true
  }
  app.once('before-quit', closing)
  try {
    await win.loadURL(origin)
  } catch (error) {
    if (!shuttingDown && win && !win.isDestroyed()) throw error
    return
  } finally {
    app.off('before-quit', closing)
  }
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
