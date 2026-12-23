const { contextBridge, ipcRenderer } = require('electron')
if (process.isMainFrame) {
  contextBridge.exposeInMainWorld('studioWorkspace', {
    load: () => ipcRenderer.sendSync('studio:load'),
    save: (snapshot) => ipcRenderer.sendSync('studio:save', snapshot),
  })
}
