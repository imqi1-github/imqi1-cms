import { contextBridge, ipcRenderer } from "electron";

import type { OwnerState, RendererState } from "./types";

const api = {
  getState: (): Promise<RendererState> => ipcRenderer.invoke("agent:get-state"),

  setStatus: (payload: { state: OwnerState; activity: string; manual: boolean }): Promise<RendererState> =>
    ipcRenderer.invoke("agent:set-status", payload),

  saveSettings: (payload: {
    serverUrl: string;
    token?: string;
    autoStart?: boolean;
    showWindowTitle?: boolean;
  }): Promise<RendererState> =>
    ipcRenderer.invoke("agent:save-settings", payload),

  testConnection: (): Promise<{ ok: boolean; error: string | null }> =>
    ipcRenderer.invoke("agent:test-connection"),

  openAdmin: (): Promise<void> => ipcRenderer.invoke("agent:open-admin"),

  hide: (): Promise<void> => ipcRenderer.invoke("agent:hide"),

  quit: (): Promise<void> => ipcRenderer.invoke("agent:quit"),

  onUpdate: (callback: (state: RendererState) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: RendererState) => callback(state);
    ipcRenderer.on("agent:update", listener);
    return () => ipcRenderer.removeListener("agent:update", listener);
  },

  onNavigate: (callback: (tab: string) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, tab: string) => callback(tab);
    ipcRenderer.on("agent:navigate", listener);
    return () => ipcRenderer.removeListener("agent:navigate", listener);
  },
};

contextBridge.exposeInMainWorld("ownerAgent", api);
