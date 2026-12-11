import { contextBridge, ipcRenderer } from "electron";

export interface DesktopPrefsPayload {
  closeToTray: boolean;
  autoLaunch: boolean;
  alwaysOnTop: boolean;
  hotkey: string;
}

contextBridge.exposeInMainWorld("openlocElectron", {
  selectDirectory: (): Promise<string | null> => ipcRenderer.invoke("dialog:selectDirectory"),
  selectModelFile: (): Promise<string | null> => ipcRenderer.invoke("dialog:selectModelFile"),
  getPlatform: (): Promise<string> => ipcRenderer.invoke("app:getPlatform"),
  getDesktopPrefs: (): Promise<DesktopPrefsPayload> => ipcRenderer.invoke("desktop:getPrefs"),
  updateDesktopPrefs: (
    patch: Partial<Omit<DesktopPrefsPayload, "hotkey">>
  ): Promise<DesktopPrefsPayload> => ipcRenderer.invoke("desktop:updatePrefs", patch),
  hideToTray: (): Promise<boolean> => ipcRenderer.invoke("desktop:hideToTray"),
  quitApp: (): Promise<boolean> => ipcRenderer.invoke("desktop:quitApp"),
  onDesktopPrefsChanged: (cb: (prefs: DesktopPrefsPayload) => void) => {
    const handler = (_evt: unknown, next: DesktopPrefsPayload) => cb(next);
    ipcRenderer.on("desktop:prefsChanged", handler);
    return () => ipcRenderer.removeListener("desktop:prefsChanged", handler);
  },
  onNavigate: (cb: (tab: string) => void) => {
    const handler = (_evt: unknown, tab: string) => cb(tab);
    ipcRenderer.on("app:navigate", handler);
    return () => ipcRenderer.removeListener("app:navigate", handler);
  },
  onOpenAbout: (cb: () => void) => {
    const handler = () => cb();
    ipcRenderer.on("app:openAbout", handler);
    return () => ipcRenderer.removeListener("app:openAbout", handler);
  },
});
