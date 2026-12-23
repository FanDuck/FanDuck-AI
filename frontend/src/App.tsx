import React, { useCallback, useEffect, useState } from "react";
import { AboutModal } from "./components/AboutModal";
import { AgentView } from "./components/AgentView";
import { ChatView } from "./components/ChatView";
import { CommandPalette } from "./components/CommandPalette";
import { DashboardView } from "./components/DashboardView";
import { ImageView } from "./components/ImageView";
import { ModelsView } from "./components/ModelsView";
import { Sidebar } from "./components/Sidebar";
import { useToast } from "./components/Toast";
import { VideoView } from "./components/VideoView";
import { api } from "./services/api";
import type { DownloadTask, LocalModelFile, NavTab, SystemInfoResponse } from "./types";

const TAB_KEYS: Record<string, NavTab> = {
  "1": "dashboard",
  "2": "chat",
  "3": "image",
  "4": "video",
  "5": "agent",
  "6": "models",
};

export const App: React.FC = () => {
  const { notify } = useToast();
  const [activeTab, setActiveTab] = useState<NavTab>("dashboard");
  const [aboutOpen, setAboutOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [theme, setTheme] = useState<"dark" | "light">(
    () => (localStorage.getItem("soliscore_theme") as "dark" | "light") || "dark"
  );
  const [systemInfo, setSystemInfo] = useState<SystemInfoResponse | null>(null);
  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const [localFiles, setLocalFiles] = useState<LocalModelFile[]>([]);
  const [downloads, setDownloads] = useState<DownloadTask[]>([]);

  const [selectedLlmModel, setSelectedLlmModel] = useState<string>("");
  const [selectedLlmProvider, setSelectedLlmProvider] = useState<string>("");
  const [selectedImageModel, setSelectedImageModel] = useState<string>("");
  const [selectedVideoModel, setSelectedVideoModel] = useState<string>("");

  // Quick prompt handoff from Dashboard omnibox into Chat / Image / Agent
  const [queuedChatPrompt, setQueuedChatPrompt] = useState<string>("");
  const [queuedImagePrompt, setQueuedImagePrompt] = useState<string>("");
  const [queuedAgentGoal, setQueuedAgentGoal] = useState<string>("");

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("soliscore_theme", theme);
  }, [theme]);

  const refreshSystem = useCallback(async () => {
    try {
      const [sys, models, dls] = await Promise.all([
        api.getSystemInfo(),
        api.listModels(),
        api.listDownloads(),
      ]);
      setSystemInfo(sys);
      const localGgufs = (models.local_files || [])
        .filter((f) => f.category === "llm")
        .map((f) => f.name);
      setAvailableModels(
        Array.from(
          new Set([
            ...localGgufs,
            ...(models.strata_models || []),
            ...models.ollama_models,
            ...models.openai_compat_models,
          ])
        )
      );
      setLocalFiles(models.local_files || []);
      setDownloads(dls || []);
    } catch {
      // Backend might still be initializing
    }
  }, []);

  useEffect(() => {
    void refreshSystem();
  }, [refreshSystem]);

  useEffect(() => {
    const offNav = window.openlocElectron?.onNavigate?.((tab) => {
      setActiveTab(tab as NavTab);
    });
    const offAbout = window.openlocElectron?.onOpenAbout?.(() => {
      setAboutOpen(true);
    });
    return () => {
      offNav?.();
      offAbout?.();
    };
  }, []);

  // Global keyboard shortcuts: Ctrl/Cmd+K for Command Palette, Ctrl/Cmd+1..6 for tabs
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if ((e.ctrlKey || e.metaKey) && TAB_KEYS[e.key]) {
        e.preventDefault();
        setActiveTab(TAB_KEYS[e.key]);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const handleStartOllama = useCallback(async () => {
    try {
      const res = await api.startOllama();
      if (res.status === "started" || res.status === "already_running") {
        notify("ok", "Ollama 本地引擎已就绪", "现在可以直接拉取模型或开始离线对话。");
      } else if (!res.installed) {
        let saveDir: string | undefined;
        if (window.openlocElectron) {
          const picked = await window.openlocElectron.selectDirectory();
          if (picked) saveDir = picked;
        }
        await api.downloadOllamaInstaller(saveDir, true);
        notify("info", "正在下载 Ollama 安装程序", "下载完成后将自动打开安装向导。");
        setActiveTab("models");
      } else {
        notify("info", "正在后台启动 Ollama", res.message || "请稍候片刻自动连接。");
      }
      await refreshSystem();
    } catch (err) {
      notify("err", "启动 Ollama 失败", String(err));
    }
  }, [notify, refreshSystem]);

  const handleUseModel = useCallback((modelName: string, targetTab: NavTab, providerHint?: string) => {
    if (targetTab === "chat") {
      setSelectedLlmModel(modelName);
      if (providerHint) setSelectedLlmProvider(providerHint);
    }
    if (targetTab === "image") setSelectedImageModel(modelName);
    if (targetTab === "video") setSelectedVideoModel(modelName);
    setActiveTab(targetTab);
  }, []);

  const handleQuickDispatch = useCallback(
    (mode: "chat" | "image" | "agent", text: string) => {
      const clean = text.trim();
      if (!clean) {
        setActiveTab(mode);
        return;
      }
      if (mode === "chat") {
        setQueuedChatPrompt(clean);
        setActiveTab("chat");
      } else if (mode === "image") {
        setQueuedImagePrompt(clean);
        setActiveTab("image");
      } else {
        setQueuedAgentGoal(clean);
        setActiveTab("agent");
      }
    },
    []
  );

  const handleCopyApiUrl = useCallback(() => {
    void navigator.clipboard.writeText("http://127.0.0.1:18421/v1");
    notify("ok", "已复制本地 OpenAI API 地址", "http://127.0.0.1:18421/v1");
  }, [notify]);

  const handleOpenModelsDir = useCallback(async () => {
    const res = await api.openModelsDir();
    notify("info", "已打开本地模型目录", res.path);
  }, [notify]);

  const defaultLlmModel =
    selectedLlmModel ||
    availableModels[0] ||
    "qwen2.5-1.5b-instruct-q4_k_m.gguf";
  const readyLlmCount =
    availableModels.length +
    localFiles.filter((f) => f.category === "image" || f.category === "video").length;
  const defaultWorkspace = systemInfo?.settings?.agent_workspace || ".";
  const activeDownloadsCount = downloads.filter((d) => d.status === "downloading").length;

  return (
    <div className="shell">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        systemInfo={systemInfo}
        modelsCount={readyLlmCount}
        activeDownloadsCount={activeDownloadsCount}
        onStartOllama={handleStartOllama}
        onRefreshSystem={refreshSystem}
        onOpenPalette={() => setPaletteOpen(true)}
        onOpenAbout={() => setAboutOpen(true)}
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === "dark" ? "light" : "dark"))}
      />

      <main className="main">
        {activeTab === "dashboard" && (
          <DashboardView
            systemInfo={systemInfo}
            availableModelsCount={readyLlmCount}
            onStartOllama={handleStartOllama}
            onRefreshSystem={refreshSystem}
            onNavigate={setActiveTab}
            onQuickDispatch={handleQuickDispatch}
            onOpenPalette={() => setPaletteOpen(true)}
          />
        )}
        {activeTab === "chat" && (
          <ChatView
            availableModels={availableModels}
            defaultModel={defaultLlmModel}
            defaultProvider={selectedLlmProvider}
            builtinOnline={Boolean(systemInfo?.engines.llamacpp?.online)}
            ollamaOnline={Boolean(systemInfo?.engines.ollama.online)}
            strataOnline={Boolean(systemInfo?.engines.strata?.online)}
            queuedPrompt={queuedChatPrompt}
            onConsumeQueuedPrompt={() => setQueuedChatPrompt("")}
            onRefreshModels={refreshSystem}
            onNavigateModels={() => setActiveTab("models")}
          />
        )}
        {activeTab === "image" && (
          <ImageView
            defaultModel={selectedImageModel}
            localModels={localFiles.filter((f) => f.category === "image").map((f) => f.name)}
            comfyOnline={Boolean(systemInfo?.engines.comfyui.online)}
            queuedPrompt={queuedImagePrompt}
            onConsumeQueuedPrompt={() => setQueuedImagePrompt("")}
          />
        )}
        {activeTab === "video" && (
          <VideoView
            defaultModel={selectedVideoModel}
            localModels={localFiles.filter((f) => f.category === "video").map((f) => f.name)}
            comfyOnline={Boolean(systemInfo?.engines.comfyui.online)}
          />
        )}
        {activeTab === "agent" && (
          <AgentView
            defaultWorkspace={defaultWorkspace}
            availableModels={availableModels}
            defaultModel={defaultLlmModel}
            queuedGoal={queuedAgentGoal}
            onConsumeQueuedGoal={() => setQueuedAgentGoal("")}
          />
        )}
        {activeTab === "models" && (
          <ModelsView
            systemInfo={systemInfo}
            onStartOllama={handleStartOllama}
            onRefreshSystem={refreshSystem}
            onUseModel={handleUseModel}
          />
        )}
      </main>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onNavigate={setActiveTab}
        onUseModel={handleUseModel}
        onStartOllama={handleStartOllama}
        onOpenModelsDir={handleOpenModelsDir}
        onCopyApiUrl={handleCopyApiUrl}
        onRefreshSystem={refreshSystem}
        onToggleTheme={() => setTheme((prev) => (prev === "dark" ? "light" : "dark"))}
        onOpenAbout={() => setAboutOpen(true)}
        theme={theme}
        ollamaOnline={Boolean(systemInfo?.engines.ollama.online)}
        availableModels={availableModels}
        localFiles={localFiles}
      />

      <AboutModal open={aboutOpen} onClose={() => setAboutOpen(false)} />
    </div>
  );
};

export default App;
