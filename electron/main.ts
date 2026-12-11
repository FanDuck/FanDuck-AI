import {
  app,
  BrowserWindow,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  Notification,
  screen,
  shell,
  Tray,
} from "electron";
import { ChildProcess, spawn } from "child_process";
import fs from "fs";
import http from "http";
import path from "path";

const isDev = process.env.OPENLOC_DEV === "1";
const BACKEND_PORT = 18421;
const GLOBAL_HOTKEY = "CommandOrControl+Alt+F";

interface WindowBounds {
  x?: number;
  y?: number;
  width: number;
  height: number;
  maximized?: boolean;
}

interface DesktopPrefs {
  closeToTray: boolean;
  autoLaunch: boolean;
  alwaysOnTop: boolean;
  trayBalloonShown: boolean;
  windowBounds?: WindowBounds;
}

const DEFAULT_PREFS: DesktopPrefs = {
  closeToTray: true,
  autoLaunch: false,
  alwaysOnTop: false,
  trayBalloonShown: false,
};

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let backendProcess: ChildProcess | null = null;
let isQuitting = false;
let prefs: DesktopPrefs = { ...DEFAULT_PREFS };

function getPrefsPath(): string {
  return path.join(app.getPath("userData"), "desktop-prefs.json");
}

function loadPrefs(): DesktopPrefs {
  try {
    const fp = getPrefsPath();
    if (fs.existsSync(fp)) {
      const parsed = JSON.parse(fs.readFileSync(fp, "utf-8")) as Partial<DesktopPrefs>;
      prefs = { ...DEFAULT_PREFS, ...parsed };
    }
  } catch {
    prefs = { ...DEFAULT_PREFS };
  }
  return prefs;
}

function savePrefs(patch?: Partial<DesktopPrefs>): DesktopPrefs {
  if (patch) {
    prefs = { ...prefs, ...patch };
  }
  try {
    const fp = getPrefsPath();
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    fs.writeFileSync(fp, JSON.stringify(prefs, null, 2), "utf-8");
  } catch {
    // Ignore disk write error
  }
  return prefs;
}

function broadcastPrefs(): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("desktop:prefsChanged", getPublicPrefs());
  }
}

function getPublicPrefs() {
  return {
    closeToTray: prefs.closeToTray,
    autoLaunch: prefs.autoLaunch,
    alwaysOnTop: prefs.alwaysOnTop,
    hotkey: "Ctrl + Alt + F",
  };
}

function applyAutoLaunch(enable: boolean): void {
  if (isDev) return;
  try {
    app.setLoginItemSettings({
      openAtLogin: enable,
      args: enable ? ["--hidden"] : [],
    });
  } catch {
    // Ignore on unsupported OS environments
  }
}

function resolveAppIconPath(): string | undefined {
  const candidates = [
    path.join(__dirname, "../build/icon.ico"),
    path.join(__dirname, "../build/icon.png"),
  ].map((p) => (p.includes("app.asar") ? p.replace("app.asar", "app.asar.unpacked") : p));

  if (process.platform === "win32" && fs.existsSync(candidates[0])) return candidates[0];
  if (fs.existsSync(candidates[1])) return candidates[1];
  if (fs.existsSync(candidates[0])) return candidates[0];

  const fallbackIco = path.join(__dirname, "../build/icon.ico");
  const fallbackPng = path.join(__dirname, "../build/icon.png");
  if (process.platform === "win32" && fs.existsSync(fallbackIco)) return fallbackIco;
  if (fs.existsSync(fallbackPng)) return fallbackPng;
  return undefined;
}

function startBackendSidecar(): void {
  if (isDev) return;
  const backendDir = path.join(process.resourcesPath, "backend");
  const exeName = process.platform === "win32" ? "openloc-backend.exe" : "openloc-backend";
  const frozenExe = path.join(backendDir, exeName);

  if (fs.existsSync(frozenExe)) {
    backendProcess = spawn(frozenExe, [], {
      cwd: backendDir,
      stdio: "ignore",
      windowsHide: true,
      env: { ...process.env, OPENLOC_PORT: String(BACKEND_PORT) },
    });
    return;
  }

  const pythonCmd = process.platform === "win32" ? "python" : "python3";
  backendProcess = spawn(
    pythonCmd,
    ["-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", String(BACKEND_PORT)],
    {
      cwd: backendDir,
      stdio: "ignore",
      windowsHide: true,
    }
  );
}

function waitForBackend(timeoutMs = 12000): Promise<void> {
  if (isDev) return Promise.resolve();
  const start = Date.now();
  return new Promise((resolve) => {
    const check = () => {
      const req = http.get(`http://127.0.0.1:${BACKEND_PORT}/api/health`, (res) => {
        res.resume();
        if (res.statusCode === 200 || Date.now() - start >= timeoutMs) {
          resolve();
        } else {
          setTimeout(check, 250);
        }
      });
      req.on("error", () => {
        if (Date.now() - start >= timeoutMs) {
          resolve();
        } else {
          setTimeout(check, 250);
        }
      });
    };
    check();
  });
}

function stopBackendSidecar(): void {
  if (!backendProcess) return;
  const pid = backendProcess.pid;
  try {
    if (process.platform === "win32" && pid) {
      spawn("taskkill", ["/pid", String(pid), "/T", "/F"], {
        stdio: "ignore",
        windowsHide: true,
      });
    } else if (!backendProcess.killed) {
      backendProcess.kill();
    }
  } catch {
    // Ignore cleanup race
  }
  backendProcess = null;
}

function showMainWindow(targetTab?: string): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow(false);
  }
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  if (!mainWindow.isVisible()) {
    mainWindow.show();
  }
  mainWindow.focus();
  if (targetTab) {
    mainWindow.webContents.send("app:navigate", targetTab);
  }
  refreshTrayMenu();
}

function hideMainWindowToTray(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  persistCurrentWindowBounds();
  mainWindow.hide();
  refreshTrayMenu();

  if (!prefs.trayBalloonShown) {
    savePrefs({ trayBalloonShown: true });
    if (process.platform === "win32" && tray) {
      try {
        tray.displayBalloon({
          iconType: "info",
          title: "FanDuck AI 已隐藏至系统托盘",
          content: "单击右下角托盘图标即可重新打开窗口，右键点击图标可彻底退出程序。",
        });
      } catch {
        // Fallback if balloon disabled by OS policy
      }
    } else if (Notification.isSupported()) {
      new Notification({
        title: "FanDuck AI 已最小化到托盘",
        body: "单击托盘图标可重新打开窗口，右键可退出。",
      }).show();
    }
  }
}

function quitApplication(): void {
  isQuitting = true;
  persistCurrentWindowBounds();
  app.quit();
}

function setAlwaysOnTopPref(value: boolean): void {
  savePrefs({ alwaysOnTop: value });
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setAlwaysOnTop(value);
  }
  buildChineseMenu();
  refreshTrayMenu();
  broadcastPrefs();
}

function setCloseToTrayPref(value: boolean): void {
  savePrefs({ closeToTray: value });
  refreshTrayMenu();
  broadcastPrefs();
}

function setAutoLaunchPref(value: boolean): void {
  savePrefs({ autoLaunch: value });
  applyAutoLaunch(value);
  refreshTrayMenu();
  broadcastPrefs();
}

function refreshTrayMenu(): void {
  if (!tray) return;
  const visible = Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible());
  const contextMenu = Menu.buildFromTemplate([
    {
      label: "打开 FanDuck AI 主窗口",
      accelerator: "CmdOrCtrl+Alt+F",
      click: () => showMainWindow(),
    },
    {
      label: "隐藏至系统托盘",
      enabled: visible,
      click: () => hideMainWindowToTray(),
    },
    { type: "separator" },
    {
      label: "快速打开工作区",
      submenu: [
        { label: "工作台概览", click: () => showMainWindow("dashboard") },
        { label: "本地大模型对话", click: () => showMainWindow("chat") },
        { label: "AI 绘图工坊", click: () => showMainWindow("image") },
        { label: "AI 视频生成", click: () => showMainWindow("video") },
        { label: "本地自主 Agent", click: () => showMainWindow("agent") },
        { label: "模型与系统设置", click: () => showMainWindow("models") },
      ],
    },
    { type: "separator" },
    {
      label: "窗口始终置顶",
      type: "checkbox",
      checked: prefs.alwaysOnTop,
      click: (item) => setAlwaysOnTopPref(item.checked),
    },
    {
      label: "开机自动静默启动",
      type: "checkbox",
      checked: prefs.autoLaunch,
      click: (item) => setAutoLaunchPref(item.checked),
    },
    {
      label: "关闭按钮 (×) 行为",
      submenu: [
        {
          label: "隐藏至系统托盘 (推荐)",
          type: "radio",
          checked: prefs.closeToTray,
          click: () => setCloseToTrayPref(true),
        },
        {
          label: "直接退出程序",
          type: "radio",
          checked: !prefs.closeToTray,
          click: () => setCloseToTrayPref(false),
        },
      ],
    },
    { type: "separator" },
    {
      label: "退出 FanDuck AI",
      click: () => quitApplication(),
    },
  ]);
  tray.setContextMenu(contextMenu);
}

function createSystemTray(): void {
  if (tray) return;
  const iconPath = resolveAppIconPath();
  let img = iconPath ? nativeImage.createFromPath(iconPath) : nativeImage.createEmpty();
  if (!img.isEmpty() && process.platform === "darwin") {
    img = img.resize({ width: 18, height: 18 });
  }
  tray = new Tray(img);
  tray.setToolTip("FanDuck AI V1.02 — 单击打开窗口 · 右键更多操作");

  // Single-click OR double-click on tray icon immediately opens and focuses the window
  tray.on("click", () => {
    showMainWindow();
  });
  tray.on("double-click", () => {
    showMainWindow();
  });
  tray.on("balloon-click", () => {
    showMainWindow();
  });

  refreshTrayMenu();
}

function buildChineseMenu(): void {
  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: "文件",
      submenu: [
        {
          label: "打开工作台首页",
          click: () => showMainWindow("dashboard"),
        },
        {
          label: "窗口始终置顶",
          type: "checkbox",
          checked: prefs.alwaysOnTop,
          click: (item) => setAlwaysOnTopPref(item.checked),
        },
        {
          label: "隐藏至系统托盘",
          accelerator: "CmdOrCtrl+W",
          click: () => hideMainWindowToTray(),
        },
        { type: "separator" },
        {
          label: "彻底退出 FanDuck AI",
          accelerator: "CmdOrCtrl+Q",
          click: () => quitApplication(),
        },
      ],
    },
    {
      label: "编辑",
      submenu: [
        { label: "撤销", role: "undo" },
        { label: "重做", role: "redo" },
        { type: "separator" },
        { label: "剪切", role: "cut" },
        { label: "复制", role: "copy" },
        { label: "粘贴", role: "paste" },
        { label: "全选", role: "selectAll" },
      ],
    },
    {
      label: "视图",
      submenu: [
        { label: "重新加载", role: "reload" },
        { label: "开发者工具", role: "toggleDevTools" },
        { type: "separator" },
        { label: "实际大小", role: "resetZoom" },
        { label: "放大", role: "zoomIn" },
        { label: "缩小", role: "zoomOut" },
        { type: "separator" },
        { label: "全屏切换", role: "togglefullscreen" },
      ],
    },
    {
      label: "工作区",
      submenu: [
        {
          label: "工作台首页 (硬件体检)",
          accelerator: "CmdOrCtrl+1",
          click: () => showMainWindow("dashboard"),
        },
        {
          label: "本地大模型对话",
          accelerator: "CmdOrCtrl+2",
          click: () => showMainWindow("chat"),
        },
        {
          label: "AI 绘图工坊",
          accelerator: "CmdOrCtrl+3",
          click: () => showMainWindow("image"),
        },
        {
          label: "AI 视频生成",
          accelerator: "CmdOrCtrl+4",
          click: () => showMainWindow("video"),
        },
        {
          label: "本地自主 Agent",
          accelerator: "CmdOrCtrl+5",
          click: () => showMainWindow("agent"),
        },
        {
          label: "模型中心与系统设置",
          accelerator: "CmdOrCtrl+6",
          click: () => showMainWindow("models"),
        },
      ],
    },
    {
      label: "帮助",
      submenu: [
        {
          label: "关于 FanDuck AI",
          click: () => {
            showMainWindow();
            if (mainWindow) {
              mainWindow.webContents.send("app:openAbout");
            } else {
              void dialog.showMessageBox({
                type: "info",
                title: "关于 FanDuck AI",
                message: "FanDuck AI V1.02",
                detail:
                  "作者：FanDuck\n开源协议：MIT License\n\n本项目完全开源，内置原生 Vulkan/CPU 推理引擎，致力于打造零门槛、隐私安全的本地全模态 AI 桌面工作站。",
              });
            }
          },
        },
      ],
    },
  ];
  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}

function getValidatedWindowBounds(): WindowBounds {
  const saved = prefs.windowBounds;
  const fallback: WindowBounds = { width: 1380, height: 880, maximized: false };
  if (!saved || !saved.width || !saved.height) return fallback;

  const width = Math.max(1040, saved.width);
  const height = Math.max(700, saved.height);

  if (typeof saved.x === "number" && typeof saved.y === "number") {
    const displays = screen.getAllDisplays();
    const visibleOnAny = displays.some((d) => {
      const b = d.workArea;
      return (
        saved.x! + width > b.x + 80 &&
        saved.x! < b.x + b.width - 80 &&
        saved.y! + height > b.y + 60 &&
        saved.y! < b.y + b.height - 60
      );
    });
    if (visibleOnAny) {
      return { x: saved.x, y: saved.y, width, height, maximized: saved.maximized };
    }
  }
  return { width, height, maximized: saved.maximized };
}

function persistCurrentWindowBounds(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const maximized = mainWindow.isMaximized();
  const normalBounds = maximized ? prefs.windowBounds : mainWindow.getBounds();
  savePrefs({
    windowBounds: {
      x: normalBounds?.x,
      y: normalBounds?.y,
      width: normalBounds?.width || 1380,
      height: normalBounds?.height || 880,
      maximized,
    },
  });
}

function attachNativeContextMenu(win: BrowserWindow): void {
  win.webContents.on("context-menu", (_event, params) => {
    const items: Electron.MenuItemConstructorOptions[] = [];

    if (params.mediaType === "image" && params.hasImageContents) {
      items.push(
        {
          label: "复制图像到剪贴板",
          click: () => win.webContents.copyImageAt(params.x, params.y),
        },
        { type: "separator" }
      );
    }

    if (params.isEditable) {
      items.push(
        { label: "撤销", role: "undo", enabled: params.editFlags.canUndo },
        { label: "重做", role: "redo", enabled: params.editFlags.canRedo },
        { type: "separator" },
        { label: "剪切", role: "cut", enabled: params.editFlags.canCut },
        { label: "复制", role: "copy", enabled: params.editFlags.canCopy },
        { label: "粘贴", role: "paste", enabled: params.editFlags.canPaste },
        { label: "全选", role: "selectAll", enabled: params.editFlags.canSelectAll }
      );
    } else if (params.selectionText && params.selectionText.trim().length > 0) {
      items.push(
        { label: "复制选中内容", role: "copy", enabled: params.editFlags.canCopy },
        { label: "全选", role: "selectAll" }
      );
    }

    if (items.length > 0) {
      Menu.buildFromTemplate(items).popup({ window: win });
    }
  });
}

function createWindow(startHidden = false): void {
  const iconPath = resolveAppIconPath();
  const bounds = getValidatedWindowBounds();

  mainWindow = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    minWidth: 1040,
    minHeight: 700,
    show: false,
    alwaysOnTop: prefs.alwaysOnTop,
    title: "FanDuck AI",
    icon: iconPath,
    backgroundColor: "#0a0b0d",
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  attachNativeContextMenu(mainWindow);

  // Open external http/https URLs safely in the user's system browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("http://") || url.startsWith("https://")) {
      void shell.openExternal(url);
    }
    return { action: "deny" };
  });

  mainWindow.once("ready-to-show", () => {
    if (!mainWindow) return;
    if (bounds.maximized) {
      mainWindow.maximize();
    }
    if (!startHidden) {
      mainWindow.show();
    }
    refreshTrayMenu();
  });

  // Intercept window close button (×) -> hide to system tray when closeToTray is enabled
  mainWindow.on("close", (event) => {
    if (!isQuitting && prefs.closeToTray) {
      event.preventDefault();
      hideMainWindowToTray();
      return;
    }
    persistCurrentWindowBounds();
  });

  mainWindow.on("show", () => refreshTrayMenu());
  mainWindow.on("hide", () => refreshTrayMenu());
  mainWindow.on("resize", () => {
    if (mainWindow && !mainWindow.isMaximized()) {
      persistCurrentWindowBounds();
    }
  });

  if (isDev) {
    void mainWindow.loadURL("http://127.0.0.1:5173");
  } else {
    void mainWindow.loadFile(path.join(__dirname, "../frontend/dist/index.html"));
  }

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

// --- IPC Handlers ---
ipcMain.handle("dialog:selectDirectory", async () => {
  if (!mainWindow) return null;
  const res = await dialog.showOpenDialog(mainWindow, {
    properties: ["openDirectory"],
  });
  if (res.canceled || res.filePaths.length === 0) return null;
  return res.filePaths[0];
});

ipcMain.handle("dialog:selectModelFile", async () => {
  if (!mainWindow) return null;
  const res = await dialog.showOpenDialog(mainWindow, {
    properties: ["openFile"],
    filters: [
      { name: "AI Models", extensions: ["gguf", "safetensors", "ckpt", "pt"] },
      { name: "All Files", extensions: ["*"] },
    ],
  });
  if (res.canceled || res.filePaths.length === 0) return null;
  return res.filePaths[0];
});

ipcMain.handle("app:getPlatform", () => process.platform);

ipcMain.handle("desktop:getPrefs", () => getPublicPrefs());

ipcMain.handle(
  "desktop:updatePrefs",
  (_evt, patch: Partial<Pick<DesktopPrefs, "closeToTray" | "autoLaunch" | "alwaysOnTop">>) => {
    if (typeof patch.alwaysOnTop === "boolean") {
      setAlwaysOnTopPref(patch.alwaysOnTop);
    }
    if (typeof patch.closeToTray === "boolean") {
      setCloseToTrayPref(patch.closeToTray);
    }
    if (typeof patch.autoLaunch === "boolean") {
      setAutoLaunchPref(patch.autoLaunch);
    }
    return getPublicPrefs();
  }
);

ipcMain.handle("desktop:hideToTray", () => {
  hideMainWindowToTray();
  return true;
});

ipcMain.handle("desktop:quitApp", () => {
  quitApplication();
  return true;
});

// --- Single Instance & Lifecycle ---
if (process.platform === "win32") {
  app.setAppUserModelId("com.fanduck.ai");
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    showMainWindow();
  });

  app.whenReady().then(async () => {
    loadPrefs();
    buildChineseMenu();
    createSystemTray();
    startBackendSidecar();

    // Register global quick toggle hotkey (Ctrl+Alt+F)
    try {
      globalShortcut.register(GLOBAL_HOTKEY, () => {
        if (mainWindow && mainWindow.isVisible() && mainWindow.isFocused()) {
          hideMainWindowToTray();
        } else {
          showMainWindow();
        }
      });
    } catch {
      // Ignore if hotkey already bound by another app
    }

    await waitForBackend();
    const launchedHidden = process.argv.includes("--hidden");
    createWindow(launchedHidden);

    app.on("activate", () => {
      showMainWindow();
    });
  });
}

app.on("window-all-closed", () => {
  // Keep alive in tray when closeToTray is active unless explicitly quitting
  if (isQuitting || !prefs.closeToTray) {
    stopBackendSidecar();
    if (process.platform !== "darwin") {
      app.quit();
    }
  }
});

app.on("before-quit", () => {
  isQuitting = true;
  stopBackendSidecar();
});

app.on("will-quit", () => {
  globalShortcut.unregisterAll();
  if (tray) {
    tray.destroy();
    tray = null;
  }
});
