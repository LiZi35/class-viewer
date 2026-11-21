import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('ElectronAPI', {
  close: () => ipcRenderer.send('close')
})
