import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp,
  Check,
  Copy,
  Download,
  Loader2,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  Zap,
} from "lucide-react";
import { api } from "../services/api";
import type { ChatMessage, ChatSession, DownloadTask } from "../types";
import { MarkdownContent } from "./Markdown";
import { SolisLogo } from "./SolisLogo";
import { useToast } from "./Toast";

interface ChatViewProps {
  availableModels: string[];
  defaultModel: string;
  defaultProvider?: string;
  builtinOnline: boolean;
  ollamaOnline: boolean;
  strataOnline?: boolean;
  queuedPrompt?: string;
  onConsumeQueuedPrompt?: () => void;
  onRefreshModels: () => Promise<void>;
  onNavigateModels: () => void;
}

const SUGGESTIONS = [
  {
    title: "编写高性能 Python 异步脚本",
    desc: "带类型注解、并发限流与异常处理示例",
    prompt: "请用 Python asyncio 写一个带并发限制（Semaphore）和超时重试的批量任务处理器，并附带清晰注释。",
  },
  {
    title: "深度梳理复杂技术架构",
    desc: "对比主流方案优劣并给出选型建议",
    prompt: "请对比本地部署大模型时 GGUF (llama.cpp)、Safetensors (vLLM) 与 Apple MLX 的核心差异及适用场景。",
  },
  {
    title: "提炼结构化产品文档与周报",
    desc: "将零散事项转化为清晰专业的汇报框架",
    prompt: "帮我设计一份面向研发团队的高效周报模板，包含核心进展、关键指标、风险阻塞与下周计划。",
  },
  {
    title: "代码审查与性能优化诊断",
    desc: "定位潜在内存泄漏与渲染瓶颈",
    prompt: "在 React + Electron 桌面应用中，有哪些最有效的渲染性能优化与内存占用控制实践？",
  },
];

export const ChatView: React.FC<ChatViewProps> = ({
  availableModels,
  defaultModel,
  defaultProvider,
  builtinOnline,
  ollamaOnline,
  strataOnline = false,
  queuedPrompt,
  onConsumeQueuedPrompt,
  onRefreshModels,
  onNavigateModels,
}) => {
  const { notify } = useToast();
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [paramsOpen, setParamsOpen] = useState(false);
  const [threadQuery, setThreadQuery] = useState("");

  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");

  const [provider, setProvider] = useState("builtin");
  const [model, setModel] = useState(defaultModel || "qwen2.5-1.5b-instruct-q4_k_m.gguf");
  const [temperature, setTemperature] = useState(0.7);
  const [maxTokens, setMaxTokens] = useState(2048);
  const [numCtx, setNumCtx] = useState(8192);
  const [systemPrompt, setSystemPrompt] = useState(
    "你是 FanDuck AI 本地智能助手，运行在用户的个人电脑上。请提供准确、结构清晰、专业精炼的回答。"
  );

  const [streaming, setStreaming] = useState(false);
  const [streamBuffer, setStreamBuffer] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [dlTask, setDlTask] = useState<DownloadTask | null>(null);

  const endRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (defaultModel) setModel(defaultModel);
  }, [defaultModel]);

  useEffect(() => {
    if (defaultProvider) setProvider(defaultProvider);
  }, [defaultProvider]);

  useEffect(() => {
    void api.listChatSessions().then((list) => {
      setSessions(list);
      if (list.length > 0 && !activeId) {
        setActiveId(list[0].id);
      }
    });
    void api.listDownloads().then((list) => {
      const activeLlm = list.find(
        (d) =>
          d.filename.toLowerCase().endsWith(".gguf") &&
          (d.status === "downloading" || d.status === "paused")
      );
      setDlTask(activeLlm || null);
    });
  }, []);

  // Poll inline 1-click GGUF download when active
  useEffect(() => {
    if (!dlTask || dlTask.status !== "downloading") return;
    const timer = setInterval(() => {
      void api.listDownloads().then((list) => {
        const updated = list.find((d) => d.id === dlTask.id) || null;
        setDlTask(updated);
        if (updated && updated.status === "completed") {
          notify("ok", "内置中文大模型下载完成", "软件内置引擎已自动挂载模型，现在可以直接对话！");
          void onRefreshModels().then(() => {
            setProvider("builtin");
            setModel(updated.filename);
          });
        }
      });
    }, 850);
    return () => clearInterval(timer);
  }, [dlTask, notify, onRefreshModels]);

  const handleOneClickDownloadStarterLlm = async () => {
    try {
      const task = await api.startHfDownload(
        "Qwen/Qwen2.5-1.5B-Instruct-GGUF",
        "qwen2.5-1.5b-instruct-q4_k_m.gguf",
        "https://hf-mirror.com"
      );
      setDlTask(task);
      notify(
        "info",
        "正在高速下载内置中文大模型 (1.04 GB)",
        "下载完成后将由软件内置引擎直接加载运行，无需外部服务。"
      );
    } catch (err) {
      notify("err", "启动下载失败", String(err));
    }
  };

  useEffect(() => {
    if (!activeId) {
      setMessages([]);
      return;
    }
    void api.getChatMessages(activeId).then(setMessages);
  }, [activeId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streamBuffer]);

  const syncTextareaHeight = () => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(220, el.scrollHeight)}px`;
  };

  useEffect(() => {
    syncTextareaHeight();
  }, [input]);

  const handleSend = useCallback(
    async (overrideText?: string, forceNewSession?: boolean) => {
      const text = (overrideText ?? input).trim();
      if (!text || streaming) return;

      let sid = forceNewSession ? null : activeId;
      if (!sid) {
        const created = await api.createChatSession(text.slice(0, 24), model, provider);
        setSessions((prev) => [created, ...prev]);
        sid = created.id;
        setActiveId(sid);
        if (forceNewSession) setMessages([]);
      }

      const tempUserMsg: ChatMessage = {
        id: `tmp-${Date.now()}`,
        session_id: sid,
        role: "user",
        content: text,
        created_at: Date.now() / 1000,
      };
      setMessages((prev) => [...prev, tempUserMsg]);
      if (!overrideText) setInput("");
      setStreaming(true);
      setStreamBuffer("");

      try {
        await api.streamChat(
          {
            session_id: sid,
            content: text,
            model,
            provider,
            system_prompt: systemPrompt,
            temperature,
            max_tokens: maxTokens,
            num_ctx: numCtx,
          },
          (delta) => setStreamBuffer((prev) => prev + delta)
        );
        const updated = await api.getChatMessages(sid);
        setMessages(updated);
      } catch (err) {
        notify("err", "生成回复时出错", String(err));
      } finally {
        setStreaming(false);
        setStreamBuffer("");
      }
    },
    [activeId, input, maxTokens, model, notify, numCtx, provider, streaming, systemPrompt, temperature]
  );

  useEffect(() => {
    if (queuedPrompt && !streaming) {
      const p = queuedPrompt;
      onConsumeQueuedPrompt?.();
      void handleSend(p, true);
    }
  }, [queuedPrompt, streaming, onConsumeQueuedPrompt, handleSend]);

  const handleNewSession = async () => {
    const created = await api.createChatSession("新对话", model, provider);
    setSessions((prev) => [created, ...prev]);
    setActiveId(created.id);
    setMessages([]);
    textareaRef.current?.focus();
  };

  const handleDeleteSession = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    await api.deleteChatSession(id);
    const next = sessions.filter((s) => s.id !== id);
    setSessions(next);
    if (activeId === id) {
      setActiveId(next[0]?.id || null);
    }
  };

  const handleCopy = (id: string, content: string) => {
    void navigator.clipboard.writeText(content);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const handleRegenerate = () => {
    const lastUser = [...messages].reverse().find((m) => m.role === "user");
    if (lastUser && !streaming) {
      void handleSend(lastUser.content);
    }
  };

  const modelChoices = useMemo(
    () =>
      availableModels.length > 0
        ? Array.from(new Set([...availableModels, model])).filter((m) => availableModels.includes(m))
        : ["qwen2.5-1.5b-instruct-q4_k_m.gguf"],
    [availableModels, model]
  );

  useEffect(() => {
    if (availableModels.length > 0 && !availableModels.includes(model)) {
      setModel(availableModels[0]);
    }
  }, [availableModels, model]);

  const filteredSessions = useMemo(() => {
    const q = threadQuery.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter((s) => s.title.toLowerCase().includes(q));
  }, [sessions, threadQuery]);

  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const todayTs = todayStart.getTime() / 1000;
  const todaySessions = filteredSessions.filter((s) => s.updated_at >= todayTs);
  const olderSessions = filteredSessions.filter((s) => s.updated_at < todayTs);

  const activeSession = sessions.find((s) => s.id === activeId);

  return (
    <div className="page">
      <div className="chat">
        {/* Left Thread Drawer */}
        {drawerOpen && (
          <aside className="threads">
            <div className="threads__head">
              <span className="h3">对话记录</span>
              <button className="btn btn--sm" onClick={() => void handleNewSession()}>
                <Plus size={13.5} />
                <span>新建</span>
              </button>
            </div>

            <div className="threads__search">
              <div className="input-icon">
                <Search size={13.5} />
                <input
                  className="input"
                  style={{ height: 30, fontSize: 12.5 }}
                  placeholder="搜索历史会话…"
                  value={threadQuery}
                  onChange={(e) => setThreadQuery(e.target.value)}
                />
              </div>
            </div>

            <div className="threads__list">
              {filteredSessions.length === 0 ? (
                <div className="empty" style={{ padding: "36px 12px" }}>
                  <MessageSquare size={18} />
                  <div className="t-12 fg-3" style={{ marginTop: 6 }}>
                    暂无对话记录
                  </div>
                </div>
              ) : (
                <>
                  {todaySessions.length > 0 && (
                    <>
                      <div className="threads__group">今天</div>
                      {todaySessions.map((s) => (
                        <div
                          key={s.id}
                          className={`thread ${activeId === s.id ? "is-active" : ""}`}
                          onClick={() => setActiveId(s.id)}
                        >
                          <span className="thread__title">{s.title}</span>
                          <button
                            className="btn btn--ghost btn--xs btn--icon thread__del btn--danger"
                            onClick={(e) => void handleDeleteSession(s.id, e)}
                            title="删除会话"
                          >
                            <Trash2 size={12.5} />
                          </button>
                        </div>
                      ))}
                    </>
                  )}

                  {olderSessions.length > 0 && (
                    <>
                      <div className="threads__group">更早</div>
                      {olderSessions.map((s) => (
                        <div
                          key={s.id}
                          className={`thread ${activeId === s.id ? "is-active" : ""}`}
                          onClick={() => setActiveId(s.id)}
                        >
                          <span className="thread__title">{s.title}</span>
                          <button
                            className="btn btn--ghost btn--xs btn--icon thread__del btn--danger"
                            onClick={(e) => void handleDeleteSession(s.id, e)}
                            title="删除会话"
                          >
                            <Trash2 size={12.5} />
                          </button>
                        </div>
                      ))}
                    </>
                  )}
                </>
              )}
            </div>
          </aside>
        )}

        {/* Right Conversation Area */}
        <div className="conv">
          <header className="page-header" style={{ position: "relative" }}>
            <div className="page-header__lead">
              <button
                className="btn btn--ghost btn--sm btn--icon"
                onClick={() => setDrawerOpen((v) => !v)}
                title={drawerOpen ? "收起会话列表" : "展开会话列表"}
              >
                {drawerOpen ? <PanelLeftClose size={15} /> : <PanelLeftOpen size={15} />}
              </button>
              <span className="page-header__title ellipsis">
                {activeSession ? activeSession.title : "新本地对话"}
              </span>
              {builtinOnline || ollamaOnline ? (
                <span className="tag tag--ok">
                  <span className="dot dot--ok dot--pulse" /> 内置推理引擎已集成
                </span>
              ) : null}
              {availableModels.length > 0 && <span className="tag tag--mono">{model}</span>}
            </div>

            <div className="page-header__actions">
              <button
                className={`btn btn--sm ${paramsOpen ? "btn--primary" : ""}`}
                onClick={() => setParamsOpen((v) => !v)}
              >
                <SlidersHorizontal size={13} />
                <span>推理参数</span>
              </button>
              <button className="btn btn--sm" onClick={onNavigateModels}>
                <Download size={13} />
                <span>更多模型</span>
              </button>
            </div>

            {paramsOpen && (
              <div className="popover" style={{ top: 52, right: 20, width: 340 }}>
                <div className="stack stack--12">
                  <div className="row row--between">
                    <span className="h3">会话推理参数</span>
                    <button className="btn btn--ghost btn--xs" onClick={() => setParamsOpen(false)}>
                      关闭
                    </button>
                  </div>

                  <div className="field">
                    <div className="field__label">
                      <span>采样温度 (Temperature)</span>
                      <span className="field__value">{temperature.toFixed(1)}</span>
                    </div>
                    <input
                      type="range"
                      className="range"
                      min="0"
                      max="1.5"
                      step="0.1"
                      style={{ ["--pct" as string]: `${(temperature / 1.5) * 100}%` }}
                      value={temperature}
                      onChange={(e) => setTemperature(parseFloat(e.target.value))}
                    />
                  </div>

                  <div className="field">
                    <div className="field__label">
                      <span>单次最大生成长度 (Max Tokens)</span>
                      <span className="field__value">{maxTokens}</span>
                    </div>
                    <input
                      type="range"
                      className="range"
                      min="256"
                      max="8192"
                      step="256"
                      style={{ ["--pct" as string]: `${((maxTokens - 256) / (8192 - 256)) * 100}%` }}
                      value={maxTokens}
                      onChange={(e) => setMaxTokens(Number(e.target.value))}
                    />
                  </div>

                  <div className="field">
                    <div className="field__label">
                      <span>系统提示词 (System Prompt)</span>
                    </div>
                    <textarea
                      className="textarea"
                      rows={3}
                      value={systemPrompt}
                      onChange={(e) => setSystemPrompt(e.target.value)}
                    />
                  </div>
                </div>
              </div>
            )}
          </header>

          <div className="conv__stream">
            <div className="conv__inner">
              {/* 1-Click Starter Model Installer Banner when 0 LLM models exist on disk */}
              {availableModels.length === 0 && (
                <div className="banner banner--warn">
                  <div className="icon-tile icon-tile--amber">
                    <Zap size={16} />
                  </div>
                  <div className="grow">
                    <div className="banner__title">
                      {dlTask && dlTask.status === "downloading"
                        ? `正在下载内置中文模型 Qwen2.5-1.5B (${dlTask.progress}%${
                            dlTask.speed_mbps > 0 ? ` · ${dlTask.speed_mbps} MB/s` : ""
                          })`
                        : "软件内置推理引擎已就绪（无需运行外部服务），请先一键下载首个中文模型"}
                    </div>
                    {dlTask && dlTask.status === "downloading" ? (
                      <div className="progress" style={{ marginTop: 8 }}>
                        <div className="progress__bar" style={{ width: `${dlTask.progress}%` }} />
                      </div>
                    ) : (
                      <div className="banner__desc">
                        点击右侧一键下载 1.04 GB 轻量中文模型 Qwen2.5-1.5B（国内镜像高速直连），下载完由软件内置
                        llama.cpp Vulkan/CPU 引擎自动加载，打开软件即可直接离线聊天！
                      </div>
                    )}
                  </div>
                  {(!dlTask || dlTask.status !== "downloading") && (
                    <button
                      className="btn btn--primary btn--sm"
                      onClick={() => void handleOneClickDownloadStarterLlm()}
                    >
                      <Download size={13.5} />
                      <span>一键下载中文模型 (1.04 GB)</span>
                    </button>
                  )}
                </div>
              )}

              {messages.length === 0 && !streaming && !streamBuffer ? (
                <div className="welcome">
                  <SolisLogo size={44} />
                  <div className="welcome__title">内置智核推理，开箱即用</div>
                  <div className="t-12 fg-3" style={{ maxWidth: 440 }}>
                    软件已深度集成原生 C++ Vulkan / CPU 推理服务与后台自动唤醒机制，无需单独启动外部终端。
                  </div>

                  <div className="suggest-grid">
                    {SUGGESTIONS.map((item) => (
                      <button
                        key={item.title}
                        className="suggest"
                        onClick={() => void handleSend(item.prompt)}
                      >
                        <span className="suggest__title">{item.title}</span>
                        <span className="suggest__desc">{item.desc}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <>
                  {messages.map((m, idx) =>
                    m.role === "user" ? (
                      <div key={m.id} className="msg msg--user">
                        <div className="msg__bubble">{m.content}</div>
                      </div>
                    ) : (
                      <div key={m.id} className="msg">
                        <div className="msg__avatar">
                          <SolisLogo size={26} />
                        </div>
                        <div className="msg__body">
                          <div className="msg__meta">
                            <span>FanDuck AI</span>
                            <span>·</span>
                            <span className="mono">{model}</span>
                          </div>
                          <MarkdownContent content={m.content} />
                          <div className="msg__actions">
                            <button
                              className="btn btn--ghost btn--xs"
                              onClick={() => handleCopy(m.id, m.content)}
                            >
                              {copiedId === m.id ? (
                                <Check size={12} color="var(--ok)" />
                              ) : (
                                <Copy size={12} />
                              )}
                              <span>{copiedId === m.id ? "已复制" : "复制"}</span>
                            </button>
                            {idx === messages.length - 1 && (
                              <button className="btn btn--ghost btn--xs" onClick={handleRegenerate}>
                                <RotateCcw size={12} />
                                <span>重新生成</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    )
                  )}

                  {streaming && (
                    <div className="msg">
                      <div className="msg__avatar">
                        <SolisLogo size={26} />
                      </div>
                      <div className="msg__body">
                        <div className="msg__meta">
                          <span>FanDuck AI</span>
                          <span>·</span>
                          <span className="mono">{model}</span>
                        </div>
                        {streamBuffer ? (
                          <MarkdownContent content={streamBuffer} streaming />
                        ) : (
                          <div className="typing">
                            <span />
                            <span />
                            <span />
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </>
              )}
              <div ref={endRef} />
            </div>
          </div>

          {/* Floating Bottom Composer */}
          <div className="composer-wrap">
            <div className="composer">
              <textarea
                ref={textareaRef}
                rows={1}
                placeholder="输入问题或指令（Enter 发送，Shift + Enter 换行）…"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void handleSend();
                  }
                }}
              />
              <div className="composer__bar">
                <div className="composer__tools">
                  <select
                    className="pill"
                    value={provider}
                    onChange={(e) => setProvider(e.target.value)}
                    title="切换本地推理引擎"
                  >
                    <option value="builtin">内置智核引擎 (免安装直跑)</option>
                    <option value="strata">
                      Strata 混合卸载引擎 ({strataOnline ? "在线 · MoE加速" : "超大MoE模型推荐"})
                    </option>
                    <option value="ollama">Ollama 引擎 (自动唤醒)</option>
                    <option value="openai_compat">外部 OpenAI 兼容端点</option>
                  </select>

                  <select
                    className="pill"
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    title="选择已安装模型"
                  >
                    {modelChoices.map((m) => (
                      <option key={m} value={m}>
                        {availableModels.length > 0 ? m : `待下载: ${m}`}
                      </option>
                    ))}
                  </select>

                  <select
                    className="pill"
                    value={numCtx}
                    onChange={(e) => setNumCtx(Number(e.target.value))}
                    title="上下文窗口大小"
                  >
                    <option value={4096}>4K 上下文</option>
                    <option value={8192}>8K 上下文</option>
                    <option value={16384}>16K 上下文</option>
                    <option value={32768}>32K 上下文</option>
                  </select>
                </div>

                <button
                  className="send-btn"
                  disabled={streaming || !input.trim()}
                  onClick={() => void handleSend()}
                  title="发送 (Enter)"
                >
                  <ArrowUp size={16} />
                </button>
              </div>
            </div>
            <div className="composer__hint">
              已内置 llama.cpp Vulkan/CPU 原生引擎 · 打开软件即用，无需外部终端
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
