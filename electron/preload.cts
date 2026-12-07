import { contextBridge, ipcRenderer } from "electron";
contextBridge.exposeInMainWorld("tuda", {
  approvePairing: (id: string, allow: boolean) =>
    ipcRenderer.invoke("approvePairing", id, allow),
  state: () => ipcRenderer.invoke("state"),
  save: (id: string) => ipcRenderer.invoke("save", id),
  saveMany: (ids: string[]) => ipcRenderer.invoke("saveMany", ids),
  release: () => ipcRenderer.invoke("release"),
  reveal: (id: string) => ipcRenderer.invoke("reveal", id),
  remove: (id: string) => ipcRenderer.invoke("remove", id),
  settings: (settings: unknown) => ipcRenderer.invoke("settings", settings),
  folder: () => ipcRenderer.invoke("folder"),
  rotate: () => ipcRenderer.invoke("rotate"),
  copy: () => ipcRenderer.invoke("copy"),
  createShortcut: () => ipcRenderer.invoke("createShortcut"),
  openGitHub: () => ipcRenderer.invoke("openGitHub"),
  onState: (callback: (state: unknown) => void) => {
    const listener = (_: unknown, state: unknown) => callback(state);
    ipcRenderer.on("state", listener);
    return () => ipcRenderer.removeListener("state", listener);
  },
});
