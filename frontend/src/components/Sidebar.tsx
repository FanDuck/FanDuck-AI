import React, { useEffect, useState } from "react";
import {
  Bot,
  Box,
  Film,
  Home,
  Image as ImageIcon,
  Info,
  Loader2,
  MessageSquare,
  Minimize2,
  Moon,
  Pin,
  Power,
  RefreshCw,
  Search,
  Sun,
} from "lucide-react";
import type { DesktopPrefs, NavTab, SystemInfoResponse } from "../types";
import { SolisLogo } from "./SolisLogo";

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  systemInfo: SystemInfoResponse | null;
  modelsCount: number;
  activeDownloadsCount: number;
  onStartOllama: () => Promise<void>;
  onRefreshSystem: () => Promise<void>;
  onOpenPalette: () => void;
  onOpenAbout: () => void;
  theme: "dark" | "light";
  onToggleTheme: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  onSelectTab,
  systemInfo,
  modelsCount,
  activeDownloadsCount,
  onStartOllama,
  onRefreshSystem,
  onOpenPalette,
  onOpenAbout,
  theme,
  onToggleTheme,
}) => {
  const [starting, setStarting] = useState(false);
  const [desktopPrefs, setDesktopPrefs] = useState<DesktopPrefs | null>(null);
  const hw = systemInfo?.hardware;

  useEffect(() => {
    const bridge = window.openlocElectron;
    if (!bridge?.getDesktopPrefs) return;
    void bridge.getDesktopPrefs().then(setDesktopPrefs).catch(() => undefined);
    const unsubscribe = bridge.onDesktopPrefsChanged?.((next) => setDesktopPrefs(next));
    return () => unsubscribe?.();
  }, []);

  const handleTogglePin = async () => {
    const bridge = window.openlocElectron;
    if (!bridge?.updateDesktopPrefs || !desktopPrefs) return;
    const next = await bridge.updateDesktopPrefs({ alwaysOnTop: !desktopPrefs.alwaysOnTop });
    setDesktopPrefs(next);
  };
  const engines = systemInfo?.engines;
  const ollamaOnline = Boolean(engines?.ollama.online);
  const strataOnline = Boolean(engines?.strata?.online);
  const builtinLlmOnline = Boolean(engines?.llamacpp?.online);
  const comfyOnline = Boolean(engines?.comfyui.online);
  const sdcppOnline = Boolean(engines?.sdcpp?.online);
  const hasVulkan = Boolean(
    engines?.sdcpp?.devices?.some((d) => d.id.toLowerCase().startsWith("vulkan"))
  );

  const handleStart = async () => {
    setStarting(true);
    try {
      await onStartOllama();
    } finally {
      setStarting(false);
    }
  };

  return (
    <aside className="sidebar">
      <div className="sidebar__brand">
        <SolisLogo size={30} />
        <div className="grow">
          <div className="sidebar__brand-name">FanDuck AI</div>
          <div className="sidebar__brand-sub">Local AI Studio</div>
        </div>
        <span className="tag tag--mono">V1.03</span>
      </div>

      <button className="search-trigger" onClick={onOpenPalette} title="打开命令面板 (Ctrl+K)">
        <Search size={13.5} />
        <span>搜索与命令…</span>
        <span className="kbd">Ctrl K</span>
      </button>

      <nav className="nav" aria-label="主导航">
        <div className="nav-group">
          <div className="nav-group__label">工作区</div>
          <button
            className={`nav-item ${activeTab === "dashboard" ? "is-active" : ""}`}
            onClick={() => onSelectTab("dashboard")}
          >
            <Home size={16} />
            <span>工作台概览</span>
          </button>
          <button
            className={`nav-item ${activeTab === "chat" ? "is-active" : ""}`}
            onClick={() => onSelectTab("chat")}
          >
            <MessageSquare size={16} />
            <span>本地大模型</span>
          </button>
          <button
            className={`nav-item ${activeTab === "image" ? "is-active" : ""}`}
            onClick={() => onSelectTab("image")}
          >
            <ImageIcon size={16} />
            <span>Stable Diffusion 绘图</span>
          </button>
          <button
            className={`nav-item ${activeTab === "video" ? "is-active" : ""}`}
            onClick={() => onSelectTab("video")}
          >
            <Film size={16} />
            <span>视频生成</span>
          </button>
          <button
            className={`nav-item ${activeTab === "agent" ? "is-active" : ""}`}
            onClick={() => onSelectTab("agent")}
          >
            <Bot size={16} />
            <span>本地 Agent</span>
          </button>
        </div>

        <div className="nav-group">
          <div className="nav-group__label">算力与资产</div>
          <button
            className={`nav-item ${activeTab === "models" ? "is-active" : ""}`}
            onClick={() => onSelectTab("models")}
          >
            <Box size={16} />
            <span>模型与系统</span>
            {(activeDownloadsCount > 0 || modelsCount > 0) && (
              <span className="nav-item__meta">
                {activeDownloadsCount > 0 ? (
                  <span className="tag tag--brand num">{activeDownloadsCount} 下载中</span>
                ) : (
                  <span className="t-11 fg-3 num">{modelsCount}</span>
                )}
              </span>
            )}
          </button>
        </div>
      </nav>

      {/* Live Engine & Telemetry Card */}
      <div className="engine-card">
        <div className="row row--between">
          <span className="t-11 fg-3" style={{ fontWeight: 600, letterSpacing: "0.03em" }}>
            本地推理引擎
          </span>
          {hw && (
            <span className="t-11 fg-3 mono num">
              RAM {Math.round(hw.ram_percent)}%
            </span>
          )}
        </div>

        <div className="engine-row">
          <span
            className={`dot ${
              strataOnline || builtinLlmOnline || ollamaOnline ? "dot--ok dot--pulse" : "dot--warn"
            }`}
          />
          <span>大模型引擎</span>
          <span className="engine-row__state">
            {strataOnline
              ? "Strata MoE"
              : builtinLlmOnline
              ? hasVulkan
                ? "内置 Vulkan"
                : "内置就绪"
              : ollamaOnline
              ? "Ollama 在线"
              : "未启动"}
          </span>
        </div>

        <div className="engine-row">
          <span
            className={`dot ${
              comfyOnline || sdcppOnline ? "dot--ok dot--pulse" : "dot--off"
            }`}
          />
          <span>绘图引擎</span>
          <span className="engine-row__state">
            {comfyOnline
              ? "ComfyUI"
              : sdcppOnline
              ? hasVulkan
                ? "内置 Vulkan"
                : "内置就绪"
              : "未就绪"}
          </span>
        </div>

        {!builtinLlmOnline && !ollamaOnline && (
          <button
            className="btn btn--primary btn--sm btn--block"
            disabled={starting}
            onClick={() => void handleStart()}
          >
            {starting ? <Loader2 size={13} className="spin" /> : <Power size={13} />}
            {starting
              ? "正在处理…"
              : engines?.ollama.installed === false
              ? "一键下载安装 Ollama"
              : "一键启动 Ollama"}
          </button>
        )}
      </div>

      <div className="sidebar__footer">
        <button
          className="btn btn--ghost btn--sm btn--icon"
          onClick={onToggleTheme}
          title={theme === "dark" ? "切换浅色主题" : "切换深色主题"}
        >
          {theme === "dark" ? <Sun size={14} /> : <Moon size={14} />}
        </button>
        <button
          className="btn btn--ghost btn--sm btn--icon"
          onClick={() => void onRefreshSystem()}
          title="刷新硬件与引擎状态"
        >
          <RefreshCw size={13.5} />
        </button>
        {desktopPrefs && (
          <>
            <button
              className="btn btn--ghost btn--sm btn--icon"
              style={
                desktopPrefs.alwaysOnTop
                  ? { color: "var(--brand-fg)", background: "var(--brand-soft)" }
                  : undefined
              }
              onClick={() => void handleTogglePin()}
              title={desktopPrefs.alwaysOnTop ? "取消窗口始终置顶" : "窗口始终置顶"}
            >
              <Pin size={13.5} />
            </button>
            <button
              className="btn btn--ghost btn--sm btn--icon"
              onClick={() => void window.openlocElectron?.hideToTray?.()}
              title={`隐藏窗口至右下角系统托盘 (${desktopPrefs.hotkey})`}
            >
              <Minimize2 size={13.5} />
            </button>
          </>
        )}
        <button
          className="btn btn--ghost btn--sm"
          style={{ marginLeft: "auto" }}
          onClick={onOpenAbout}
        >
          <Info size={13.5} />
          <span>关于</span>
        </button>
      </div>
    </aside>
  );
};
