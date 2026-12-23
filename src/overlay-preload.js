const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('launcher', { language: () => ipcRenderer.sendSync('i18n:boot') });
contextBridge.exposeInMainWorld('overlay', { on: (fn) => ipcRenderer.on('overlay', (_e, v) => fn(v)) });
