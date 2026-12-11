import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Bot,
  Box,
  Copy,
  Film,
  FolderOpen,
  Home,
  Image as ImageIcon,
  Info,
  LogOut,
  MessageSquare,
  Minimize2,
  Moon,
  Pin,
  Power,
  RefreshCw,
  Search,
  Sparkles,
  Sun,
} from "lucide-react";
import type { LocalModelFile, NavTab } from "../types";

export interface PaletteCommand {
  id: string;
  group: string;
  label: string;
  keywords?: string;
  shortcut?: string[];
  icon: React.ReactNode;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (tab: NavTab) => void;
  onUseModel: (modelName: string, targetTab: NavTab) => void;
  onStartOllama: () => Promise<void>;
  onOpenModelsDir: () => Promise<void>;
  onCopyApiUrl: () => void;
  onRefreshSystem: () => Promise<void>;
  onToggleTheme: () => void;
  onOpenAbout: () => void;
  theme: "dark" | "light";
  ollamaOnline: boolean;
  availableModels: string[];
  localFiles: LocalModelFile[];
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  onNavigate,
  onUseModel,
  onStartOllama,
  onOpenModelsDir,
  onCopyApiUrl,
  onRefreshSystem,
  onToggleTheme,
  onOpenAbout,
  theme,
  ollamaOnline,
  availableModels,
  localFiles,
}) => {
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIdx(0);
      setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [open]);

  const commands = useMemo<PaletteCommand[]>(() => {
    const base: PaletteCommand[] = [
      {
        id: "nav-dashboard",
        group: "工作区导航",
        label: "前往 工作台概览（硬件体检）",
        keywords: "dashboard home 首页 概览 硬件",
        shortcut: ["Ctrl", "1"],
        icon: <Home size={15} />,
        run: () => onNavigate("dashboard"),
      },
      {
        id: "nav-chat",
        group: "工作区导航",
        label: "前往 本地大模型对话",
        keywords: "chat llm 对话 聊天 大模型",
        shortcut: ["Ctrl", "2"],
        icon: <MessageSquare size={15} />,
        run: () => onNavigate("chat"),
      },
      {
        id: "nav-image",
        group: "工作区导航",
        label: "前往 AI 绘图工坊",
        keywords: "image draw flux sdxl 绘图 生图",
        shortcut: ["Ctrl", "3"],
        icon: <ImageIcon size={15} />,
        run: () => onNavigate("image"),
      },
      {
        id: "nav-video",
        group: "工作区导航",
        label: "前往 AI 视频生成",
        keywords: "video wan svd 视频 动画",
        shortcut: ["Ctrl", "4"],
        icon: <Film size={15} />,
        run: () => onNavigate("video"),
      },
      {
        id: "nav-agent",
        group: "工作区导航",
        label: "前往 本地自主 Agent",
        keywords: "agent 智能体 工具 沙盒",
        shortcut: ["Ctrl", "5"],
        icon: <Bot size={15} />,
        run: () => onNavigate("agent"),
      },
      {
        id: "nav-models",
        group: "工作区导航",
        label: "前往 模型中心与系统设置",
        keywords: "models hub download settings 模型 下载 设置",
        shortcut: ["Ctrl", "6"],
        icon: <Box size={15} />,
        run: () => onNavigate("models"),
      },
      {
        id: "act-ollama",
        group: "快捷指令",
        label: ollamaOnline ? "Ollama 引擎已在线（点击重新检测）" : "一键启动 / 安装 Ollama 本地引擎",
        keywords: "ollama start engine 启动 安装",
        icon: <Power size={15} />,
        run: () => void onStartOllama(),
      },
      {
        id: "act-folder",
        group: "快捷指令",
        label: "打开本地模型存储目录",
        keywords: "folder dir open 目录 文件夹",
        icon: <FolderOpen size={15} />,
        run: () => void onOpenModelsDir(),
      },
      {
        id: "act-api",
        group: "快捷指令",
        label: "复制本地 OpenAI 兼容 API 地址",
        keywords: "api openai copy url 复制",
        icon: <Copy size={15} />,
        run: () => onCopyApiUrl(),
      },
      {
        id: "act-theme",
        group: "快捷指令",
        label: theme === "dark" ? "切换为 浅色主题 (Light)" : "切换为 深色主题 (Dark)",
        keywords: "theme dark light 主题 深色 浅色",
        icon: theme === "dark" ? <Sun size={15} /> : <Moon size={15} />,
        run: () => onToggleTheme(),
      },
      {
        id: "act-refresh",
        group: "快捷指令",
        label: "刷新硬件体检与引擎连接状态",
        keywords: "refresh reload 刷新 体检",
        icon: <RefreshCw size={15} />,
        run: () => void onRefreshSystem(),
      },
      {
        id: "act-about",
        group: "快捷指令",
        label: "关于 FanDuck AI V1.02（作者 FanDuck）",
        keywords: "about fanduck 关于 版本 开源",
        icon: <Info size={15} />,
        run: () => onOpenAbout(),
      },
    ];

    if (window.openlocElectron?.getDesktopPrefs) {
      base.push(
        {
          id: "desk-pin",
          group: "PC 桌面控制",
          label: "切换 窗口始终置顶显示",
          keywords: "pin top 置顶 浮窗",
          icon: <Pin size={15} />,
          run: () => {
            void window.openlocElectron
              ?.getDesktopPrefs?.()
              .then((p) => window.openlocElectron?.updateDesktopPrefs?.({ alwaysOnTop: !p.alwaysOnTop }));
          },
        },
        {
          id: "desk-tray",
          group: "PC 桌面控制",
          label: "隐藏主窗口至右下角系统托盘",
          keywords: "tray hide minimize 隐藏 托盘 后台",
          shortcut: ["Ctrl", "Alt", "F"],
          icon: <Minimize2 size={15} />,
          run: () => void window.openlocElectron?.hideToTray?.(),
        },
        {
          id: "desk-quit",
          group: "PC 桌面控制",
          label: "彻底退出 FanDuck AI 客户端",
          keywords: "quit exit close 退出 关闭",
          shortcut: ["Ctrl", "Q"],
          icon: <LogOut size={15} />,
          run: () => void window.openlocElectron?.quitApp?.(),
        }
      );
    }

    for (const m of availableModels) {
      base.push({
        id: `model-${m}`,
        group: "直达已就绪模型",
        label: `使用 ${m} 开始对话`,
        keywords: `model ${m}`,
        icon: <Sparkles size={15} />,
        run: () => onUseModel(m, "chat"),
      });
    }
    for (const f of localFiles) {
      if (f.category === "image" || f.category === "video") {
        base.push({
          id: `file-${f.path}`,
          group: "直达已就绪模型",
          label: `加载 ${f.name} (${f.category === "image" ? "AI 绘图" : "视频生成"})`,
          keywords: `file ${f.name}`,
          icon: <Sparkles size={15} />,
          run: () => onUseModel(f.name, f.category === "image" ? "image" : "video"),
        });
      }
    }
    return base;
  }, [
    availableModels,
    localFiles,
    ollamaOnline,
    onCopyApiUrl,
    onNavigate,
    onOpenAbout,
    onOpenModelsDir,
    onRefreshSystem,
    onStartOllama,
    onToggleTheme,
    onUseModel,
    theme,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter(
      (c) =>
        c.label.toLowerCase().includes(q) ||
        c.group.toLowerCase().includes(q) ||
        (c.keywords && c.keywords.toLowerCase().includes(q))
    );
  }, [commands, query]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  if (!open) return null;

  const execute = (cmd?: PaletteCommand) => {
    if (!cmd) return;
    onClose();
    cmd.run();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIdx((i) => (filtered.length ? (i + 1) % filtered.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIdx((i) => (filtered.length ? (i - 1 + filtered.length) % filtered.length : 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      execute(filtered[activeIdx]);
    }
  };

  // Group preserving order
  const groups: { name: string; items: { cmd: PaletteCommand; idx: number }[] }[] = [];
  filtered.forEach((cmd, idx) => {
    let g = groups.find((x) => x.name === cmd.group);
    if (!g) {
      g = { name: cmd.group, items: [] };
      groups.push(g);
    }
    g.items.push({ cmd, idx });
  });

  return (
    <div className="overlay" onClick={onClose}>
      <div className="palette" onClick={(e) => e.stopPropagation()} onKeyDown={handleKeyDown}>
        <div className="palette__input">
          <Search size={16} />
          <input
            ref={inputRef}
            placeholder="搜索工作区、本地模型或快捷指令…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <span className="kbd">ESC</span>
        </div>

        <div className="palette__list">
          {filtered.length === 0 ? (
            <div className="empty" style={{ padding: "32px 16px" }}>
              <div className="empty__desc">未找到与 “{query}” 匹配的指令</div>
            </div>
          ) : (
            groups.map((g) => (
              <div key={g.name}>
                <div className="palette__group">{g.name}</div>
                {g.items.map(({ cmd, idx }) => (
                  <div
                    key={cmd.id}
                    className={`palette__item ${idx === activeIdx ? "is-active" : ""}`}
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => execute(cmd)}
                  >
                    {cmd.icon}
                    <span className="ellipsis">{cmd.label}</span>
                    {cmd.shortcut && (
                      <span className="palette__item-hint">
                        {cmd.shortcut.map((k) => (
                          <span key={k} className="kbd">
                            {k}
                          </span>
                        ))}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            ))
          )}
        </div>

        <div className="palette__foot">
          <span>
            <span className="kbd">↑</span>
            <span className="kbd">↓</span> 选择
          </span>
          <span>
            <span className="kbd">↵</span> 执行
          </span>
          <span>
            <span className="kbd">ESC</span> 关闭
          </span>
        </div>
      </div>
    </div>
  );
};
