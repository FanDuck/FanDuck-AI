import React, { useState } from "react";
import {
  Activity,
  ArrowRight,
  ArrowUp,
  Bot,
  Box,
  Check,
  Command,
  Copy,
  Cpu,
  Film,
  HardDrive,
  Image as ImageIcon,
  Loader2,
  MessageSquare,
  Power,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Zap,
} from "lucide-react";
import type { NavTab, SystemInfoResponse } from "../types";
import { useToast } from "./Toast";

interface DashboardViewProps {
  systemInfo: SystemInfoResponse | null;
  availableModelsCount: number;
  onStartOllama: () => Promise<void>;
  onRefreshSystem: () => Promise<void>;
  onNavigate: (tab: NavTab) => void;
  onQuickDispatch: (mode: "chat" | "image" | "agent", text: string) => void;
  onOpenPalette: () => void;
}

function getGreeting(): string {
  const h = new Date().getHours();
  if (h < 6) return "夜深了";
  if (h < 12) return "早上好";
  if (h < 18) return "下午好";
  return "晚上好";
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  systemInfo,
  availableModelsCount,
  onStartOllama,
  onRefreshSystem,
  onNavigate,
  onQuickDispatch,
  onOpenPalette,
}) => {
  const { notify } = useToast();
  const [quickMode, setQuickMode] = useState<"chat" | "image" | "agent">("chat");
  const [quickText, setQuickText] = useState("");
  const [starting, setStarting] = useState(false);
  const [copied, setCopied] = useState(false);

  const hw = systemInfo?.hardware;
  const tier = hw?.tier;
  const engines = systemInfo?.engines;

  const step1Done = Boolean(engines?.llamacpp?.online || engines?.ollama.online);
  const step2Done = availableModelsCount > 0;

  const handleStart = async () => {
    setStarting(true);
    try {
      await onStartOllama();
    } finally {
      setStarting(false);
    }
  };

  const handleCopyApi = () => {
    void navigator.clipboard.writeText("http://127.0.0.1:18421/v1");
    setCopied(true);
    notify("ok", "已复制 OpenAI 兼容 API 地址", "http://127.0.0.1:18421/v1");
    setTimeout(() => setCopied(false), 1800);
  };

  const handleQuickSubmit = () => {
    if (!quickText.trim()) return;
    onQuickDispatch(quickMode, quickText);
    setQuickText("");
  };

  const primaryGpu = hw?.gpus?.[0];
  const vramPct =
    primaryGpu && primaryGpu.vram_total_mb > 0
      ? Math.min(100, Math.round((primaryGpu.vram_used_mb / primaryGpu.vram_total_mb) * 100))
      : 0;
  const diskUsedPct =
    hw && hw.disk_total_gb > 0
      ? Math.min(100, Math.round(((hw.disk_total_gb - hw.disk_free_gb) / hw.disk_total_gb) * 100))
      : 0;

  return (
    <div className="page">
      <header className="page-header">
        <div className="page-header__lead">
          <span className="page-header__title">工作台概览</span>
          <span className="page-header__sep" />
          <span className="page-header__desc">
            {tier ? tier.tier_name : "正在检测本地硬件与推理环境…"}
          </span>
        </div>
        <div className="page-header__actions">
          <button className="btn btn--sm" onClick={onOpenPalette}>
            <Command size={13} />
            <span>命令面板</span>
            <span className="kbd">Ctrl K</span>
          </button>
          <button className="btn btn--sm" onClick={() => void onRefreshSystem()}>
            <RefreshCw size={13} />
            <span>重新体检</span>
          </button>
        </div>
      </header>

      <div className="page-body">
        <div className="container">
          {/* Hero & Omnibox Quick Dispatcher */}
          <section className="hero">
            <div className="hero__eyebrow">
              <span className="tag tag--brand">
                <ShieldCheck size={11.5} /> 100% 本地离线运行 · 零云端上传
              </span>
              {hw && (
                <span className="t-12 fg-3">
                  {hw.os} · {hw.recommended_backend.toUpperCase()} 加速通道
                </span>
              )}
            </div>

            <h1 className="display" style={{ marginTop: 6 }}>
              {getGreeting()}，今天想在本地创造什么？
            </h1>

            <div className="quick">
              <div className="seg">
                <button
                  className={`seg__item ${quickMode === "chat" ? "is-active" : ""}`}
                  onClick={() => setQuickMode("chat")}
                >
                  <MessageSquare size={13} /> 对话
                </button>
                <button
                  className={`seg__item ${quickMode === "image" ? "is-active" : ""}`}
                  onClick={() => setQuickMode("image")}
                >
                  <ImageIcon size={13} /> 绘图
                </button>
                <button
                  className={`seg__item ${quickMode === "agent" ? "is-active" : ""}`}
                  onClick={() => setQuickMode("agent")}
                >
                  <Bot size={13} /> Agent
                </button>
              </div>

              <input
                placeholder={
                  quickMode === "chat"
                    ? "直接输入问题开始本地大模型对话…"
                    : quickMode === "image"
                    ? "输入画面描述词，回车直达绘图工坊…"
                    : "输入任务目标，让本地 Agent 在沙盒内自动执行…"
                }
                value={quickText}
                onChange={(e) => setQuickText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleQuickSubmit();
                  }
                }}
              />

              <button
                className="send-btn"
                disabled={!quickText.trim()}
                onClick={handleQuickSubmit}
                title="立即执行"
              >
                <ArrowUp size={16} />
              </button>
            </div>

            <div className="chips">
              <button
                className="chip"
                onClick={() =>
                  onQuickDispatch("chat", "请用 Python 写一个异步文件批处理脚本，并解释关键并发设计。")
                }
              >
                <Sparkles size={12.5} /> Python 异步并发示例
              </button>
              <button
                className="chip"
                onClick={() =>
                  onQuickDispatch(
                    "image",
                    "Futuristic glass observatory floating above emerald clouds at dusk, volumetric light, 8k cinematic"
                  )
                }
              >
                <ImageIcon size={12.5} /> 云端玻璃观星台画面
              </button>
              <button
                className="chip"
                onClick={() =>
                  onQuickDispatch("agent", "扫描当前绑定工作区的目录文件结构，并汇总本机硬件算力情况。")
                }
              >
                <Bot size={12.5} /> 扫描工作区与算力报告
              </button>
            </div>
          </section>

          {/* 3-Step Onboarding Stepper */}
          <section>
            <div className="section-head">
              <div>
                <div className="section-head__title">快速就绪向导</div>
                <div className="section-head__desc">零命令行配置，三步完成本地 AI 环境闭环</div>
              </div>
              <span className="tag tag--ok num">
                已完成 {(step1Done ? 1 : 0) + (step2Done ? 1 : 0)} / 3 步
              </span>
            </div>

            <div className="card">
              <div className="steps">
                <div className={`step ${step1Done ? "is-done" : "is-current"}`}>
                  <div className="step__num">{step1Done ? <Check size={13} /> : "1"}</div>
                  <div className="grow">
                    <div className="step__title">内置推理引擎自检</div>
                    <div className="step__desc">
                      {step1Done
                        ? "软件已内置 llama.cpp 与 sd.cpp 双 Vulkan/CPU 引擎（并自动唤醒本地 Ollama），打开软件即用。"
                        : "正在初始化内置推理服务…"}
                    </div>
                    {step1Done ? (
                      <span className="tag tag--ok">
                        <span className="dot dot--ok" /> 内置引擎已集成就绪
                      </span>
                    ) : (
                      <button
                        className="btn btn--primary btn--sm"
                        disabled={starting}
                        onClick={() => void handleStart()}
                      >
                        {starting ? <Loader2 size={13} className="spin" /> : <Power size={13} />}
                        唤醒引擎
                      </button>
                    )}
                  </div>
                </div>

                <div className={`step ${step2Done ? "is-done" : step1Done ? "is-current" : ""}`}>
                  <div className="step__num">{step2Done ? <Check size={13} /> : "2"}</div>
                  <div className="grow">
                    <div className="step__title">获取或导入开源模型</div>
                    <div className="step__desc">
                      {step2Done
                        ? `本地模型库已就绪 ${availableModelsCount} 个模型权重，可随时切换。`
                        : "支持自定义存储盘符（防 C 盘占用），一键拉取 Qwen2.5 / DeepSeek-R1。"}
                    </div>
                    <button
                      className={`btn btn--sm ${!step2Done && step1Done ? "btn--primary" : ""}`}
                      onClick={() => onNavigate("models")}
                    >
                      <span>{step2Done ? "管理模型库" : "前往一键拉取"}</span>
                      <ArrowRight size={13} />
                    </button>
                  </div>
                </div>

                <div className={`step ${step1Done && step2Done ? "is-current" : ""}`}>
                  <div className="step__num">3</div>
                  <div className="grow">
                    <div className="step__title">开启全模态离线工作流</div>
                    <div className="step__desc">
                      在对话、绘图工坊、视频渲染与沙盒 Agent 之间无缝切换创作。
                    </div>
                    <button className="btn btn--sm" onClick={() => onNavigate("chat")}>
                      <span>进入对话工作区</span>
                      <ArrowRight size={13} />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* 4 Core Studio Workspaces */}
          <section>
            <div className="section-head">
              <div>
                <div className="section-head__title">全模态创作工作区</div>
                <div className="section-head__desc">四大本地引擎统一编排，点击卡片直达对应工作台</div>
              </div>
            </div>

            <div className="grid grid--4">
              <div className="card card--interactive module" onClick={() => onNavigate("chat")}>
                <div className="row row--between">
                  <div className="icon-tile icon-tile--lg icon-tile--brand">
                    <MessageSquare size={18} />
                  </div>
                  <span className={`tag ${engines?.ollama.online ? "tag--ok" : "tag--warn"}`}>
                    {engines?.ollama.online ? "引擎在线" : "演示就绪"}
                  </span>
                </div>
                <div>
                  <div className="module__title">本地大语言模型</div>
                  <div className="module__desc">
                    支持 DeepSeek-R1 思考链折叠、代码高亮复制与 32K 长上下文推理。
                  </div>
                </div>
                <div className="module__foot">
                  <span>Ctrl + 2</span>
                  <ArrowRight size={14} className="module__arrow" />
                </div>
              </div>

              <div className="card card--interactive module" onClick={() => onNavigate("image")}>
                <div className="row row--between">
                  <div className="icon-tile icon-tile--lg icon-tile--cyan">
                    <ImageIcon size={18} />
                  </div>
                  <span className={`tag ${engines?.comfyui.online ? "tag--ok" : ""}`}>
                    {engines?.comfyui.online ? "ComfyUI" : "内置渲染"}
                  </span>
                </div>
                <div>
                  <div className="module__title">AI 绘图工坊</div>
                  <div className="module__desc">
                    专业双栏画布工作台，支持文生图、参考图重绘、2x 高清放大与灯箱预览。
                  </div>
                </div>
                <div className="module__foot">
                  <span>Ctrl + 3</span>
                  <ArrowRight size={14} className="module__arrow" />
                </div>
              </div>

              <div className="card card--interactive module" onClick={() => onNavigate("video")}>
                <div className="row row--between">
                  <div className="icon-tile icon-tile--lg icon-tile--amber">
                    <Film size={18} />
                  </div>
                  <span className="tag">T2V · I2V</span>
                </div>
                <div>
                  <div className="module__title">AI 视频生成</div>
                  <div className="module__desc">
                    支持文本生成视频与首帧关键帧动态运镜，异步队列实时追踪渲染进度。
                  </div>
                </div>
                <div className="module__foot">
                  <span>Ctrl + 4</span>
                  <ArrowRight size={14} className="module__arrow" />
                </div>
              </div>

              <div className="card card--interactive module" onClick={() => onNavigate("agent")}>
                <div className="row row--between">
                  <div className="icon-tile icon-tile--lg icon-tile--violet">
                    <Bot size={18} />
                  </div>
                  <span className="tag tag--ok">沙盒隔离</span>
                </div>
                <div>
                  <div className="module__title">本地自主 Agent</div>
                  <div className="module__desc">
                    绑定本地项目目录，可视化展示每一步工具调用、文件读写与推理决策轨迹。
                  </div>
                </div>
                <div className="module__foot">
                  <span>Ctrl + 5</span>
                  <ArrowRight size={14} className="module__arrow" />
                </div>
              </div>
            </div>
          </section>

          {/* Hardware Telemetry & Smart Tiering */}
          <section>
            <div className="section-head">
              <div>
                <div className="section-head__title">硬件实时遥测与智能分层</div>
                <div className="section-head__desc">
                  {tier ? tier.offload_strategy : "正在采集显卡、系统内存与磁盘信息…"}
                </div>
              </div>
              {tier && <span className="tag tag--brand">推荐量化 {tier.recommended_quant}</span>}
            </div>

            {hw ? (
              <div className="grid grid--4">
                <div className="card stat">
                  <div className="stat__label">
                    <Zap size={14} color="var(--brand-fg)" />
                    <span>GPU / 计算加速</span>
                  </div>
                  <div className="stat__value ellipsis" title={primaryGpu?.name || "CPU 模式"}>
                    {primaryGpu ? (
                      <>
                        {Math.round(primaryGpu.vram_total_mb / 1024)}
                        <small>GB VRAM</small>
                      </>
                    ) : (
                      <>
                        {hw.cpu_cores_logical}
                        <small>逻辑核心</small>
                      </>
                    )}
                  </div>
                  <div>
                    <div className="progress">
                      <div
                        className="progress__bar"
                        style={{ width: `${primaryGpu ? vramPct : Math.min(100, hw.cpu_percent)}%` }}
                      />
                    </div>
                    <div className="stat__sub">
                      <span className="ellipsis">
                        {primaryGpu ? primaryGpu.name : `${hw.arch.toUpperCase()} CPU`}
                      </span>
                      <span className="num">
                        {primaryGpu ? `${vramPct}%` : `${Math.round(hw.cpu_percent)}%`}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="card stat">
                  <div className="stat__label">
                    <Cpu size={14} color="var(--cyan)" />
                    <span>系统内存 (RAM)</span>
                  </div>
                  <div className="stat__value">
                    {hw.ram_used_gb}
                    <small>/ {hw.ram_total_gb} GB</small>
                  </div>
                  <div>
                    <div className={`progress ${hw.ram_percent > 85 ? "progress--warn" : ""}`}>
                      <div className="progress__bar" style={{ width: `${hw.ram_percent}%` }} />
                    </div>
                    <div className="stat__sub">
                      <span>显存溢出自动分层承载</span>
                      <span className="num">{hw.ram_percent}%</span>
                    </div>
                  </div>
                </div>

                <div className="card stat">
                  <div className="stat__label">
                    <HardDrive size={14} color="var(--info)" />
                    <span>磁盘存储空间</span>
                  </div>
                  <div className="stat__value">
                    {hw.disk_free_gb}
                    <small>GB 可用</small>
                  </div>
                  <div>
                    <div className="progress">
                      <div className="progress__bar" style={{ width: `${diskUsedPct}%` }} />
                    </div>
                    <div className="stat__sub">
                      <span>总容量 {hw.disk_total_gb} GB</span>
                      <span className="num">{diskUsedPct}% 已用</span>
                    </div>
                  </div>
                </div>

                <div className="card stat">
                  <div className="stat__label">
                    <Activity size={14} color="var(--amber)" />
                    <span>最佳模型承载量级</span>
                  </div>
                  <div className="stat__value">
                    {tier?.max_params || "7B"}
                    <small>参数规模</small>
                  </div>
                  <div>
                    <div className="progress">
                      <div
                        className="progress__bar"
                        style={{ width: tier?.tier_level === "ultra" ? "96%" : tier?.tier_level === "high" ? "76%" : tier?.tier_level === "medium" ? "58%" : "36%" }}
                      />
                    </div>
                    <div className="stat__sub">
                      <span>绘图 {tier?.can_run_image ? "支持" : "轻量"}</span>
                      <span>视频 {tier?.can_run_video ? "支持" : "轻量"}</span>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid grid--4">
                {[1, 2, 3, 4].map((n) => (
                  <div key={n} className="card stat">
                    <div className="skeleton" style={{ height: 14, width: "55%" }} />
                    <div className="skeleton" style={{ height: 26, width: "40%" }} />
                    <div className="skeleton" style={{ height: 6, width: "100%" }} />
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Local OpenAI Compatible Server Footer Card */}
          <div className="card card--pad row row--between row--wrap">
            <div className="row row--gap-12">
              <div className="icon-tile icon-tile--brand">
                <Box size={16} />
              </div>
              <div>
                <div className="h3">内置 OpenAI 兼容本地 API 服务已就绪</div>
                <div className="t-12 fg-3" style={{ marginTop: 2 }}>
                  可将本地模型直接挂载至 Cursor、Continue、Dify 或自定义脚本：
                  <code className="mono fg-brand" style={{ marginLeft: 6 }}>
                    http://127.0.0.1:18421/v1
                  </code>
                </div>
              </div>
            </div>

            <div className="row">
              <button className="btn btn--sm" onClick={handleCopyApi}>
                {copied ? <Check size={13} color="var(--ok)" /> : <Copy size={13} />}
                <span>{copied ? "已复制端点" : "复制 API 地址"}</span>
              </button>
              <button className="btn btn--primary btn--sm" onClick={() => onNavigate("models")}>
                <span>模型中心</span>
                <ArrowRight size={13} />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
