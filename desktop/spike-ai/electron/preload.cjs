// eslint-disable-next-line @typescript-eslint/no-require-imports -- a sandboxed preload cannot be an ES module
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("ai", { ask: (name, text) => ipcRenderer.invoke("ai:ask", name, text) });
