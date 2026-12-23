import React, { useCallback, useEffect, useState } from "react";
import {
  ArrowRight,
  Box,
  Download,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Loader2,
  LogOut,
  Minimize2,
  Monitor,
  Pause,
  Pin,
  Play,
  Power,
  RefreshCw,
  Save,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { api } from "../services/api";
import type {
  DesktopPrefs,
  DownloadTask,
  HfSearchItem,
  LocalModelFile,
  ModelsListResponse,
  NavTab,
  SystemInfoResponse,
} from "../types";
import { useToast } from "./Toast";

interface ModelsViewProps {
  systemInfo: SystemInfoResponse | null;
  onStartOllama: () => Promise<void>;
  onRefreshSystem: () => Promise<void>;
  onUseModel: (modelName: string, targetTab: NavTab, provider?: string) => void;
}

type HubTab = "local" | "catalog" | "search" | "downloads" | "settings";

function formatBytes(bytes: number): string {
  if (!bytes) return "0 MB";
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

export const ModelsView: React.FC<ModelsViewProps> = ({
  systemInfo,
  onStartOllama,
  onRefreshSystem,
  onUseModel,
}) => {
  const { notify } = useToast();
  const [subTab, setSubTab] = useState<HubTab>("local");
  const [modelsData, setModelsData] = useState<ModelsListResponse | null>(null);
  const [downloads, setDownloads] = useState<DownloadTask[]>([]);
  const [mirror, setMirror] = useState("https://hf-mirror.com");

  const [categoryFilter, setCategoryFilter] = useState<"all" | "llm" | "image" | "video">("all");
  const [hfQuery, setHfQuery] = useState("Qwen2.5 GGUF");
  const [hfResults, setHfResults] = useState<HfSearchItem[]>([]);
  const [searching, setSearching] = useState(false);

  const [pullName, setPullName] = useState("");
  const [startingOllama, setStartingOllama] = useState(false);
  const [startingStrata, setStartingStrata] = useState(false);
  const [registeringPath] = useState<string | null>(null);
  const [settingsForm, setSettingsForm] = useState<Record<string, string>>({});
  const [desktopPrefs, setDesktopPrefs] = useState<DesktopPrefs | null>(null);

  useEffect(() => {
    const bridge = window.openlocElectron;
    if (!bridge?.getDesktopPrefs) return;
    void bridge.getDesktopPrefs().then(setDesktopPrefs).catch(() => undefined);
    const unsubscribe = bridge.onDesktopPrefsChanged?.((next) => setDesktopPrefs(next));
    return () => unsubscribe?.();
  }, []);

  const handleToggleDesktopPref = async (key: "closeToTray" | "autoLaunch" | "alwaysOnTop") => {
    const bridge = window.openlocElectron;
    if (!bridge?.updateDesktopPrefs || !desktopPrefs) return;
    const next = await bridge.updateDesktopPrefs({ [key]: !desktopPrefs[key] });
    setDesktopPrefs(next);
    notify("ok", "桌面端设置已生效");
  };

  const loadAll = useCallback(async () => {
    const [mData, dData] = await Promise.all([api.listModels(), api.listDownloads()]);
    setModelsData(mData);
    setDownloads(dData);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (systemInfo?.settings) {
      setSettingsForm(systemInfo.settings);
    }
  }, [systemInfo]);

  // Poll active downloads automatically
  useEffect(() => {
    const hasActive = downloads.some((d) => d.status === "downloading");
    if (!hasActive) return;
    const timer = setInterval(() => {
      void api.listDownloads().then((list) => {
        setDownloads(list);
        if (!list.some((d) => d.status === "downloading")) {
          void api.listModels().then(setModelsData);
          void onRefreshSystem();
        }
      });
    }, 800);
    return () => clearInterval(timer);
  }, [downloads, onRefreshSystem]);

  const handleTriggerStartOllama = async () => {
    setStartingOllama(true);
    try {
      await onStartOllama();
      await loadAll();
    } finally {
      setStartingOllama(false);
    }
  };

  const handleStartOllamaPull = async (nameToPull: string) => {
    const target = nameToPull.trim();
    if (!target) return;
    if (!modelsData?.ollama_online) {
      await handleTriggerStartOllama();
    }
    try {
      const task = await api.startOllamaDownload(target);
      setDownloads((prev) => [task, ...prev]);
      setPullName("");
      notify("info", `已开始拉取 ${target}`, "可在顶部进度条或「下载任务」页查看实时进度。");
    } catch (err) {
      notify("err", "启动拉取失败", String(err));
    }
  };

  const handleStartHfDownload = async (repoId: string, filename: string) => {
    try {
      const task = await api.startHfDownload(repoId, filename, mirror);
      setDownloads((prev) => [task, ...prev]);
      notify("info", "已加入高速下载队列", `${repoId} / ${filename}`);
    } catch (err) {
      notify("err", "创建下载任务失败", String(err));
    }
  };

  const handleDownloadOllamaInstaller = async () => {
    let saveDir: string | undefined;
    if (window.openlocElectron) {
      const picked = await window.openlocElectron.selectDirectory();
      if (picked) saveDir = picked;
    }
    const task = await api.downloadOllamaInstaller(saveDir, true);
    setDownloads((prev) => [task, ...prev]);
    setSubTab("downloads");
    notify("info", "正在下载 Ollama 官方安装程序", "下载完成后将自动启动安装向导。");
  };

  const handleStartStrata = async () => {
    setStartingStrata(true);
    try {
      const res = await api.startStrata();
      if (res.status === "started" || res.status === "already_running") {
        notify("ok", "Strata 高性能 MoE 引擎已在线", "现在可在大模型对话中选择 Strata 引擎。");
      } else if (!res.installed) {
        await handleDownloadStrataInstaller();
      } else {
        notify("info", "正在唤醒 Strata 服务", res.message || "请稍候自动连接。");
      }
      await Promise.all([onRefreshSystem(), loadAll()]);
    } catch (err) {
      notify("err", "唤醒 Strata 失败", String(err));
    } finally {
      setStartingStrata(false);
    }
  };

  const handleDownloadStrataInstaller = async () => {
    let saveDir: string | undefined;
    if (window.openlocElectron) {
      const picked = await window.openlocElectron.selectDirectory();
      if (picked) saveDir = picked;
    }
    const task = await api.downloadStrataInstaller(saveDir, true);
    setDownloads((prev) => [task, ...prev]);
    setSubTab("downloads");
    notify("info", "正在高速下载 Strata 官方安装程序", "下载完成后将自动启动 Strata 安装向导。");
  };

  const handleChangeSaveDir = async () => {
    let picked: string | null = null;
    if (window.openlocElectron) {
      picked = await window.openlocElectron.selectDirectory();
    } else {
      picked = window.prompt("输入新的本地模型保存路径（例如 D:\\AIModels）：", modelsData?.models_dir || "");
    }
    if (!picked) return;
    await api.updateSettings({ models_save_dir: picked, models_scan_dir: picked });
    await Promise.all([onRefreshSystem(), loadAll()]);
    notify("ok", "模型存储目录已更新", picked);
  };

  const handleImportModelFile = async () => {
    let targetPath = "";
    if (window.openlocElectron) {
      const picked = await window.openlocElectron.selectModelFile();
      if (!picked) return;
      targetPath = picked;
    } else {
      const manual = window.prompt("请输入本地 .gguf / .safetensors 文件完整路径：");
      if (!manual) return;
      targetPath = manual;
    }
    try {
      const res = await api.importLocalModel(targetPath);
      await Promise.all([loadAll(), onRefreshSystem()]);
      setSubTab("local");
      notify("ok", "本地模型权重导入成功", res.name);
    } catch (err) {
      notify("err", "导入模型失败", String(err));
    }
  };

  const handleUseLocalFile = async (file: LocalModelFile) => {
    if (file.category === "image") {
      onUseModel(file.name, "image");
      return;
    }
    if (file.category === "video") {
      onUseModel(file.name, "video");
      return;
    }
    // GGUF runs directly inside built-in llama.cpp engine without needing external Ollama!
    onUseModel(file.name, "chat", "builtin");
  };

  const handleDeleteOllama = async (name: string) => {
    try {
      await api.deleteOllamaModel(name);
      await Promise.all([loadAll(), onRefreshSystem()]);
      notify("info", `已移除模型 ${name}`);
    } catch (err) {
      notify("err", "删除失败", String(err));
    }
  };

  const handleDeleteLocalFile = async (file: LocalModelFile) => {
    try {
      await api.deleteLocalModelFile(file.path);
      await Promise.all([loadAll(), onRefreshSystem()]);
      notify("info", `已删除本地文件 ${file.name}`);
    } catch (err) {
      notify("err", "删除文件失败", String(err));
    }
  };

  const handleSearchHf = async () => {
    if (!hfQuery.trim() || searching) return;
    setSearching(true);
    try {
      const res = await api.searchHfModels(hfQuery.trim(), mirror);
      setHfResults(res);
    } catch (err) {
      notify("err", "搜索失败", String(err));
    } finally {
      setSearching(false);
    }
  };

  const handleSaveSettings = async () => {
    await api.updateSettings(settingsForm);
    await Promise.all([onRefreshSystem(), loadAll()]);
    notify("ok", "引擎端点与扫描配置已保存");
  };

  const totalLocalCount =
    (modelsData?.ollama_models.length || 0) +
    (modelsData?.strata_models?.length || 0) +
    (modelsData?.local_files.length || 0);
  const activeDownloads = downloads.filter((d) => d.status === "downloading");
  const filteredRecommended = (modelsData?.recommended || []).filter(
    (item) => categoryFilter === "all" || item.category === categoryFilter
  );

  return (
    <div className="page">
      <header className="page-header">
        <div className="page-header__lead">
          <span className="page-header__title">模型与系统中心</span>
          <span className={`tag ${modelsData?.ollama_online ? "tag--ok" : "tag--warn"}`}>
            <span
              className={`dot ${modelsData?.ollama_online ? "dot--ok dot--pulse" : "dot--warn"}`}
            />
            Ollama {modelsData?.ollama_online ? "运行中" : "未启动"}
          </span>
          <span className={`tag ${modelsData?.strata_online ? "tag--ok" : ""}`}>
            <span
              className={`dot ${modelsData?.strata_online ? "dot--ok dot--pulse" : "dot--off"}`}
            />
            Strata {modelsData?.strata_online ? "MoE 在线" : "可选接入"}
          </span>
          <span className={`tag ${systemInfo?.engines.comfyui.online ? "tag--ok" : ""}`}>
            ComfyUI {systemInfo?.engines.comfyui.online ? "已连接" : "内置预览"}
          </span>
        </div>

        <div className="page-header__actions">
          {!modelsData?.ollama_online && (
            <button
              className="btn btn--primary btn--sm"
              disabled={startingOllama}
              onClick={() => void handleTriggerStartOllama()}
            >
              {startingOllama ? <Loader2 size={13} className="spin" /> : <Power size={13} />}
              <span>
                {systemInfo?.engines.ollama.installed === false
                  ? "一键下载安装 Ollama"
                  : "一键启动 Ollama"}
              </span>
            </button>
          )}
          <button className="btn btn--sm" onClick={handleImportModelFile}>
            <FolderPlus size={13.5} />
            <span>导入本地权重</span>
          </button>
          <button
            className="btn btn--sm"
            onClick={() => void Promise.all([onRefreshSystem(), loadAll()])}
          >
            <RefreshCw size={13} />
          </button>
        </div>
      </header>

      <div className="page-body">
        <div className="container">
          {/* Storage Path Bar */}
          <div className="card card--pad row row--between row--wrap">
            <div className="row row--gap-12" style={{ minWidth: 0 }}>
              <div className="icon-tile icon-tile--brand">
                <HardDrive size={16} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div className="h3">当前本地模型存储目录</div>
                <div className="t-12 fg-3 mono ellipsis" title={modelsData?.models_dir}>
                  {modelsData?.models_dir || settingsForm.models_save_dir || "正在读取…"}
                </div>
              </div>
            </div>
            <div className="row">
              <button className="btn btn--sm" onClick={() => void handleChangeSaveDir()}>
                <FolderPlus size={13.5} />
                <span>更改保存位置</span>
              </button>
              <button className="btn btn--sm" onClick={() => void api.openModelsDir()}>
                <FolderOpen size={13.5} />
                <span>在资源管理器打开</span>
              </button>
            </div>
          </div>

          {/* Live Active Download Banner (visible from any tab when downloading) */}
          {activeDownloads.length > 0 && subTab !== "downloads" && (
            <div className="banner">
              <Loader2 size={16} className="spin" color="var(--brand-fg)" />
              <div className="grow">
                <div className="banner__title">
                  正在下载：{activeDownloads[0].name} ({activeDownloads[0].progress}%)
                </div>
                <div className="progress" style={{ marginTop: 6 }}>
                  <div
                    className="progress__bar"
                    style={{ width: `${activeDownloads[0].progress}%` }}
                  />
                </div>
              </div>
              <button className="btn btn--sm" onClick={() => setSubTab("downloads")}>
                管理队列 ({activeDownloads.length})
              </button>
            </div>
          )}

          {/* Clean Sub-Navigation Tabs */}
          <div className="tabs">
            <button
              className={`tab ${subTab === "local" ? "is-active" : ""}`}
              onClick={() => setSubTab("local")}
            >
              <span>我的本地模型</span>
              <span className="tab__count">{totalLocalCount}</span>
            </button>
            <button
              className={`tab ${subTab === "catalog" ? "is-active" : ""}`}
              onClick={() => setSubTab("catalog")}
            >
              <span>精选一键安装</span>
            </button>
            <button
              className={`tab ${subTab === "search" ? "is-active" : ""}`}
              onClick={() => setSubTab("search")}
            >
              <span>HuggingFace 搜索</span>
            </button>
            <button
              className={`tab ${subTab === "downloads" ? "is-active" : ""}`}
              onClick={() => setSubTab("downloads")}
            >
              <span>下载任务</span>
              {downloads.length > 0 && (
                <span
                  className={`tab__count ${activeDownloads.length > 0 ? "tab__count--brand" : ""}`}
                >
                  {downloads.length}
                </span>
              )}
            </button>
            <button
              className={`tab ${subTab === "settings" ? "is-active" : ""}`}
              onClick={() => setSubTab("settings")}
            >
              <span>桌面与系统设置</span>
            </button>
          </div>

          {/* TAB 1: My Local Models */}
          {subTab === "local" && (
            <div className="card">
              {totalLocalCount === 0 ? (
                <div className="empty">
                  <div className="empty__icon">
                    <Box size={20} />
                  </div>
                  <div className="empty__title">本地模型目录尚为空</div>
                  <div className="empty__desc">
                    前往「精选一键安装」点击任意模型即可自动下载到上方存储目录，下载完成后直接在此处点击「立即使用」。
                  </div>
                  <div className="empty__action row">
                    <button
                      className="btn btn--primary btn--sm"
                      onClick={() => setSubTab("catalog")}
                    >
                      <Download size={13.5} />
                      <span>浏览精选一键安装库</span>
                    </button>
                    <button className="btn btn--sm" onClick={handleImportModelFile}>
                      <FolderPlus size={13.5} />
                      <span>导入已有 GGUF / Safetensors</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div>
                  {(modelsData?.strata_models || []).map((sm) => (
                    <div key={`strata-${sm}`} className="list-row">
                      <div className="icon-tile icon-tile--brand">
                        <Box size={15} />
                      </div>
                      <div className="list-row__main">
                        <div className="list-row__title mono">{sm}</div>
                        <div className="list-row__sub">
                          <span className="tag tag--ok">Strata MoE 混合卸载在线</span>
                          <span>GPU 显存 + 系统内存协同高速推理</span>
                        </div>
                      </div>
                      <div className="list-row__actions">
                        <button
                          className="btn btn--primary btn--sm"
                          onClick={() => onUseModel(sm, "chat", "strata")}
                        >
                          <span>使用 Strata 对话</span>
                          <ArrowRight size={13} />
                        </button>
                      </div>
                    </div>
                  ))}

                  {(modelsData?.ollama_models || []).map((m) => (
                    <div key={`ollama-${m}`} className="list-row">
                      <div className="icon-tile icon-tile--brand">
                        <Box size={15} />
                      </div>
                      <div className="list-row__main">
                        <div className="list-row__title mono">{m}</div>
                        <div className="list-row__sub">
                          <span className="tag tag--ok">Ollama 已注册就绪</span>
                          <span>可直接用于本地对话与沙盒 Agent</span>
                        </div>
                      </div>
                      <div className="list-row__actions">
                        <button
                          className="btn btn--primary btn--sm"
                          onClick={() => onUseModel(m, "chat", "ollama")}
                        >
                          <span>立即对话</span>
                          <ArrowRight size={13} />
                        </button>
                        <button
                          className="btn btn--ghost btn--sm btn--icon btn--danger"
                          title="从 Ollama 删除"
                          onClick={() => void handleDeleteOllama(m)}
                        >
                          <Trash2 size={13.5} />
                        </button>
                      </div>
                    </div>
                  ))}

                  {(modelsData?.local_files || []).map((f) => (
                    <div key={f.path} className="list-row">
                      <div
                        className={`icon-tile ${
                          f.category === "image"
                            ? "icon-tile--cyan"
                            : f.category === "video"
                            ? "icon-tile--amber"
                            : "icon-tile--info"
                        }`}
                      >
                        <Box size={15} />
                      </div>
                      <div className="list-row__main">
                        <div className="list-row__title mono">{f.name}</div>
                        <div className="list-row__sub">
                          {f.category === "llm_shard" ? (
                            <span className="tag tag--warn">
                              分片权重 (无法单独运行 · 建议删除后使用一键拉取或 GGUF)
                            </span>
                          ) : (
                            <span className="tag">{f.category.toUpperCase()} 权重文件</span>
                          )}
                          <span className="num">{f.size_mb} MB</span>
                          <span className="ellipsis mono" style={{ maxWidth: 380 }}>
                            {f.path}
                          </span>
                        </div>
                      </div>
                      <div className="list-row__actions">
                        {f.category !== "llm_shard" && (
                          <button
                            className="btn btn--primary btn--sm"
                            disabled={registeringPath === f.path}
                            onClick={() => void handleUseLocalFile(f)}
                          >
                            {registeringPath === f.path ? (
                              <Loader2 size={13} className="spin" />
                            ) : null}
                            <span>
                              {registeringPath === f.path
                                ? "载入中…"
                                : f.category === "llm"
                                ? "载入并对话"
                                : f.category === "image"
                                ? "立即生图"
                                : "立即生成视频"}
                            </span>
                            <ArrowRight size={13} />
                          </button>
                        )}
                        <button
                          className="btn btn--ghost btn--sm btn--icon btn--danger"
                          title="删除本地文件释放空间"
                          onClick={() => void handleDeleteLocalFile(f)}
                        >
                          <Trash2 size={13.5} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: Curated One-Click Catalog */}
          {subTab === "catalog" && (
            <div className="stack stack--16">
              <div className="row row--between row--wrap">
                <div className="seg">
                  {(["all", "llm", "image", "video"] as const).map((cat) => (
                    <button
                      key={cat}
                      className={`seg__item ${categoryFilter === cat ? "is-active" : ""}`}
                      onClick={() => setCategoryFilter(cat)}
                    >
                      {cat === "all"
                        ? "全部模态"
                        : cat === "llm"
                        ? "大语言模型"
                        : cat === "image"
                        ? "AI 绘图"
                        : "AI 视频"}
                    </button>
                  ))}
                </div>

                <div className="row">
                  <span className="t-12 fg-3">权重下载源：</span>
                  <select
                    className="select"
                    style={{ width: 210, height: 32 }}
                    value={mirror}
                    onChange={(e) => setMirror(e.target.value)}
                  >
                    <option value="https://hf-mirror.com">HF-Mirror (国内高速镜像)</option>
                    <option value="https://huggingface.co">HuggingFace 官方源</option>
                  </select>
                </div>
              </div>

              <div className="grid grid--3">
                {filteredRecommended.map((item) => {
                  const isLocalGgufInstalled = modelsData?.local_files.some(
                    (f) => f.name.toLowerCase() === item.hf_file.toLowerCase()
                  );
                  const isOllamaInstalled = Boolean(
                    item.ollama_tag && modelsData?.ollama_models.includes(item.ollama_tag)
                  );
                  const isInstalled = isLocalGgufInstalled || isOllamaInstalled;
                  return (
                    <div key={item.name} className="card model-card">
                      <div className="row row--between">
                        <span className="model-card__name mono">{item.name}</span>
                        <span className="tag">{item.category.toUpperCase()}</span>
                      </div>

                      <div className="model-card__desc">{item.desc}</div>

                      <div className="row row--between t-12 fg-3">
                        <span>体积 {item.size}</span>
                        <span>建议显存 {item.vram}</span>
                      </div>

                      <div className="model-card__foot">
                        {item.category === "llm" ? (
                          isInstalled ? (
                            <button
                              className="btn btn--primary btn--sm btn--block"
                              onClick={() =>
                                onUseModel(
                                  isLocalGgufInstalled ? item.hf_file : item.ollama_tag || item.name,
                                  "chat"
                                )
                              }
                            >
                              <span>已安装 · 立即对话</span>
                              <ArrowRight size={13} />
                            </button>
                          ) : (
                            <>
                              <button
                                className="btn btn--primary btn--sm grow"
                                onClick={() =>
                                  void handleStartHfDownload(item.hf_repo, item.hf_file)
                                }
                              >
                                <Download size={13} />
                                <span>一键下载 (内置引擎直跑)</span>
                              </button>
                              {item.ollama_tag && modelsData?.ollama_online && (
                                <button
                                  className="btn btn--sm"
                                  title="通过 Ollama 拉取"
                                  onClick={() => void handleStartOllamaPull(item.ollama_tag!)}
                                >
                                  Ollama
                                </button>
                              )}
                            </>
                          )
                        ) : (
                          <button
                            className="btn btn--primary btn--sm btn--block"
                            onClick={() => void handleStartHfDownload(item.hf_repo, item.hf_file)}
                          >
                            <Download size={13} />
                            <span>一键下载权重文件</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 3: HuggingFace & Ollama Direct Search */}
          {subTab === "search" && (
            <div className="stack stack--16">
              <div className="grid grid--2">
                <div className="card card--pad stack stack--12">
                  <div className="h3">搜索 HuggingFace / HF-Mirror 社区权重</div>
                  <div className="row">
                    <div className="input-icon grow">
                      <Search size={14} />
                      <input
                        className="input"
                        placeholder="输入模型关键字，如 Qwen2.5 GGUF、DeepSeek、Flux…"
                        value={hfQuery}
                        onChange={(e) => setHfQuery(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && void handleSearchHf()}
                      />
                    </div>
                    <button
                      className="btn btn--primary"
                      disabled={searching}
                      onClick={() => void handleSearchHf()}
                    >
                      {searching ? <Loader2 size={14} className="spin" /> : <Search size={14} />}
                      <span>搜索</span>
                    </button>
                  </div>
                </div>

                <div className="card card--pad stack stack--12">
                  <div className="h3">按名称直接拉取 Ollama 官方库模型</div>
                  <div className="row">
                    <input
                      className="input mono grow"
                      placeholder="例如 qwen2.5-coder:7b 或 gemma2:9b"
                      value={pullName}
                      onChange={(e) => setPullName(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && void handleStartOllamaPull(pullName)}
                    />
                    <button
                      className="btn btn--primary"
                      disabled={!pullName.trim()}
                      onClick={() => void handleStartOllamaPull(pullName)}
                    >
                      <Download size={14} />
                      <span>拉取</span>
                    </button>
                  </div>
                </div>
              </div>

              {hfResults.length > 0 ? (
                <div className="grid grid--2">
                  {hfResults.map((repo) => (
                    <div key={repo.id} className="card card--pad stack stack--12">
                      <div className="row row--between">
                        <span className="h3 mono ellipsis">{repo.id}</span>
                        <span className="tag">{repo.pipeline_tag || "model"}</span>
                      </div>
                      <div className="row row--wrap row--gap-4">
                        {repo.files.length > 0 ? (
                          repo.files.map((fn) => (
                            <button
                              key={fn}
                              className="btn btn--xs mono"
                              onClick={() => void handleStartHfDownload(repo.id, fn)}
                            >
                              <Download size={11} />
                              <span>{fn}</span>
                            </button>
                          ))
                        ) : (
                          <span className="t-12 fg-3">该仓库未检索到直接的 .gguf / .safetensors 文件</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="card empty" style={{ padding: "36px 20px" }}>
                  <div className="empty__desc">
                    输入关键字并点击「搜索」，即可列出仓库内的量化权重文件并一键断点续传下载。
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 4: Download Queue */}
          {subTab === "downloads" && (
            <div className="card">
              {downloads.length === 0 ? (
                <div className="empty">
                  <div className="empty__icon">
                    <Download size={20} />
                  </div>
                  <div className="empty__title">暂无下载任务</div>
                  <div className="empty__desc">
                    所有模型下载与 Ollama 安装包均支持实时速率显示、暂停与 HTTP Range 断点续传。
                  </div>
                </div>
              ) : (
                downloads.map((d) => (
                  <div key={d.id} className="list-row">
                    <div className="list-row__main" style={{ gap: 8 }}>
                      <div className="row row--between">
                        <span className="list-row__title mono">{d.name}</span>
                        <span className="t-12 fg-2 num">
                          {formatBytes(d.downloaded_bytes)}
                          {d.total_bytes > 0 ? ` / ${formatBytes(d.total_bytes)}` : ""}
                          {d.status === "downloading" && d.speed_mbps > 0
                            ? ` · ${d.speed_mbps} MB/s`
                            : ""}
                        </span>
                      </div>

                      <div
                        className={`progress ${
                          d.status === "failed"
                            ? "progress--err"
                            : d.status === "paused"
                            ? "progress--warn"
                            : ""
                        }`}
                      >
                        <div className="progress__bar" style={{ width: `${d.progress}%` }} />
                      </div>

                      <div className="row row--between t-11 fg-3">
                        <span>目标位置：{d.dest_path}</span>
                        <span className="num">{d.progress}%</span>
                      </div>
                      {d.error && <div className="t-12" style={{ color: "var(--err)" }}>{d.error}</div>}
                    </div>

                    <div className="list-row__actions">
                      {d.status === "completed" && d.source === "ollama" && (
                        <button
                          className="btn btn--primary btn--sm"
                          onClick={() => onUseModel(d.filename, "chat", "ollama")}
                        >
                          <span>立即对话</span>
                          <ArrowRight size={13} />
                        </button>
                      )}
                      {d.status === "downloading" && (
                        <button
                          className="btn btn--sm btn--icon"
                          title="暂停下载"
                          onClick={() => void api.pauseDownload(d.id).then(loadAll)}
                        >
                          <Pause size={13.5} />
                        </button>
                      )}
                      {(d.status === "paused" || d.status === "failed") && (
                        <button
                          className="btn btn--sm btn--icon"
                          title="继续下载"
                          onClick={() => void api.resumeDownload(d.id).then(loadAll)}
                        >
                          <Play size={13.5} />
                        </button>
                      )}
                      {d.status !== "completed" && d.status !== "cancelled" && (
                        <button
                          className="btn btn--sm btn--icon btn--danger"
                          title="取消任务"
                          onClick={() => void api.cancelDownload(d.id).then(loadAll)}
                        >
                          <X size={13.5} />
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* TAB 5: PC Desktop Behavior & Engine Endpoints */}
          {subTab === "settings" && (
            <div className="stack stack--16">
              {desktopPrefs && (
                <div className="card">
                  <div
                    className="row row--between row--wrap"
                    style={{ padding: "16px 18px", borderBottom: "1px solid var(--line-1)" }}
                  >
                    <div className="row row--gap-12">
                      <div className="icon-tile icon-tile--brand">
                        <Monitor size={16} />
                      </div>
                      <div>
                        <div className="h3">PC 桌面端与系统托盘设置</div>
                        <div className="t-12 fg-3">
                          全局呼出 / 隐藏快捷键：<span className="kbd">{desktopPrefs.hotkey}</span> · 单击右下角托盘图标打开窗口，右键托盘图标可快速切换工作区或彻底退出
                        </div>
                      </div>
                    </div>
                    <div className="row">
                      <button
                        className="btn btn--sm"
                        onClick={() => void window.openlocElectron?.hideToTray?.()}
                      >
                        <Minimize2 size={13.5} />
                        <span>立即隐藏至托盘</span>
                      </button>
                      <button
                        className="btn btn--sm btn--danger"
                        onClick={() => void window.openlocElectron?.quitApp?.()}
                      >
                        <LogOut size={13.5} />
                        <span>彻底退出程序</span>
                      </button>
                    </div>
                  </div>

                  <div className="list-row">
                    <div className="list-row__main">
                      <div className="list-row__title">点击关闭按钮 (×) 时隐藏至系统托盘</div>
                      <div className="list-row__sub">
                        <span>开启后点击右上角 × 将最小化驻留至桌面右下角托盘，不中断后台模型下载与视频生成；单击托盘图标即可恢复</span>
                      </div>
                    </div>
                    <div className="list-row__actions">
                      <div className="seg">
                        <button
                          className={`seg__item ${desktopPrefs.closeToTray ? "is-active" : ""}`}
                          onClick={() => !desktopPrefs.closeToTray && void handleToggleDesktopPref("closeToTray")}
                        >
                          隐藏至托盘
                        </button>
                        <button
                          className={`seg__item ${!desktopPrefs.closeToTray ? "is-active" : ""}`}
                          onClick={() => desktopPrefs.closeToTray && void handleToggleDesktopPref("closeToTray")}
                        >
                          直接退出
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="list-row">
                    <div className="list-row__main">
                      <div className="list-row__title">窗口始终置顶显示</div>
                      <div className="list-row__sub">
                        <span>保持 FanDuck AI 主窗口浮于其他桌面软件上方，便于一边查阅文档或代码一边与本地模型交互</span>
                      </div>
                    </div>
                    <div className="list-row__actions">
                      <button
                        className={`btn btn--sm ${desktopPrefs.alwaysOnTop ? "btn--primary" : ""}`}
                        onClick={() => void handleToggleDesktopPref("alwaysOnTop")}
                      >
                        <Pin size={13} />
                        <span>{desktopPrefs.alwaysOnTop ? "已开启置顶" : "开启置顶"}</span>
                      </button>
                    </div>
                  </div>

                  <div className="list-row">
                    <div className="list-row__main">
                      <div className="list-row__title">开机自动静默启动</div>
                      <div className="list-row__sub">
                        <span>登录系统后自动在后台静默启动并驻留至右下角托盘，随时按 {desktopPrefs.hotkey} 或单击图标秒开</span>
                      </div>
                    </div>
                    <div className="list-row__actions">
                      <button
                        className={`btn btn--sm ${desktopPrefs.autoLaunch ? "btn--primary" : ""}`}
                        onClick={() => void handleToggleDesktopPref("autoLaunch")}
                      >
                        <span>{desktopPrefs.autoLaunch ? "已开启自启" : "开启开机自启"}</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}

              <div className="card card--pad row row--between row--wrap">
                <div style={{ maxWidth: 640 }}>
                  <div className="row row--gap-8">
                    <span className="h3">Strata 高性能 MoE 混合卸载引擎</span>
                    <span className={`tag ${systemInfo?.engines.strata?.online ? "tag--ok" : "tag--brand"}`}>
                      {systemInfo?.engines.strata?.online ? "已在线 (:18000)" : "大参数 MoE 推荐"}
                    </span>
                  </div>
                  <div className="t-12 fg-3" style={{ marginTop: 4 }}>
                    专为“中小显存显卡 + 大系统内存”越级运行 30B~120B+ 大型 MoE 混合专家模型优化（三级显存/内存/NVMe 协同卸载），支持一键下载官方安装程序或直接唤醒。
                  </div>
                </div>
                <div className="row">
                  <button
                    className="btn btn--sm"
                    disabled={startingStrata}
                    onClick={() => void handleStartStrata()}
                  >
                    {startingStrata ? <Loader2 size={13} className="spin" /> : <Power size={13} />}
                    <span>
                      {systemInfo?.engines.strata?.online
                        ? "Strata 已在线"
                        : systemInfo?.engines.strata?.installed
                        ? "一键启动 Strata"
                        : "检测 / 唤醒 Strata"}
                    </span>
                  </button>
                  <button
                    className="btn btn--primary btn--sm"
                    onClick={() => void handleDownloadStrataInstaller()}
                  >
                    <Download size={13.5} />
                    <span>一键下载 Strata 安装包</span>
                  </button>
                </div>
              </div>

              <div className="card card--pad row row--between row--wrap">
                <div>
                  <div className="h3">Ollama 官方运行环境一键下载</div>
                  <div className="t-12 fg-3" style={{ marginTop: 3 }}>
                    可自选保存文件夹，软件内直接下载官方安装程序并在完成后自动拉起安装向导。
                  </div>
                </div>
                <button className="btn btn--primary btn--sm" onClick={() => void handleDownloadOllamaInstaller()}>
                  <Download size={13.5} />
                  <span>下载 Ollama 安装包（自选保存位置）</span>
                </button>
              </div>

              <div className="card card--pad stack stack--16">
                <div className="h3">本地推理服务端点配置</div>
                <div className="grid grid--2">
                  <div className="field">
                    <label className="field__label">Strata 本地服务地址 (默认 18000 端口)</label>
                    <input
                      className="input mono"
                      placeholder="http://127.0.0.1:18000/v1"
                      value={settingsForm.strata_url || "http://127.0.0.1:18000/v1"}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, strata_url: e.target.value })
                      }
                    />
                  </div>
                  <div className="field">
                    <label className="field__label">Strata API Key（如未启用鉴权可留空）</label>
                    <input
                      type="password"
                      className="input mono"
                      placeholder="选填 STRATA_API_KEY"
                      value={settingsForm.strata_api_key || ""}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, strata_api_key: e.target.value })
                      }
                    />
                  </div>
                  <div className="field">
                    <label className="field__label">Ollama 本地服务地址</label>
                    <input
                      className="input mono"
                      value={settingsForm.ollama_url || ""}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, ollama_url: e.target.value })
                      }
                    />
                  </div>
                  <div className="field">
                    <label className="field__label">OpenAI 兼容推理地址 (llama.cpp / MLX)</label>
                    <input
                      className="input mono"
                      value={settingsForm.openai_compat_url || ""}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, openai_compat_url: e.target.value })
                      }
                    />
                  </div>
                  <div className="field">
                    <label className="field__label">ComfyUI 图像与视频管线地址</label>
                    <input
                      className="input mono"
                      value={settingsForm.comfyui_url || ""}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, comfyui_url: e.target.value })
                      }
                    />
                  </div>
                  <div className="field">
                    <label className="field__label">附加本地权重扫描目录</label>
                    <input
                      className="input mono"
                      value={settingsForm.models_scan_dir || ""}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, models_scan_dir: e.target.value })
                      }
                    />
                  </div>
                </div>

                <div className="row" style={{ justifyContent: "flex-end" }}>
                  <button className="btn btn--primary" onClick={() => void handleSaveSettings()}>
                    <Save size={14} />
                    <span>保存配置</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
