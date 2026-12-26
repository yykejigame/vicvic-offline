'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('vicvicSettings', {
  getConfig: () => ipcRenderer.invoke('ipc-offline-config-get'),
  saveConfig: (config) => ipcRenderer.invoke('ipc-offline-config-save', config),
  openConfigLocation: () => ipcRenderer.invoke('ipc-offline-config-open'),
  closeWindow: () => ipcRenderer.invoke('ipc-offline-settings-close'),
});
