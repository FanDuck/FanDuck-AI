import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ChevronDown,
  Copy,
  Dices,
  Download,
  Image as ImageIcon,
  ImagePlus,
  Loader2,
  Maximize2,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  X,
  Zap,
  ZoomIn,
} from "lucide-react";
import { api, mediaUrl } from "../services/api";
import type { DownloadTask, GeneratedImage } from "../types";
import { useToast } from "./Toast";

interface ImageViewProps {
  defaultModel?: string;
  localModels?: string[];
  comfyOnline: boolean;
  queuedPrompt?: string;
  onConsumeQueuedPrompt?: () => void;
}

const RATIOS = [
  { label: "1:1", w: 512, h: 512, sw: 18, sh: 18 },
  { label: "4:3", w: 640, h: 480, sw: 21, sh: 16 },
  { label: "3:2", w: 768, h: 512, sw: 22, sh: 15 },
  { label: "16:9", w: 768, h: 448, sw: 24, sh: 13.5 },
  { label: "9:16", w: 448, h: 768, sw: 13.5, sh: 24 },
];

const INSPIRATIONS = [
  "一只毛茸茸的橘白小猫坐在松软的雪地上，冬日暖阳逆光，雪花飘落，电影级景深与胶片颗粒感",
  "云海之上的极简玻璃观星台，黄昏丁达尔体积光穿过松林，建筑摄影，8k超高清",
  "赛博朋克雨夜的复古钟表工坊，桌面漂浮全息齿轮与暖黄台灯，浅景深特写",
  "静谧的日式枯山水庭院，初雪覆盖青苔石灯笼，柔和暖光倒映水面，细腻写实",
];

const STYLE_TAGS = [
  { label: "电影光影", snippet: ", cinematic lighting, volumetric atmosphere, 35mm film grain" },
  { label: "高清写实", snippet: ", photorealistic, ultra detailed, 8k, sharp focus" },
  { label: "赛博霓虹", snippet: ", cyberpunk neon reflections, rain-slick streets, futuristic" },
  { label: "治愈插画", snippet: ", hand-painted studio anime illustration, warm pastel palette" },
];

export const ImageView: React.FC<ImageViewProps> = ({
  defaultModel,
  localModels = [],
  comfyOnline,
  queuedPrompt,
  onConsumeQueuedPrompt,
}) => {
  const { notify } = useToast();
  const [mode, setMode] = useState<"txt2img" | "img2img">("txt2img");
  const [prompt, setPrompt] = useState(INSPIRATIONS[0]);
  const [negativePrompt, setNegativePrompt] = useState(
    "low quality, blurry, watermark, deformed, bad anatomy, ugly"
  );
  const [installedCkpts, setInstalledCkpts] = useState<string[]>([]);
  const [sdcppReady, setSdcppReady] = useState(false);
  const [accelLabel, setAccelLabel] = useState("CPU");

  const [model, setModel] = useState(defaultModel || "cloud-flux-trial");
  const [width, setWidth] = useState(512);
  const [height, setHeight] = useState(512);
  const [steps, setSteps] = useState(20);
  const [cfgScale, setCfgScale] = useState(7.0);
  const [seed, setSeed] = useState(-1);
  const [strength, setStrength] = useState(0.65);
  const [refImage, setRefImage] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const [loading, setLoading] = useState(false);
  const [gallery, setGallery] = useState<GeneratedImage[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  // Inline 1-click download state for DreamShaper8_LCM.safetensors
  const [dlTask, setDlTask] = useState<DownloadTask | null>(null);

  const refreshEngineStatus = useCallback(async () => {
    try {
      const [st, dls] = await Promise.all([api.getImageStatus(), api.listDownloads()]);
      setSdcppReady(st.sdcpp_ready);
      const vk = st.devices.find((d) => d.id.toLowerCase().startsWith("vulkan"));
      setAccelLabel(vk ? `Vulkan (${vk.name})` : st.devices[0]?.name || "CPU");

      const ckptNames = st.installed_checkpoints.map((c) => c.name);
      setInstalledCkpts(ckptNames);
      if (ckptNames.length > 0) {
        setModel((curr) => (curr === "cloud-flux-trial" || !curr ? ckptNames[0] : curr));
      }

      const activeImgDl = dls.find(
        (d) =>
          (d.filename.toLowerCase().includes("dreamshaper") ||
            d.filename.toLowerCase().includes("turbo")) &&
          (d.status === "downloading" || d.status === "paused")
      );
      setDlTask(activeImgDl || null);
    } catch {
      // Ignore transient startup errors
    }
  }, []);

  useEffect(() => {
    void refreshEngineStatus();
    void api.listImages().then((items) => {
      setGallery(items);
      if (items.length > 0) setSelectedId(items[0].id);
    });
  }, [refreshEngineStatus]);

  useEffect(() => {
    if (defaultModel && installedCkpts.includes(defaultModel)) {
      setModel(defaultModel);
    }
  }, [defaultModel, installedCkpts]);

  useEffect(() => {
    if (queuedPrompt) {
      setPrompt(queuedPrompt);
      onConsumeQueuedPrompt?.();
    }
  }, [queuedPrompt, onConsumeQueuedPrompt]);

  // Poll inline model download if active
  useEffect(() => {
    if (!dlTask || dlTask.status !== "downloading") return;
    const timer = setInterval(() => {
      void api.listDownloads().then((list) => {
        const updated = list.find((d) => d.id === dlTask.id) || null;
        setDlTask(updated);
        if (updated && updated.status === "completed") {
          notify("ok", "本地极速绘图模型下载完成", "已自动切换至本机 Vulkan/CPU 离线出图引擎！");
          void refreshEngineStatus();
        }
      });
    }, 900);
    return () => clearInterval(timer);
  }, [dlTask, notify, refreshEngineStatus]);

  const handleOneClickDownloadLocalSd = async () => {
    try {
      const task = await api.startHfDownload(
        "Lykon/dreamshaper-8-lcm",
        "DreamShaper8_LCM.safetensors",
        "https://hf-mirror.com"
      );
      setDlTask(task);
      notify(
        "info",
        "已开始下载极速本地绘图模型 (1.99 GB)",
        "支持国内镜像高速断点续传，下载完成后自动切换纯本地出图。"
      );
    } catch (err) {
      notify("err", "创建下载任务失败", String(err));
    }
  };

  const readFileAsDataUrl = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") setRefImage(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleGenerate = async () => {
    if (!prompt.trim() || loading) return;
    setLoading(true);
    try {
      const created = await api.generateImage({
        prompt: prompt.trim(),
        negative_prompt: negativePrompt,
        model,
        width,
        height,
        steps,
        cfg_scale: cfgScale,
        seed,
        init_image_base64: mode === "img2img" ? refImage : null,
        strength,
      });
      setGallery((prev) => [created, ...prev]);
      setSelectedId(created.id);
      notify(
        "ok",
        "AI 图像生成完成",
        `${created.width}×${created.height} · 引擎 ${created.engine}`
      );
    } catch (err) {
      let msg = String(err);
      try {
        const parsed = JSON.parse(msg) as { detail?: string };
        if (parsed.detail) msg = parsed.detail;
      } catch {
        // plain string
      }
      notify("warn", "生成提示", msg);
    } finally {
      setLoading(false);
    }
  };

  const handleUpscale = async (id: string) => {
    if (loading) return;
    setLoading(true);
    try {
      const up = await api.upscaleImage(id);
      setGallery((prev) => [up, ...prev]);
      setSelectedId(up.id);
      notify("ok", "2x 高清放大完成", `输出分辨率 ${up.width}×${up.height}`);
    } catch (err) {
      notify("err", "高清放大失败", String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleUseAsRef = async (img: GeneratedImage) => {
    try {
      const resp = await fetch(mediaUrl(img.url));
      const blob = await resp.blob();
      readFileAsDataUrl(new File([blob], img.file_name, { type: "image/png" }));
      setMode("img2img");
      notify("info", "已载入为参考底图", "可调整重绘幅度并修改提示词进行二次创作。");
    } catch {
      notify("warn", "无法读取该图像作为参考图");
    }
  };

  const handleDelete = async (id: string) => {
    await api.deleteImage(id);
    const next = gallery.filter((g) => g.id !== id);
    setGallery(next);
    if (selectedId === id) {
      setSelectedId(next[0]?.id || null);
    }
    notify("info", "已移出本地画廊");
  };

  const handleRandomPrompt = () => {
    const others = INSPIRATIONS.filter((p) => p !== prompt);
    setPrompt(others[Math.floor(Math.random() * others.length)] || INSPIRATIONS[0]);
  };

  const activeImage = useMemo(
    () => gallery.find((g) => g.id === selectedId) || gallery[0] || null,
    [gallery, selectedId]
  );

  const validLocalChoices = useMemo(
    () => Array.from(new Set([...installedCkpts, ...localModels])),
    [installedCkpts, localModels]
  );

  return (
    <div className="page">
      <header className="page-header">
        <div className="page-header__lead">
          <span className="page-header__title">AI 绘图工坊</span>
          <span className="page-header__sep" />
          <span className="page-header__desc">原生支持中文提示词 · 内置 Vulkan/CPU 本地引擎</span>
        </div>
        <div className="page-header__actions">
          <span className={`tag ${comfyOnline || sdcppReady ? "tag--ok" : ""}`}>
            <span className={`dot ${comfyOnline || sdcppReady ? "dot--ok dot--pulse" : "dot--off"}`} />
            {comfyOnline
              ? "ComfyUI 管线在线"
              : sdcppReady
              ? `内置引擎已就绪 · ${accelLabel}`
              : "在线免配通道"}
          </span>
          <span className="tag num">{gallery.length} 张作品</span>
        </div>
      </header>

      <div className="studio">
        {/* Left Control Inspector */}
        <aside className="studio__panel">
          <div className="studio__panel-body">
            <div className="seg seg--block">
              <button
                className={`seg__item ${mode === "txt2img" ? "is-active" : ""}`}
                onClick={() => setMode("txt2img")}
              >
                <Sparkles size={13} /> 文生图
              </button>
              <button
                className={`seg__item ${mode === "img2img" ? "is-active" : ""}`}
                onClick={() => setMode("img2img")}
              >
                <ImagePlus size={13} /> 图生图重绘
              </button>
            </div>

            {mode === "img2img" && (
              <div className="panel-section">
                <div className="row row--between">
                  <span className="panel-section__title">参考底图</span>
                  {refImage && (
                    <button className="btn btn--ghost btn--xs" onClick={() => setRefImage(null)}>
                      移除
                    </button>
                  )}
                </div>

                <label
                  className={`dropzone ${dragOver ? "is-drag" : ""}`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOver(true);
                  }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOver(false);
                    const f = e.dataTransfer.files?.[0];
                    if (f) readFileAsDataUrl(f);
                  }}
                >
                  {refImage ? (
                    <img src={refImage} alt="参考底图" className="dropzone__img" />
                  ) : (
                    <>
                      <Upload size={18} />
                      <span>拖拽图片到此处，或点击上传</span>
                      <span className="t-11 fg-3">需安装本地绘图权重以启用图生图</span>
                    </>
                  )}
                  <input
                    type="file"
                    accept="image/*"
                    hidden
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) readFileAsDataUrl(f);
                    }}
                  />
                </label>

                <div className="field">
                  <div className="field__label">
                    <span>重绘幅度 (Denoise)</span>
                    <span className="field__value">{strength.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    className="range"
                    min="0.1"
                    max="0.95"
                    step="0.05"
                    style={{ ["--pct" as string]: `${((strength - 0.1) / 0.85) * 100}%` }}
                    value={strength}
                    onChange={(e) => setStrength(parseFloat(e.target.value))}
                  />
                </div>
              </div>
            )}

            {/* Prompt Box */}
            <div className="panel-section">
              <div className="row row--between">
                <span className="panel-section__title">画面提示词（支持中英文）</span>
                <button className="btn btn--ghost btn--xs" onClick={handleRandomPrompt}>
                  <Wand2 size={12} /> 随机灵感
                </button>
              </div>

              <div className="prompt-box">
                <textarea
                  placeholder="直接用中文或英文描述画面主体、场景与光线（如：一只小猫坐在雪地上）…"
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                      e.preventDefault();
                      void handleGenerate();
                    }
                  }}
                />
                <div className="prompt-box__foot">
                  <span>中文自动语义增强</span>
                  <span>Ctrl + Enter 生成</span>
                </div>
              </div>

              <div className="row row--wrap row--gap-4">
                {STYLE_TAGS.map((st) => (
                  <button
                    key={st.label}
                    className="btn btn--xs"
                    onClick={() => {
                      if (!prompt.includes(st.snippet)) {
                        setPrompt((p) => p.trim() + st.snippet);
                      }
                    }}
                  >
                    + {st.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Aspect Ratio Visual Selector */}
            <div className="panel-section">
              <div className="row row--between">
                <span className="panel-section__title">画幅比例</span>
                <span className="t-11 fg-3 mono num">
                  {width} × {height}
                </span>
              </div>
              <div className="ratio-grid">
                {RATIOS.map((r) => {
                  const isActive = width === r.w && height === r.h;
                  return (
                    <button
                      key={r.label}
                      className={`ratio ${isActive ? "is-active" : ""}`}
                      onClick={() => {
                        setWidth(r.w);
                        setHeight(r.h);
                      }}
                    >
                      <span className="ratio__shape" style={{ width: r.sw, height: r.sh }} />
                      <span>{r.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Checkpoint Selector */}
            <div className="field">
              <div className="field__label">
                <span>绘图引擎与模型权重</span>
                {validLocalChoices.length > 0 ? (
                  <span className="tag tag--ok">本地离线</span>
                ) : (
                  <span className="tag tag--warn">未装本地权重</span>
                )}
              </div>
              <select
                className="select"
                value={model}
                onChange={(e) => setModel(e.target.value)}
              >
                {validLocalChoices.map((m) => (
                  <option key={m} value={m}>
                    [本地离线] {m}
                  </option>
                ))}
                <option value="cloud-flux-trial">
                  [免配体验] FLUX.1 在线实时生成
                </option>
              </select>
            </div>

            {/* Collapsible Advanced Settings */}
            <details className="collapse">
              <summary>
                <span>高级采样参数</span>
                <ChevronDown size={14} className="chev" />
              </summary>
              <div className="collapse__body">
                <div className="field">
                  <div className="field__label">
                    <span>负向提示词 (Negative)</span>
                  </div>
                  <textarea
                    className="textarea"
                    style={{ minHeight: 64 }}
                    value={negativePrompt}
                    onChange={(e) => setNegativePrompt(e.target.value)}
                  />
                </div>

                <div className="field">
                  <div className="field__label">
                    <span>采样步数 (LCM 模型自动6步加速)</span>
                    <span className="field__value">{steps}</span>
                  </div>
                  <input
                    type="range"
                    className="range"
                    min="4"
                    max="40"
                    step="1"
                    style={{ ["--pct" as string]: `${((steps - 4) / 36) * 100}%` }}
                    value={steps}
                    onChange={(e) => setSteps(Number(e.target.value))}
                  />
                </div>

                <div className="field">
                  <div className="field__label">
                    <span>提示词引导系数 (CFG)</span>
                    <span className="field__value">{cfgScale.toFixed(1)}</span>
                  </div>
                  <input
                    type="range"
                    className="range"
                    min="1"
                    max="15"
                    step="0.5"
                    style={{ ["--pct" as string]: `${((cfgScale - 1) / 14) * 100}%` }}
                    value={cfgScale}
                    onChange={(e) => setCfgScale(Number(e.target.value))}
                  />
                </div>

                <div className="field">
                  <div className="field__label">
                    <span>随机种子 (Seed, -1 为随机)</span>
                  </div>
                  <div className="row">
                    <input
                      type="number"
                      className="input mono"
                      value={seed}
                      onChange={(e) => setSeed(Number(e.target.value))}
                    />
                    <button
                      className="btn btn--icon"
                      title="重置为随机种子"
                      onClick={() => setSeed(-1)}
                    >
                      <Dices size={15} />
                    </button>
                  </div>
                </div>
              </div>
            </details>
          </div>

          <div className="studio__panel-foot">
            <button
              className="btn btn--primary btn--lg btn--block"
              disabled={loading || !prompt.trim()}
              onClick={() => void handleGenerate()}
            >
              {loading ? <Loader2 size={16} className="spin" /> : <Sparkles size={16} />}
              <span>{loading ? "正在绘制真实画面…" : "立即生成图像"}</span>
            </button>
          </div>
        </aside>

        {/* Right Stage & Gallery Canvas */}
        <div className="studio__canvas">
          <div className="studio__canvas-inner">
            {/* 1-Click Local Checkpoint Installer Banner when no local SD checkpoint exists */}
            {validLocalChoices.length === 0 && (
              <div className="banner banner--warn">
                <div className="icon-tile icon-tile--amber">
                  <Zap size={16} />
                </div>
                <div className="grow">
                  <div className="banner__title">
                    {dlTask && dlTask.status === "downloading"
                      ? `正在高速下载本地绘图模型 DreamShaper8-LCM (${dlTask.progress}%${
                          dlTask.speed_mbps > 0 ? ` · ${dlTask.speed_mbps} MB/s` : ""
                        })`
                      : "下载本地极速绘图权重后，即可启用本机 Vulkan / CPU 无限次断网生图"}
                  </div>
                  {dlTask && dlTask.status === "downloading" ? (
                    <div className="progress" style={{ marginTop: 8 }}>
                      <div className="progress__bar" style={{ width: `${dlTask.progress}%` }} />
                    </div>
                  ) : (
                    <div className="banner__desc">
                      当前未检测到完整的单文件绘图模型（已自动启用在线免配体验通道）。推荐一键下载 1.99 GB
                      极速版 DreamShaper8-LCM，核显与 CPU 仅需 6 步即可本地快速出图。
                    </div>
                  )}
                </div>
                {(!dlTask || dlTask.status !== "downloading") && (
                  <button
                    className="btn btn--primary btn--sm"
                    onClick={() => void handleOneClickDownloadLocalSd()}
                  >
                    <Download size={13.5} />
                    <span>一键下载本地模型 (1.99 GB)</span>
                  </button>
                )}
              </div>
            )}

            <div className="stage">
              {loading ? (
                <div className="stage__loading skeleton">
                  <Loader2 size={24} className="spin" />
                  <span>
                    正在通过{" "}
                    {model === "cloud-flux-trial" ? "FLUX 在线体验引擎" : `本地 ${accelLabel} 引擎`}{" "}
                    生成 {width} × {height} 画面…
                  </span>
                </div>
              ) : activeImage ? (
                <>
                  <div className="stage__meta">
                    <span className="tag tag--mono">
                      {activeImage.width}×{activeImage.height}
                    </span>
                    <span className="tag tag--mono">Seed {activeImage.seed}</span>
                    <span
                      className={`tag ${
                        activeImage.engine.startsWith("sdcpp") || activeImage.engine === "comfyui"
                          ? "tag--ok"
                          : "tag--brand"
                      }`}
                    >
                      {activeImage.engine === "sdcpp_vulkan"
                        ? "本地 Vulkan 加速"
                        : activeImage.engine === "sdcpp_cpu"
                        ? "本地 CPU 渲染"
                        : activeImage.engine === "cloud_flux_trial"
                        ? "FLUX 免配生成"
                        : activeImage.engine}
                    </span>
                  </div>

                  <img
                    src={mediaUrl(activeImage.url)}
                    alt={activeImage.prompt}
                    className="stage__img"
                    onClick={() => setLightboxOpen(true)}
                  />

                  <div className="stage__toolbar">
                    <button
                      className="btn btn--ghost btn--sm"
                      onClick={() => void handleUpscale(activeImage.id)}
                      title="2x 高清放大"
                    >
                      <ZoomIn size={13.5} />
                      <span>2x 放大</span>
                    </button>
                    <button
                      className="btn btn--ghost btn--sm"
                      onClick={() => void handleUseAsRef(activeImage)}
                      title="作为图生图底图继续重绘"
                    >
                      <ImagePlus size={13.5} />
                      <span>参考重绘</span>
                    </button>
                    <button
                      className="btn btn--ghost btn--sm"
                      onClick={() => {
                        void navigator.clipboard.writeText(activeImage.prompt);
                        notify("ok", "已复制画面提示词");
                      }}
                    >
                      <Copy size={13.5} />
                    </button>
                    <button
                      className="btn btn--ghost btn--sm"
                      onClick={() => setLightboxOpen(true)}
                      title="全屏查看"
                    >
                      <Maximize2 size={13.5} />
                    </button>
                    <a
                      className="btn btn--ghost btn--sm"
                      href={mediaUrl(activeImage.url)}
                      download={activeImage.file_name}
                      title="下载 PNG 原图"
                    >
                      <Download size={13.5} />
                    </a>
                    <button
                      className="btn btn--ghost btn--sm btn--danger"
                      onClick={() => void handleDelete(activeImage.id)}
                      title="删除"
                    >
                      <Trash2 size={13.5} />
                    </button>
                  </div>
                </>
              ) : (
                <div className="empty">
                  <div className="empty__icon">
                    <ImageIcon size={20} />
                  </div>
                  <div className="empty__title">画布尚无作品</div>
                  <div className="empty__desc">
                    在左侧直接输入中文或英文画面描述，点击「立即生成图像」开启真实 AI 绘画。
                  </div>
                </div>
              )}
            </div>

            {/* Thumbnail History Grid */}
            {gallery.length > 0 && (
              <section>
                <div className="section-head">
                  <div>
                    <div className="section-head__title">本地作品画廊</div>
                    <div className="section-head__desc">点击任意缩略图切换至主舞台预览与 2x 放大</div>
                  </div>
                </div>

                <div className="gallery">
                  {gallery.map((item) => (
                    <div
                      key={item.id}
                      className={`gallery__item ${activeImage?.id === item.id ? "is-active" : ""}`}
                      onClick={() => setSelectedId(item.id)}
                    >
                      <img src={mediaUrl(item.url)} alt={item.prompt} loading="lazy" />
                      <div className="gallery__shade">
                        <span className="ellipsis">{item.prompt}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        </div>
      </div>

      {/* Lightbox */}
      {lightboxOpen && activeImage && (
        <div className="overlay overlay--center" onClick={() => setLightboxOpen(false)}>
          <button
            className="btn btn--icon"
            style={{ position: "fixed", top: 20, right: 20 }}
            onClick={() => setLightboxOpen(false)}
          >
            <X size={16} />
          </button>
          <img
            src={mediaUrl(activeImage.url)}
            alt={activeImage.prompt}
            className="lightbox-img"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
};
