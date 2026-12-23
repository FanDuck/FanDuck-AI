import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Brush,
  Check,
  ChevronDown,
  Copy,
  Dices,
  Download,
  Eraser,
  FileSearch,
  Grid2X2,
  Image as ImageIcon,
  ImagePlus,
  Layers,
  Loader2,
  Lock,
  Maximize2,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  X,
  Zap,
  ZoomIn,
} from "lucide-react";
import { api, mediaUrl } from "../services/api";
import type { DownloadTask, GeneratedImage, LoraModelInfo, PngInfoResult } from "../types";
import { useToast } from "./Toast";

interface ImageViewProps {
  defaultModel?: string;
  localModels?: string[];
  comfyOnline: boolean;
  queuedPrompt?: string;
  onConsumeQueuedPrompt?: () => void;
}

type SdMode = "txt2img" | "img2img" | "inpaint" | "pnginfo";

interface BrushStroke {
  size: number;
  points: { x: number; y: number }[];
}

const RATIOS = [
  { label: "1:1", w: 512, h: 512, sw: 18, sh: 18 },
  { label: "4:3", w: 640, h: 480, sw: 21, sh: 16 },
  { label: "3:2", w: 768, h: 512, sw: 22, sh: 15 },
  { label: "16:9", w: 768, h: 448, sw: 24, sh: 13.5 },
  { label: "9:16", w: 448, h: 768, sw: 13.5, sh: 24 },
];

const SAMPLER_OPTIONS = [
  { id: "auto", label: "智能自动 (Auto / LCM自适应)" },
  { id: "dpm++2m", label: "DPM++ 2M (写实与人像首选)" },
  { id: "dpm++2m_sde", label: "DPM++ 2M SDE (高细节纹理)" },
  { id: "euler_a", label: "Euler a (SD 经典全能)" },
  { id: "euler", label: "Euler (纯净收敛)" },
  { id: "heun", label: "Heun (细腻二阶采样)" },
  { id: "lcm", label: "LCM (4-8步极速出图)" },
  { id: "ddim_trailing", label: "DDIM Trailing" },
  { id: "tcd", label: "TCD (一致性蒸馏采样)" },
];

const SCHEDULER_OPTIONS = [
  { id: "auto", label: "默认调度 (Model Default)" },
  { id: "karras", label: "Karras (黄金画质推荐)" },
  { id: "sgm_uniform", label: "SGM Uniform (SDXL/Turbo)" },
  { id: "exponential", label: "Exponential (柔和过渡)" },
  { id: "ays", label: "AYS (Align Your Steps)" },
  { id: "simple", label: "Simple" },
];

const STYLE_PRESETS = [
  { id: "none", label: "原汁原味", tag: "Raw" },
  { id: "realistic", label: "超写实摄影", tag: "85mm" },
  { id: "anime", label: "二次元动漫", tag: "ACG" },
  { id: "ghibli", label: "吉卜力治愈", tag: "手绘" },
  { id: "chinese_ink", label: "东方国风水墨", tag: "国韵" },
  { id: "cyberpunk", label: "赛博朋克", tag: "霓虹" },
  { id: "3d_toy", label: "3D 盲盒潮玩", tag: "C4D" },
  { id: "cinematic", label: "电影胶片", tag: "35mm" },
  { id: "architecture", label: "建筑与室内", tag: "空间" },
  { id: "pixel", label: "精美像素风", tag: "16Bit" },
];

const NEGATIVE_PRESETS = [
  {
    label: "通用防崩",
    text: "low quality, worst quality, blurry, watermark, text, deformed, ugly, bad proportions",
  },
  {
    label: "人像防崩手",
    text: "lowres, bad anatomy, bad hands, extra fingers, missing fingers, fused fingers, mutated hands, cross-eyed, plastic skin, watermark",
  },
  {
    label: "二次元纯净",
    text: "photorealistic, 3d, bad anatomy, bad hands, extra digit, fewer digits, worst quality, low quality, jpeg artifacts, signature, watermark",
  },
];

const INSPIRATIONS = [
  "一只毛茸茸的橘白小猫坐在松软的雪地上，冬日暖阳逆光，雪花飘落，电影级景深与胶片颗粒感",
  "穿淡青色汉服的少女撑着油纸伞漫步在烟雨江南石拱桥，灯笼暖光倒映水面，唯美东方意境",
  "云海之上的极简玻璃观星台，黄昏丁达尔体积光穿过松林，建筑摄影，8k超高清",
  "赛博朋克雨夜的复古机甲工坊，全息蓝图悬浮在半空，冷暖对比霓虹光影，极致机械细节",
];

export const ImageView: React.FC<ImageViewProps> = ({
  defaultModel,
  localModels = [],
  comfyOnline,
  queuedPrompt,
  onConsumeQueuedPrompt,
}) => {
  const { notify } = useToast();
  const [mode, setMode] = useState<SdMode>("txt2img");
  const [prompt, setPrompt] = useState(INSPIRATIONS[0]);
  const [negativePrompt, setNegativePrompt] = useState(NEGATIVE_PRESETS[0].text);
  const [stylePreset, setStylePreset] = useState("none");

  const [installedCkpts, setInstalledCkpts] = useState<string[]>([]);
  const [installedLoras, setInstalledLoras] = useState<LoraModelInfo[]>([]);
  const [sdcppReady, setSdcppReady] = useState(false);
  const [accelLabel, setAccelLabel] = useState("CPU");

  const [model, setModel] = useState(defaultModel || "cloud-flux-trial");
  const [width, setWidth] = useState(512);
  const [height, setHeight] = useState(512);
  const [batchCount, setBatchCount] = useState(1);

  // Stable Diffusion Pro Sampling & Pipeline State
  const [steps, setSteps] = useState(20);
  const [cfgScale, setCfgScale] = useState(7.0);
  const [sampler, setSampler] = useState("auto");
  const [scheduler, setScheduler] = useState("karras");
  const [clipSkip, setClipSkip] = useState(-1);
  const [seed, setSeed] = useState(-1);
  const [hiresFix, setHiresFix] = useState(false);
  const [hiresScale, setHiresScale] = useState(1.5);
  const [hiresStrength, setHiresStrength] = useState(0.55);
  const [hiresUpscaler, setHiresUpscaler] = useState("Latent");
  const [tiling, setTiling] = useState(false);

  // Img2Img & Inpaint Mask Painter State
  const [strength, setStrength] = useState(0.65);
  const [refImage, setRefImage] = useState<string | null>(null);
  const [refImgDim, setRefImgDim] = useState<{ w: number; h: number }>({ w: 512, h: 512 });
  const [brushSize, setBrushSize] = useState(32);
  const [strokes, setStrokes] = useState<BrushStroke[]>([]);
  const [isDrawing, setIsDrawing] = useState(false);
  const [maskDataUrl, setMaskDataUrl] = useState<string | null>(null);
  const maskCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // PNG Info Inspector State
  const [pngPreviewUrl, setPngPreviewUrl] = useState<string | null>(null);
  const [pngInfo, setPngInfo] = useState<PngInfoResult | null>(null);
  const [parsingPng, setParsingPng] = useState(false);

  // Magic Prompt & Generation State
  const [expandingPrompt, setExpandingPrompt] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [loading, setLoading] = useState(false);
  const [gallery, setGallery] = useState<GeneratedImage[]>([]);
  const [latestBatch, setLatestBatch] = useState<GeneratedImage[]>([]);
  const [batchGridView, setBatchGridView] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const promptRef = useRef<HTMLTextAreaElement | null>(null);

  // Inline 1-click download state
  const [dlTask, setDlTask] = useState<DownloadTask | null>(null);

  const refreshEngineStatus = useCallback(async () => {
    try {
      const [st, dls] = await Promise.all([api.getImageStatus(), api.listDownloads()]);
      setSdcppReady(st.sdcpp_ready);
      const vk = st.devices.find((d) => d.id.toLowerCase().startsWith("vulkan"));
      setAccelLabel(vk ? `Vulkan (${vk.name})` : st.devices[0]?.name || "CPU");

      const ckptNames = st.installed_checkpoints.map((c) => c.name);
      setInstalledCkpts(ckptNames);
      setInstalledLoras(st.installed_loras || []);
      if (ckptNames.length > 0) {
        setModel((curr) => (curr === "cloud-flux-trial" || !curr ? ckptNames[0] : curr));
      }

      const activeImgDl = dls.find(
        (d) =>
          (d.filename.toLowerCase().includes("dreamshaper") ||
            d.filename.toLowerCase().includes("turbo") ||
            d.filename.toLowerCase().includes("lora") ||
            d.filename.toLowerCase().includes("counterfeit") ||
            d.filename.toLowerCase().includes("absolutereality")) &&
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
    if (defaultModel) {
      const matchedLora = installedLoras.find((l) => l.name === defaultModel);
      if (matchedLora) {
        const tag = `<lora:${matchedLora.stem}:0.8>`;
        setPrompt((p) => (p.includes(`<lora:${matchedLora.stem}:`) ? p : `${p.trim()} ${tag}`));
      } else if (installedCkpts.includes(defaultModel)) {
        setModel(defaultModel);
      }
    }
  }, [defaultModel, installedCkpts, installedLoras]);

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
          notify("ok", "Stable Diffusion 权重下载完成", "已自动载入本地引擎列表！");
          void refreshEngineStatus();
        }
      });
    }, 900);
    return () => clearInterval(timer);
  }, [dlTask, notify, refreshEngineStatus]);

  // Redraw visible translucent emerald mask & bake black/white PNG mask whenever strokes change
  useEffect(() => {
    const canvas = maskCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "rgba(16, 185, 129, 0.62)";

    for (const s of strokes) {
      if (s.points.length === 0) continue;
      ctx.lineWidth = s.size;
      ctx.beginPath();
      ctx.moveTo(s.points[0].x, s.points[0].y);
      for (let i = 1; i < s.points.length; i++) {
        ctx.lineTo(s.points[i].x, s.points[i].y);
      }
      if (s.points.length === 1) {
        ctx.lineTo(s.points[0].x + 0.1, s.points[0].y + 0.1);
      }
      ctx.stroke();
    }

    if (strokes.length === 0) {
      setMaskDataUrl(null);
      return;
    }

    // Bake binary black/white mask offscreen for sd-cli --mask (white = repaint region)
    const off = document.createElement("canvas");
    off.width = canvas.width;
    off.height = canvas.height;
    const octx = off.getContext("2d");
    if (octx) {
      octx.fillStyle = "#000000";
      octx.fillRect(0, 0, off.width, off.height);
      octx.lineCap = "round";
      octx.lineJoin = "round";
      octx.strokeStyle = "#ffffff";
      for (const s of strokes) {
        if (s.points.length === 0) continue;
        octx.lineWidth = s.size;
        octx.beginPath();
        octx.moveTo(s.points[0].x, s.points[0].y);
        for (let i = 1; i < s.points.length; i++) {
          octx.lineTo(s.points[i].x, s.points[i].y);
        }
        if (s.points.length === 1) {
          octx.lineTo(s.points[0].x + 0.1, s.points[0].y + 0.1);
        }
        octx.stroke();
      }
      setMaskDataUrl(off.toDataURL("image/png"));
    }
  }, [strokes, refImgDim]);

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = maskCanvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / Math.max(1, rect.width);
    const scaleY = canvas.height / Math.max(1, rect.height);
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDrawing(true);
    const pt = getCanvasPoint(e);
    const scaledBrush = Math.max(8, Math.round((brushSize / 320) * refImgDim.w));
    setStrokes((prev) => [...prev, { size: scaledBrush, points: [pt] }]);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawing) return;
    const pt = getCanvasPoint(e);
    setStrokes((prev) => {
      if (prev.length === 0) return prev;
      const copy = [...prev];
      const last = copy[copy.length - 1];
      copy[copy.length - 1] = { ...last, points: [...last.points, pt] };
      return copy;
    });
  };

  const handlePointerUp = () => {
    setIsDrawing(false);
  };

  const loadRefDataUrl = (dataUrl: string) => {
    const im = new Image();
    im.onload = () => {
      setRefImgDim({ w: im.naturalWidth || 512, h: im.naturalHeight || 512 });
    };
    im.src = dataUrl;
    setRefImage(dataUrl);
    setStrokes([]);
    setMaskDataUrl(null);
  };

  const readFileAsDataUrl = (file: File, forPngInfo = false) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== "string") return;
      if (forPngInfo) {
        setPngPreviewUrl(reader.result);
        setParsingPng(true);
        void api
          .inspectPngInfo(reader.result)
          .then((info) => {
            setPngInfo(info);
            if (info.has_metadata) {
              notify("ok", "已成功提取 Stable Diffusion 生成咒语参数");
            } else {
              notify("warn", "该图片未包含 SD 咒语元数据", "仅原始 PNG 文件保留完整生成参数。");
            }
          })
          .catch((err) => notify("err", "解析 PNG 失败", String(err)))
          .finally(() => setParsingPng(false));
      } else {
        loadRefDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleOneClickDownloadLocalSd = async (
    repo = "Lykon/dreamshaper-8-lcm",
    filename = "DreamShaper8_LCM.safetensors",
    label = "DreamShaper8-LCM (1.99 GB)"
  ) => {
    try {
      const task = await api.startHfDownload(repo, filename, "https://hf-mirror.com");
      setDlTask(task);
      notify("info", `已开始高速下载 ${label}`, "支持国内镜像断点续传，完成后自动载入。");
    } catch (err) {
      notify("err", "创建下载任务失败", String(err));
    }
  };

  const handleMagicExpand = async () => {
    if (expandingPrompt) return;
    setExpandingPrompt(true);
    try {
      const res = await api.magicPrompt(prompt, stylePreset);
      setPrompt(res.prompt);
      if (res.negative_prompt) {
        setNegativePrompt(res.negative_prompt);
      }
      notify("ok", "AI 咒语扩写完成", "已自动补充构图、镜头景深与高质量光影 Tag。");
    } catch (err) {
      notify("err", "咒语扩写失败", String(err));
    } finally {
      setExpandingPrompt(false);
    }
  };

  // Classic SD WebUI Ctrl + ArrowUp / ArrowDown keyword weight shortcut: (word:1.1)
  const handlePromptKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      void handleGenerate();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      const el = promptRef.current;
      if (!el) return;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      if (start === end) return;
      e.preventDefault();

      const selected = prompt.slice(start, end).trim();
      if (!selected) return;
      const delta = e.key === "ArrowUp" ? 0.1 : -0.1;
      const match = selected.match(/^\((.+):([0-9.]+)\)$/);
      let replacement = "";
      if (match) {
        const nextW = Math.max(0.1, Math.min(2.0, parseFloat(match[2]) + delta));
        replacement = Math.abs(nextW - 1.0) < 0.03 ? match[1] : `(${match[1]}:${nextW.toFixed(1)})`;
      } else {
        const nextW = Math.max(0.1, Math.min(2.0, 1.0 + delta));
        replacement = `(${selected}:${nextW.toFixed(1)})`;
      }
      const nextPrompt = prompt.slice(0, start) + replacement + prompt.slice(end);
      setPrompt(nextPrompt);
      requestAnimationFrame(() => {
        el.focus();
        el.setSelectionRange(start, start + replacement.length);
      });
    }
  };

  const toggleLoraTag = (lora: LoraModelInfo) => {
    const regex = new RegExp(`<lora:${lora.stem}:[0-9.]+>`, "gi");
    if (regex.test(prompt)) {
      setPrompt((p) => p.replace(regex, "").replace(/\s{2,}/g, " ").trim());
    } else {
      setPrompt((p) => `${p.trim()} <lora:${lora.stem}:0.8>`);
    }
  };

  const updateLoraWeight = (lora: LoraModelInfo, weight: number) => {
    const regex = new RegExp(`<lora:${lora.stem}:[0-9.]+>`, "gi");
    const tag = `<lora:${lora.stem}:${weight.toFixed(1)}>`;
    if (regex.test(prompt)) {
      setPrompt((p) => p.replace(regex, tag));
    } else {
      setPrompt((p) => `${p.trim()} ${tag}`);
    }
  };

  const getActiveLoraWeight = (stem: string): number | null => {
    const m = prompt.match(new RegExp(`<lora:${stem}:([0-9.]+)>`, "i"));
    return m ? parseFloat(m[1]) : null;
  };

  const handleApplyPngInfoToStudio = () => {
    if (!pngInfo) return;
    if (pngInfo.prompt) setPrompt(pngInfo.prompt);
    if (pngInfo.negative_prompt) setNegativePrompt(pngInfo.negative_prompt);
    if (pngInfo.steps > 0) setSteps(Math.min(50, Math.max(4, pngInfo.steps)));
    if (pngInfo.cfg_scale > 0) setCfgScale(Math.min(18, Math.max(1, pngInfo.cfg_scale)));
    if (pngInfo.seed >= 0) setSeed(pngInfo.seed);
    if (pngInfo.sampler && pngInfo.sampler !== "auto") setSampler(pngInfo.sampler);
    if (pngInfo.scheduler && pngInfo.scheduler !== "auto") setScheduler(pngInfo.scheduler);
    if (pngInfo.clip_skip > 0) setClipSkip(pngInfo.clip_skip);
    if (pngInfo.width >= 256 && pngInfo.height >= 256) {
      setWidth(Math.min(1024, Math.round(pngInfo.width / 64) * 64));
      setHeight(Math.min(1024, Math.round(pngInfo.height / 64) * 64));
    }
    if (pngInfo.model && installedCkpts.includes(pngInfo.model)) {
      setModel(pngInfo.model);
    }
    setMode("txt2img");
    notify("ok", "已一键回填全套 Stable Diffusion 参数", "可直接点击生成或微调种子与提示词。");
  };

  const handleGenerate = async () => {
    if (!prompt.trim() || loading) return;
    if ((mode === "img2img" || mode === "inpaint") && !refImage) {
      notify("warn", "请先上传或从画廊选择一张底图");
      return;
    }
    if (mode === "inpaint" && !maskDataUrl) {
      notify("warn", "请先用画笔在底图上涂抹需要局部重绘的区域");
      return;
    }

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
        batch_count: batchCount,
        sampler,
        scheduler,
        clip_skip: clipSkip,
        style_preset: stylePreset,
        hires_fix: mode === "txt2img" ? hiresFix : false,
        hires_scale: hiresScale,
        hires_strength: hiresStrength,
        hires_upscaler: hiresUpscaler,
        tiling,
        init_image_base64: mode === "img2img" || mode === "inpaint" ? refImage : null,
        mask_image_base64: mode === "inpaint" ? maskDataUrl : null,
        strength,
      });

      const items =
        created.batch_items && created.batch_items.length > 0 ? created.batch_items : [created];
      setLatestBatch(items);
      setBatchGridView(items.length > 1);
      setGallery((prev) => [...items, ...prev]);
      setSelectedId(items[0].id);
      notify(
        "ok",
        items.length > 1 ? `已完成 ${items.length} 张抽卡连抽` : "Stable Diffusion 图像生成完成",
        `${items[0].width}×${items[0].height} · Seed ${items[0].seed} · ${items[0].engine}`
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
      setLatestBatch([up]);
      setBatchGridView(false);
      setGallery((prev) => [up, ...prev]);
      setSelectedId(up.id);
      notify("ok", "2x 高清超分放大完成", `输出分辨率 ${up.width}×${up.height}`);
    } catch (err) {
      notify("err", "高清放大失败", String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleSendImageToMode = async (img: GeneratedImage, targetMode: "img2img" | "inpaint") => {
    try {
      const resp = await fetch(mediaUrl(img.url));
      const blob = await resp.blob();
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === "string") {
          loadRefDataUrl(reader.result);
          setMode(targetMode);
          notify(
            "info",
            targetMode === "inpaint" ? "已送入局部涂抹重绘" : "已载入为图生图底图",
            targetMode === "inpaint"
              ? "请在左侧底图上涂抹想要修改的局部区域，并输入新描述词。"
              : "可调整重绘幅度并修改提示词进行风格二创。"
          );
        }
      };
      reader.readAsDataURL(blob);
    } catch {
      notify("warn", "无法读取该图像作为参考图");
    }
  };

  const handleDelete = async (id: string) => {
    await api.deleteImage(id);
    const next = gallery.filter((g) => g.id !== id);
    setGallery(next);
    setLatestBatch((prev) => prev.filter((g) => g.id !== id));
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

  const validLocalChoices = useMemo(() => {
    const loraNames = new Set(installedLoras.map((l) => l.name));
    return Array.from(new Set([...installedCkpts, ...localModels])).filter(
      (n) => !loraNames.has(n) && !n.toLowerCase().includes("lora")
    );
  }, [installedCkpts, installedLoras, localModels]);

  return (
    <div className="page">
      <header className="page-header">
        <div className="page-header__lead">
          <span className="page-header__title">Stable Diffusion 绘图工作台</span>
          <span className="page-header__sep" />
          <span className="page-header__desc">
            文生图 · 图生图 · 局部涂抹重绘 · LoRA 挂载 · Hires 高清修复 · PNG 咒语解析
          </span>
        </div>
        <div className="page-header__actions">
          <span className={`tag ${comfyOnline || sdcppReady ? "tag--ok" : ""}`}>
            <span className={`dot ${comfyOnline || sdcppReady ? "dot--ok dot--pulse" : "dot--off"}`} />
            {comfyOnline
              ? "ComfyUI 管线在线"
              : sdcppReady
              ? `内置 SD 引擎 · ${accelLabel}`
              : "在线免配通道"}
          </span>
          {installedLoras.length > 0 && (
            <span className="tag tag--brand num">{installedLoras.length} 个 LoRA</span>
          )}
          <span className="tag num">{gallery.length} 张作品</span>
        </div>
      </header>

      <div className="studio">
        {/* Left Stable Diffusion Pro Inspector */}
        <aside className="studio__panel">
          <div className="studio__panel-body">
            {/* 4-Mode Stable Diffusion Switcher */}
            <div className="seg seg--block">
              <button
                className={`seg__item ${mode === "txt2img" ? "is-active" : ""}`}
                onClick={() => setMode("txt2img")}
                title="文本生成图像 (txt2img)"
              >
                <Sparkles size={12.5} /> 文生图
              </button>
              <button
                className={`seg__item ${mode === "img2img" ? "is-active" : ""}`}
                onClick={() => setMode("img2img")}
                title="参考图重绘 (img2img)"
              >
                <ImagePlus size={12.5} /> 图生图
              </button>
              <button
                className={`seg__item ${mode === "inpaint" ? "is-active" : ""}`}
                onClick={() => setMode("inpaint")}
                title="画笔涂抹局部重绘 (Inpaint)"
              >
                <Brush size={12.5} /> 局部重绘
              </button>
              <button
                className={`seg__item ${mode === "pnginfo" ? "is-active" : ""}`}
                onClick={() => setMode("pnginfo")}
                title="读取任意 SD 原图内嵌咒语与采样参数 (PNG Info)"
              >
                <FileSearch size={12.5} /> 咒语解析
              </button>
            </div>

            {/* MODE 4: PNG Info Metadata Inspector */}
            {mode === "pnginfo" ? (
              <div className="stack stack--16">
                <div className="panel-section">
                  <div className="row row--between">
                    <span className="panel-section__title">拖入 SD 原图提取完整咒语参数</span>
                    {pngPreviewUrl && (
                      <button
                        className="btn btn--ghost btn--xs"
                        onClick={() => {
                          setPngPreviewUrl(null);
                          setPngInfo(null);
                        }}
                      >
                        清空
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
                      if (f) readFileAsDataUrl(f, true);
                    }}
                  >
                    {pngPreviewUrl ? (
                      <img src={pngPreviewUrl} alt="PNG 预览" className="dropzone__img" />
                    ) : (
                      <>
                        <FileSearch size={20} />
                        <span>拖入 PNG 原图（支持 WebUI / Civitai / ComfyUI / 本软件）</span>
                        <span className="t-11 fg-3">自动解析正负向咒语、采样器、Seed 与模型信息</span>
                      </>
                    )}
                    <input
                      type="file"
                      accept="image/png,image/*"
                      hidden
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) readFileAsDataUrl(f, true);
                      }}
                    />
                  </label>
                </div>

                {parsingPng && (
                  <div className="card card--pad row">
                    <Loader2 size={15} className="spin" />
                    <span className="t-12 fg-2">正在解析 PNG 内嵌生成元数据…</span>
                  </div>
                )}

                {pngInfo && (
                  <div className="card card--pad stack stack--12">
                    <div className="row row--between">
                      <span className="h3">解析结果</span>
                      <span className={`tag ${pngInfo.has_metadata ? "tag--ok" : "tag--warn"}`}>
                        {pngInfo.has_metadata ? "已识别 SD 咒语" : "无内嵌参数"}
                      </span>
                    </div>

                    {pngInfo.has_metadata ? (
                      <>
                        <div className="field">
                          <span className="field__label">正向提示词 (Prompt)</span>
                          <div
                            className="t-12 mono"
                            style={{
                              padding: "8px 10px",
                              borderRadius: 8,
                              background: "var(--bg-1)",
                              border: "1px solid var(--line-1)",
                              maxHeight: 110,
                              overflowY: "auto",
                              wordBreak: "break-word",
                            }}
                          >
                            {pngInfo.prompt || "—"}
                          </div>
                        </div>

                        {pngInfo.negative_prompt && (
                          <div className="field">
                            <span className="field__label">负向提示词 (Negative)</span>
                            <div
                              className="t-12 mono fg-3"
                              style={{
                                padding: "8px 10px",
                                borderRadius: 8,
                                background: "var(--bg-1)",
                                border: "1px solid var(--line-1)",
                                maxHeight: 80,
                                overflowY: "auto",
                                wordBreak: "break-word",
                              }}
                            >
                              {pngInfo.negative_prompt}
                            </div>
                          </div>
                        )}

                        <div className="row row--wrap row--gap-4">
                          <span className="tag tag--mono">
                            {pngInfo.width}×{pngInfo.height}
                          </span>
                          <span className="tag tag--mono">Steps {pngInfo.steps}</span>
                          <span className="tag tag--mono">CFG {pngInfo.cfg_scale}</span>
                          {pngInfo.seed >= 0 && (
                            <span className="tag tag--mono">Seed {pngInfo.seed}</span>
                          )}
                          {pngInfo.sampler && (
                            <span className="tag tag--mono">{pngInfo.sampler}</span>
                          )}
                          {pngInfo.model && <span className="tag tag--brand">{pngInfo.model}</span>}
                        </div>

                        <button
                          className="btn btn--primary btn--block"
                          onClick={handleApplyPngInfoToStudio}
                        >
                          <Check size={14} />
                          <span>一键复刻全套参数去生图</span>
                        </button>
                      </>
                    ) : (
                      <div className="t-12 fg-3">
                        该图像可能经过社交软件压缩（如微信/网页转存），原始 PNG 文本块已被剥离。建议直接保存未经压缩的原始 PNG 文件。
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <>
                {/* Img2Img OR Interactive Inpaint Mask Editor */}
                {(mode === "img2img" || mode === "inpaint") && (
                  <div className="panel-section">
                    <div className="row row--between">
                      <span className="panel-section__title">
                        {mode === "inpaint" ? "涂抹局部重绘区域（绿色为重绘区）" : "参考底图"}
                      </span>
                      {refImage && (
                        <div className="row row--gap-4">
                          {mode === "inpaint" && strokes.length > 0 && (
                            <>
                              <button
                                className="btn btn--ghost btn--xs"
                                onClick={() => setStrokes((s) => s.slice(0, -1))}
                                title="撤销上一笔"
                              >
                                <RotateCcw size={11.5} /> 撤销
                              </button>
                              <button
                                className="btn btn--ghost btn--xs"
                                onClick={() => setStrokes([])}
                                title="清空所有涂抹蒙版"
                              >
                                <Eraser size={11.5} /> 清空
                              </button>
                            </>
                          )}
                          <button
                            className="btn btn--ghost btn--xs"
                            onClick={() => {
                              setRefImage(null);
                              setStrokes([]);
                              setMaskDataUrl(null);
                            }}
                          >
                            换图
                          </button>
                        </div>
                      )}
                    </div>

                    {mode === "inpaint" && refImage ? (
                      <div className="stack stack--12">
                        <div className="inpaint-stage">
                          <img src={refImage} alt="待重绘底图" />
                          <canvas
                            ref={maskCanvasRef}
                            width={refImgDim.w}
                            height={refImgDim.h}
                            onPointerDown={handlePointerDown}
                            onPointerMove={handlePointerMove}
                            onPointerUp={handlePointerUp}
                            onPointerCancel={handlePointerUp}
                          />
                        </div>
                        <div className="field">
                          <div className="field__label">
                            <span>画笔粗细</span>
                            <span className="field__value">{brushSize}px</span>
                          </div>
                          <input
                            type="range"
                            className="range"
                            min="10"
                            max="80"
                            step="2"
                            style={{ ["--pct" as string]: `${((brushSize - 10) / 70) * 100}%` }}
                            value={brushSize}
                            onChange={(e) => setBrushSize(Number(e.target.value))}
                          />
                        </div>
                      </div>
                    ) : (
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
                            <span>
                              {mode === "inpaint"
                                ? "上传底图后即可用鼠标直接涂抹局部重绘区域"
                                : "拖拽图片到此处，或点击上传底图"}
                            </span>
                            <span className="t-11 fg-3">也可在右侧画廊作品上点击「局部重绘 / 参考重绘」</span>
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
                    )}

                    <div className="field">
                      <div className="field__label">
                        <span>重绘幅度 (Denoising Strength)</span>
                        <span className="field__value">{strength.toFixed(2)}</span>
                      </div>
                      <input
                        type="range"
                        className="range"
                        min="0.15"
                        max="0.95"
                        step="0.05"
                        style={{ ["--pct" as string]: `${((strength - 0.15) / 0.8) * 100}%` }}
                        value={strength}
                        onChange={(e) => setStrength(parseFloat(e.target.value))}
                      />
                    </div>
                  </div>
                )}

                {/* Checkpoint Selector */}
                <div className="field">
                  <div className="field__label">
                    <span>Stable Diffusion 大模型 (Checkpoint)</span>
                    {validLocalChoices.length > 0 ? (
                      <span className="tag tag--ok">本地离线</span>
                    ) : (
                      <span className="tag tag--warn">免配云端通道</span>
                    )}
                  </div>
                  <select
                    className="select"
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                  >
                    {validLocalChoices.map((m) => (
                      <option key={m} value={m}>
                        [本地 SD] {m}
                      </option>
                    ))}
                    <option value="cloud-flux-trial">[免配体验] FLUX.1 在线实时引擎</option>
                  </select>
                </div>

                {/* Prompt Box with AI Magic Expand & Weight Adjustment */}
                <div className="panel-section">
                  <div className="row row--between">
                    <span className="panel-section__title">正向提示词 (Prompt)</span>
                    <div className="row row--gap-4">
                      <button
                        className="btn btn--xs"
                        style={{
                          borderColor: "var(--brand-line)",
                          color: "var(--brand-fg)",
                          background: "var(--brand-soft)",
                        }}
                        disabled={expandingPrompt}
                        onClick={() => void handleMagicExpand()}
                        title="用本地 AI 将简短中文扩写为专业级 Stable Diffusion 咒语"
                      >
                        {expandingPrompt ? (
                          <Loader2 size={11.5} className="spin" />
                        ) : (
                          <Sparkles size={11.5} />
                        )}
                        <span>AI 扩写咒语</span>
                      </button>
                      <button className="btn btn--ghost btn--xs" onClick={handleRandomPrompt}>
                        <Wand2 size={12} /> 灵感
                      </button>
                    </div>
                  </div>

                  <div className="prompt-box">
                    <textarea
                      ref={promptRef}
                      placeholder="直接用中文或英文描述画面（选中文字按 Ctrl+↑/↓ 可像 SD WebUI 一样增减 (词条:1.2) 权重）…"
                      value={prompt}
                      onChange={(e) => setPrompt(e.target.value)}
                      onKeyDown={handlePromptKeyDown}
                    />
                    <div className="prompt-box__foot">
                      <span>选中词条 Ctrl+↑/↓ 调权重</span>
                      <span>Ctrl + Enter 生成</span>
                    </div>
                  </div>
                </div>

                {/* 10 Master SD Style Presets */}
                <div className="panel-section">
                  <div className="row row--between">
                    <span className="panel-section__title">大师画风流派预设 (Styles)</span>
                    <span className="t-11 fg-3">自动注入专业正负向画风词</span>
                  </div>
                  <div className="style-grid">
                    {STYLE_PRESETS.map((sp) => (
                      <button
                        key={sp.id}
                        className={`style-pill ${stylePreset === sp.id ? "is-active" : ""}`}
                        onClick={() => setStylePreset(sp.id)}
                      >
                        <span>{sp.label}</span>
                        <span className="t-11 fg-3 mono">{sp.tag}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Aspect Ratio & Batch Count (抽卡张数) */}
                <div className="panel-section">
                  <div className="row row--between">
                    <span className="panel-section__title">画幅比例与抽卡张数</span>
                    <span className="t-11 fg-3 mono num">
                      {width} × {height}
                      {hiresFix && mode === "txt2img"
                        ? ` → ${Math.round(width * hiresScale)}×${Math.round(height * hiresScale)}`
                        : ""}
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

                  <div className="row row--between" style={{ marginTop: 4 }}>
                    <span className="t-12 fg-2">单次连抽张数 (Batch Count)</span>
                    <div className="seg">
                      {[1, 2, 4].map((n) => (
                        <button
                          key={n}
                          className={`seg__item ${batchCount === n ? "is-active" : ""}`}
                          onClick={() => setBatchCount(n)}
                        >
                          {n} 张
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Collapsible LoRA Weights Drawer */}
                <details className="collapse">
                  <summary>
                    <span className="row row--gap-4">
                      <Layers size={13.5} />
                      <span>LoRA 微调模型挂载 ({installedLoras.length})</span>
                    </span>
                    <ChevronDown size={14} className="chev" />
                  </summary>
                  <div className="collapse__body">
                    {installedLoras.length === 0 ? (
                      <div className="stack stack--8">
                        <div className="t-12 fg-3">
                          当前模型目录暂无 LoRA 微调权重（任何放入模型目录的小体积 `.safetensors` LoRA 文件都会自动出现在此处）。
                        </div>
                        <button
                          className="btn btn--sm btn--block"
                          onClick={() =>
                            void handleOneClickDownloadLocalSd(
                              "ByteDance/Hyper-SD",
                              "Hyper-SD15-8steps-lora.safetensors",
                              "Hyper-SD 8步极速增强 LoRA (256 MB)"
                            )
                          }
                        >
                          <Download size={13} />
                          <span>一键下载 Hyper-SD 8步画质加速 LoRA</span>
                        </button>
                      </div>
                    ) : (
                      <div className="stack stack--8">
                        {installedLoras.map((lora) => {
                          const activeW = getActiveLoraWeight(lora.stem);
                          return (
                            <div
                              key={lora.path}
                              className={`lora-chip ${activeW !== null ? "is-active" : ""}`}
                            >
                              <div className="grow" style={{ minWidth: 0 }}>
                                <div className="ellipsis mono t-12" title={lora.name}>
                                  {lora.stem}
                                </div>
                                <div className="t-11 fg-3">{lora.size_mb} MB</div>
                              </div>
                              {activeW !== null && (
                                <input
                                  type="number"
                                  className="input mono"
                                  style={{ width: 62, height: 26, padding: "0 6px" }}
                                  min="0.1"
                                  max="1.6"
                                  step="0.1"
                                  value={activeW}
                                  onChange={(e) =>
                                    updateLoraWeight(lora, parseFloat(e.target.value) || 0.8)
                                  }
                                />
                              )}
                              <button
                                className={`btn btn--xs ${activeW !== null ? "btn--primary" : ""}`}
                                onClick={() => toggleLoraTag(lora)}
                              >
                                {activeW !== null ? "已挂载" : "+ 挂载"}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </details>

                {/* Collapsible Pro SD Sampling, CLIP Skip, Hires.fix & Tiling */}
                <details className="collapse">
                  <summary>
                    <span>专业采样器 · Hires 高清修复 · 负向词</span>
                    <ChevronDown size={14} className="chev" />
                  </summary>
                  <div className="collapse__body">
                    <div className="field">
                      <div className="field__label">
                        <span>负向提示词 (Negative Prompt)</span>
                      </div>
                      <div className="row row--wrap row--gap-4" style={{ marginBottom: 6 }}>
                        {NEGATIVE_PRESETS.map((np) => (
                          <button
                            key={np.label}
                            className="btn btn--xs"
                            onClick={() => setNegativePrompt(np.text)}
                          >
                            {np.label}
                          </button>
                        ))}
                      </div>
                      <textarea
                        className="textarea"
                        style={{ minHeight: 62 }}
                        value={negativePrompt}
                        onChange={(e) => setNegativePrompt(e.target.value)}
                      />
                    </div>

                    <div className="grid grid--2">
                      <div className="field">
                        <span className="field__label">采样方法 (Sampler)</span>
                        <select
                          className="select"
                          value={sampler}
                          onChange={(e) => setSampler(e.target.value)}
                        >
                          {SAMPLER_OPTIONS.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="field">
                        <span className="field__label">调度器 (Scheduler)</span>
                        <select
                          className="select"
                          value={scheduler}
                          onChange={(e) => setScheduler(e.target.value)}
                        >
                          {SCHEDULER_OPTIONS.map((sc) => (
                            <option key={sc.id} value={sc.id}>
                              {sc.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="field">
                      <div className="field__label">
                        <span>采样步数 (Steps · LCM模型自动6步加速)</span>
                        <span className="field__value">{steps}</span>
                      </div>
                      <input
                        type="range"
                        className="range"
                        min="4"
                        max="50"
                        step="1"
                        style={{ ["--pct" as string]: `${((steps - 4) / 46) * 100}%` }}
                        value={steps}
                        onChange={(e) => setSteps(Number(e.target.value))}
                      />
                    </div>

                    <div className="field">
                      <div className="field__label">
                        <span>提示词相关性 (CFG Scale)</span>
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

                    <div className="row row--between">
                      <span className="t-12 fg-2">CLIP 终止层数 (CLIP Skip)</span>
                      <div className="seg">
                        {[
                          { v: -1, l: "自动" },
                          { v: 1, l: "1 (写实)" },
                          { v: 2, l: "2 (二次元)" },
                        ].map((item) => (
                          <button
                            key={item.v}
                            className={`seg__item ${clipSkip === item.v ? "is-active" : ""}`}
                            onClick={() => setClipSkip(item.v)}
                          >
                            {item.l}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Highres. fix (Two-pass Latent/Lanczos upscale refinement) */}
                    {mode === "txt2img" && (
                      <div
                        className="stack stack--10"
                        style={{
                          padding: "10px 12px",
                          borderRadius: 10,
                          border: "1px solid var(--line-1)",
                          background: "var(--bg-1)",
                        }}
                      >
                        <div className="row row--between">
                          <div>
                            <div className="t-12" style={{ fontWeight: 600 }}>
                              高清修复 (Hires. fix)
                            </div>
                            <div className="t-11 fg-3">二次潜空间重绘，消除大图崩坏并强化细节</div>
                          </div>
                          <button
                            className={`btn btn--xs ${hiresFix ? "btn--primary" : ""}`}
                            onClick={() => setHiresFix((v) => !v)}
                          >
                            {hiresFix ? "已开启" : "开启"}
                          </button>
                        </div>

                        {hiresFix && (
                          <>
                            <div className="grid grid--2">
                              <div className="field">
                                <span className="field__label">放大算法</span>
                                <select
                                  className="select"
                                  value={hiresUpscaler}
                                  onChange={(e) => setHiresUpscaler(e.target.value)}
                                >
                                  <option value="Latent">Latent (潜空间重绘)</option>
                                  <option value="Latent (bicubic)">Latent Bicubic</option>
                                  <option value="Lanczos">Lanczos (清晰锐利)</option>
                                </select>
                              </div>
                              <div className="field">
                                <span className="field__label">放大倍率</span>
                                <select
                                  className="select"
                                  value={hiresScale}
                                  onChange={(e) => setHiresScale(Number(e.target.value))}
                                >
                                  <option value={1.5}>1.5x 倍高清</option>
                                  <option value={2.0}>2.0x 倍超清</option>
                                </select>
                              </div>
                            </div>

                            <div className="field">
                              <div className="field__label">
                                <span>高清重绘幅度</span>
                                <span className="field__value">{hiresStrength.toFixed(2)}</span>
                              </div>
                              <input
                                type="range"
                                className="range"
                                min="0.25"
                                max="0.75"
                                step="0.05"
                                style={{
                                  ["--pct" as string]: `${((hiresStrength - 0.25) / 0.5) * 100}%`,
                                }}
                                value={hiresStrength}
                                onChange={(e) => setHiresStrength(Number(e.target.value))}
                              />
                            </div>
                          </>
                        )}
                      </div>
                    )}

                    <div className="row row--between">
                      <div>
                        <div className="t-12 fg-2">无缝平铺贴图 (Seamless Tiling)</div>
                        <div className="t-11 fg-3">生成四方连续可无缝拼接的材质与图案</div>
                      </div>
                      <button
                        className={`btn btn--xs ${tiling ? "btn--primary" : ""}`}
                        onClick={() => setTiling((v) => !v)}
                      >
                        {tiling ? "已开启" : "关闭"}
                      </button>
                    </div>

                    <div className="field">
                      <div className="field__label">
                        <span>随机种子 (Seed · -1 为每次随机)</span>
                      </div>
                      <div className="row">
                        <input
                          type="number"
                          className="input mono"
                          value={seed}
                          onChange={(e) => setSeed(Number(e.target.value))}
                        />
                        {activeImage && (
                          <button
                            className="btn btn--icon"
                            title={`锁定当前主舞台作品 Seed (${activeImage.seed})`}
                            onClick={() => {
                              setSeed(activeImage.seed);
                              notify("info", `已锁定种子 ${activeImage.seed}`);
                            }}
                          >
                            <Lock size={14} />
                          </button>
                        )}
                        <button
                          className="btn btn--icon"
                          title="重置为随机种子 (-1)"
                          onClick={() => setSeed(-1)}
                        >
                          <Dices size={15} />
                        </button>
                      </div>
                    </div>
                  </div>
                </details>
              </>
            )}
          </div>

          {mode !== "pnginfo" && (
            <div className="studio__panel-foot">
              <button
                className="btn btn--primary btn--lg btn--block"
                disabled={loading || !prompt.trim()}
                onClick={() => void handleGenerate()}
              >
                {loading ? <Loader2 size={16} className="spin" /> : <Sparkles size={16} />}
                <span>
                  {loading
                    ? batchCount > 1
                      ? `正在连续绘制 ${batchCount} 张画面…`
                      : "正在绘制画面…"
                    : mode === "inpaint"
                    ? "立即执行局部重绘"
                    : mode === "img2img"
                    ? "立即执行图生图重绘"
                    : batchCount > 1
                    ? `立即生成 ${batchCount} 张图像 (抽卡)`
                    : "立即生成图像"}
                </span>
              </button>
            </div>
          )}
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
                      ? `正在高速下载 Stable Diffusion 模型 ${dlTask.filename} (${dlTask.progress}%${
                          dlTask.speed_mbps > 0 ? ` · ${dlTask.speed_mbps} MB/s` : ""
                        })`
                      : "下载本地 Stable Diffusion 权重后，即可解锁本机 Vulkan 无限次离线出图、局部重绘与 LoRA 挂载"}
                  </div>
                  {dlTask && dlTask.status === "downloading" ? (
                    <div className="progress" style={{ marginTop: 8 }}>
                      <div className="progress__bar" style={{ width: `${dlTask.progress}%` }} />
                    </div>
                  ) : (
                    <div className="banner__desc">
                      当前未检测到本地 SD 底模（已自动启用免配在线通道）。推荐一键下载 1.99 GB 极速版
                      DreamShaper8-LCM（核显/CPU 6 步快速出图），或前往「模型与系统」下载超写实 / 二次元大模型。
                    </div>
                  )}
                </div>
                {(!dlTask || dlTask.status !== "downloading") && (
                  <button
                    className="btn btn--primary btn--sm"
                    onClick={() => void handleOneClickDownloadLocalSd()}
                  >
                    <Download size={13.5} />
                    <span>一键下载 SD 底模 (1.99 GB)</span>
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
                    {model === "cloud-flux-trial" ? "免配体验引擎" : `本地 ${accelLabel} SD 引擎`}{" "}
                    渲染 {batchCount > 1 ? `${batchCount} 张 ` : ""}
                    {width} × {height}
                    {hiresFix && mode === "txt2img" ? ` (Hires ${hiresScale}x)` : ""} 画面…
                  </span>
                </div>
              ) : batchGridView && latestBatch.length > 1 ? (
                <>
                  <div className="stage__meta">
                    <span className="tag tag--brand">
                      连抽对比 ({latestBatch.length} 张) · 点击任意单张可放大细看
                    </span>
                    <button
                      className="btn btn--xs"
                      onClick={() => setBatchGridView(false)}
                    >
                      切换单图视图
                    </button>
                  </div>
                  <div className="batch-grid">
                    {latestBatch.map((bImg) => (
                      <div
                        key={bImg.id}
                        className={`batch-tile ${activeImage?.id === bImg.id ? "is-active" : ""}`}
                        onClick={() => {
                          setSelectedId(bImg.id);
                          setBatchGridView(false);
                        }}
                      >
                        <img src={mediaUrl(bImg.url)} alt={bImg.prompt} />
                        <span className="batch-tile__badge">Seed {bImg.seed}</span>
                      </div>
                    ))}
                  </div>
                </>
              ) : activeImage ? (
                <>
                  <div className="stage__meta">
                    <span className="tag tag--mono">
                      {activeImage.width}×{activeImage.height}
                    </span>
                    <span
                      className="tag tag--mono"
                      style={{ cursor: "pointer" }}
                      title="点击锁定该 Seed 到左侧面板"
                      onClick={() => {
                        setSeed(activeImage.seed);
                        notify("ok", `已锁定 Seed: ${activeImage.seed}`);
                      }}
                    >
                      Seed {activeImage.seed}
                    </span>
                    {activeImage.sampler && activeImage.sampler !== "auto" && (
                      <span className="tag tag--mono">{activeImage.sampler}</span>
                    )}
                    <span
                      className={`tag ${
                        activeImage.engine.startsWith("sdcpp") || activeImage.engine === "comfyui"
                          ? "tag--ok"
                          : "tag--brand"
                      }`}
                    >
                      {activeImage.engine === "sdcpp_vulkan"
                        ? "SD Vulkan 硬件加速"
                        : activeImage.engine === "sdcpp_cpu"
                        ? "SD 本地 CPU"
                        : activeImage.engine === "cloud_flux_trial"
                        ? "FLUX 免配生成"
                        : activeImage.engine}
                    </span>
                    {latestBatch.length > 1 && (
                      <button
                        className="btn btn--xs"
                        onClick={() => setBatchGridView(true)}
                        title="返回四宫格抽卡对比视图"
                      >
                        <Grid2X2 size={12} />
                        <span>抽卡对比 ({latestBatch.length})</span>
                      </button>
                    )}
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
                      title="2x 高清超分放大"
                    >
                      <ZoomIn size={13.5} />
                      <span>2x 放大</span>
                    </button>
                    <button
                      className="btn btn--ghost btn--sm"
                      onClick={() => void handleSendImageToMode(activeImage, "inpaint")}
                      title="送入局部涂抹重绘修改细节"
                    >
                      <Brush size={13.5} />
                      <span>局部重绘</span>
                    </button>
                    <button
                      className="btn btn--ghost btn--sm"
                      onClick={() => void handleSendImageToMode(activeImage, "img2img")}
                      title="作为图生图参考底图重绘"
                    >
                      <ImagePlus size={13.5} />
                      <span>图生图</span>
                    </button>
                    <button
                      className="btn btn--ghost btn--sm"
                      onClick={() => {
                        setSeed(activeImage.seed);
                        notify("ok", `已锁定种子 ${activeImage.seed}`);
                      }}
                      title="锁定此图随机种子"
                    >
                      <Lock size={13.5} />
                    </button>
                    <button
                      className="btn btn--ghost btn--sm"
                      onClick={() => {
                        void navigator.clipboard.writeText(activeImage.prompt);
                        notify("ok", "已复制画面提示词");
                      }}
                      title="复制正向咒语"
                    >
                      <Copy size={13.5} />
                    </button>
                    <button
                      className="btn btn--ghost btn--sm"
                      onClick={() => setLightboxOpen(true)}
                      title="全屏灯箱检视"
                    >
                      <Maximize2 size={13.5} />
                    </button>
                    <a
                      className="btn btn--ghost btn--sm"
                      href={mediaUrl(activeImage.url)}
                      download={activeImage.file_name}
                      title="下载内嵌完整 SD 咒语元数据的 PNG 原图"
                    >
                      <Download size={13.5} />
                    </a>
                    <button
                      className="btn btn--ghost btn--sm btn--danger"
                      onClick={() => void handleDelete(activeImage.id)}
                      title="删除作品"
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
                  <div className="empty__title">Stable Diffusion 画布已就绪</div>
                  <div className="empty__desc">
                    选择画风流派或输入中文想法，可点击「AI 扩写咒语」一键补全专业光影细节，按 Ctrl + Enter 立即绘制。
                  </div>
                </div>
              )}
            </div>

            {/* Thumbnail History Grid */}
            {gallery.length > 0 && (
              <section>
                <div className="section-head">
                  <div>
                    <div className="section-head__title">本地作品画廊（自动内嵌 SD 咒语元数据）</div>
                    <div className="section-head__desc">
                      保存的每张 PNG 原图均自动写入 A1111 标准参数块，随时可拖入「咒语解析」一键复刻
                    </div>
                  </div>
                </div>

                <div className="gallery">
                  {gallery.map((item) => (
                    <div
                      key={item.id}
                      className={`gallery__item ${activeImage?.id === item.id ? "is-active" : ""}`}
                      onClick={() => {
                        setSelectedId(item.id);
                        setBatchGridView(false);
                      }}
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
