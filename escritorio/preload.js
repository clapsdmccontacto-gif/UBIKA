'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const plan = ipcRenderer.sendSync('ubika:plan');
contextBridge.exposeInMainWorld('ubikaDesk', {
  plan,
  write: (rel, data) => ipcRenderer.invoke('fs:write', rel, data),
  append: (rel, data, header) => ipcRenderer.invoke('fs:append', rel, data, header),
  read: rel => ipcRenderer.invoke('fs:read', rel),
  exists: rel => ipcRenderer.invoke('fs:exists', rel),
  open: rel => ipcRenderer.invoke('fs:open', rel),
  css: css => ipcRenderer.invoke('doc:css', css),
  doc: (rel, title, html, pdf) => ipcRenderer.invoke('doc:save', rel, title, html, pdf),
  activar: key => ipcRenderer.invoke('lic:activar', key),
  onBackupRequest: fn => ipcRenderer.on('respaldo:pedir', (e, motivo) => fn(motivo)),
  backupDone: () => ipcRenderer.send('respaldo:hecho'),
  onRestore: fn => ipcRenderer.on('respaldo:restaurar', (e, txt) => fn(txt)),
  nubeActivar: () => ipcRenderer.invoke('nube:activar'),
  nubeCredenciales: () => ipcRenderer.invoke('nube:credenciales'),
  onNube: fn => ipcRenderer.on('nube:abrir', (e, acc) => fn(acc))
});
