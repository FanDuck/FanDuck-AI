import React, { useEffect, useMemo, useState } from "react";
import {
  Download,
  Film,
  ImagePlus,
  Loader2,
  Play,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
} from "lucide-react";
import { api, mediaUrl } from "../services/api";
import type { VideoJob } from "../types";
import { useToast } from "./Toast";

interface VideoViewProps {
  defaultModel?: string;
  localModels?: string[];
  comfyOnline: boolean;
}

const VIDEO_RATIOS = [
  { label: "16:9 横屏", w: 640, h: 360, sw: 24, sh: 13.5 },
  { label: "9:16 竖屏", w: 360, h: 640, sw: 13.5, sh: 24 },
  { label: "1:1 方画幅", w: 512, h: 512, sw: 18, sh: 18 },
];

const VIDEO_INSPIRATIONS = [
  "一只毛茸茸的小黄鸭在平静的翡翠湖面上悠闲游动，晨光洒在水面波光粼粼，电影感平滑推进镜头",
  "一只橘白小猫坐在冬日雪地松林间，漫天雪花缓缓飘落，暖阳逆光，唯美慢动作镜头",
  "赛博朋克雨夜的霓虹街道，细雨飘落倒映在潮湿路面，未来感飞行器掠过天际，平滑环绕运镜",
  "云端之上的古风仙侠浮空楼阁，金色萤火流光粒子在夜空中缓缓升腾，史诗感拉远全景镜头",
];

const CAMERA_TAGS = [
  { label: "平滑推进", snippet: "，电影感平滑推进特写镜头" },
  { label: "环绕运镜", snippet: "，缓慢环绕平移运镜" },
  { label: "全景拉远", snippet: "，大气全景缓慢拉远镜头" },
  { label: "漫天飘雪", snippet: "，漫天雪花轻柔飘落" },
  { label: "水面波光", snippet: "，清澈水面波光粼粼倒影" },
  { label: "流光粒子", snippet: "，金色梦幻流光粒子漂浮" },
];

export const VideoView: React.FC<VideoViewProps> = ({
  defaultModel,
  localModels = [],
  comfyOnline,
}) => {
  const { notify } = useToast();
  const [mode, setMode] = useState<"t2v" | "i2v">("t2v");
  const [prompt, setPrompt] = useState(VIDEO_INSPIRATIONS[0]);
  const [model, setModel] = useState(defaultModel || "Wan2.1-T2V-1.3B");
  const [width, setWidth] = useState(640);
  const [height, setHeight] = useState(360);
  const [frames, setFrames] = useState(16);
  const [fps, setFps] = useState(10);
  const [refImage, setRefImage] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [jobs, setJobs] = useState<VideoJob[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    if (defaultModel) setModel(defaultModel);
  }, [defaultModel]);

  const loadJobs = async () => {
    const list = await api.listVideoJobs();
    setJobs(list);
    if (list.length > 0 && !selectedId) {
      setSelectedId(list[0].id);
    }
  };

  useEffect(() => {
    void loadJobs();
  }, []);

  useEffect(() => {
    const hasPending = jobs.some((j) => j.status === "queued" || j.status === "running");
    if (!hasPending) return;
    const timer = setInterval(() => {
      void api.listVideoJobs().then(setJobs);
    }, 850);
    return () => clearInterval(timer);
  }, [jobs]);

  const handleFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") setRefImage(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleRandomInspiration = () => {
    const others = VIDEO_INSPIRATIONS.filter((p) => p !== prompt);
    setPrompt(others[Math.floor(Math.random() * others.length)] || VIDEO_INSPIRATIONS[0]);
  };

  const handleSubmit = async () => {
    if (!prompt.trim() || submitting) return;
    setSubmitting(true);
    try {
      const created = await api.generateVideo({
        prompt: prompt.trim(),
        model,
        width,
        height,
        frames,
        fps,
        init_image_base64: mode === "i2v" ? refImage : null,
      });
      setJobs((prev) => [created, ...prev]);
      setSelectedId(created.id);
      notify("info", "中文视频合成任务已启动", `正在解析中文语义、生成 AI 场景并渲染 ${frames} 帧动态运镜…`);
    } catch (err) {
      notify("err", "提交视频任务失败", String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteJob = async (id: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    await api.deleteVideoJob(id);
    const next = jobs.filter((j) => j.id !== id);
    setJobs(next);
    if (selectedId === id) {
      setSelectedId(next[0]?.id || null);
    }
    notify("info", "已移除视频任务记录");
  };

  const activeJob = useMemo(
    () => jobs.find((j) => j.id === selectedId) || jobs[0] || null,
    [jobs, selectedId]
  );

  const modelChoices = useMemo(
    () =>
      Array.from(
        new Set([model, ...localModels, "Wan2.1-T2V-1.3B", "SVD-XT-1.1", "AnimateDiff-v3"])
      ),
    [localModels, model]
  );

  const runningCount = jobs.filter((j) => j.status === "queued" || j.status === "running").length;

  return (
    <div className="page">
      <header className="page-header">
        <div className="page-header__lead">
          <span className="page-header__title">AI 视频生成</span>
          <span className="page-header__sep" />
          <span className="page-header__desc">
            原生支持中文场景与运镜指令 · 24-bit 真彩动态 WebP 渲染
          </span>
        </div>
        <div className="page-header__actions">
          {runningCount > 0 && (
            <span className="tag tag--brand num">
              <Loader2 size={11.5} className="spin" /> {runningCount} 个任务渲染中
            </span>
          )}
          <span className="tag tag--ok">
            <span className="dot dot--ok dot--pulse" />
            {comfyOnline ? "ComfyUI 视频管线" : "内置中文 AI 动态管线就绪"}
          </span>
          <button className="btn btn--sm" onClick={() => void loadJobs()}>
            <RefreshCw size={13} />
            <span>刷新队列</span>
          </button>
        </div>
      </header>

      <div className="studio">
        <aside className="studio__panel">
          <div className="studio__panel-body">
            <div className="seg seg--block">
              <button
                className={`seg__item ${mode === "t2v" ? "is-active" : ""}`}
                onClick={() => setMode("t2v")}
              >
                <Sparkles size={13} /> 中文文生视频
              </button>
              <button
                className={`seg__item ${mode === "i2v" ? "is-active" : ""}`}
                onClick={() => setMode("i2v")}
              >
                <ImagePlus size={13} /> 首帧图生视频
              </button>
            </div>

            {mode === "i2v" && (
              <div className="panel-section">
                <div className="row row--between">
                  <span className="panel-section__title">起始关键帧</span>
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
                    if (f) handleFile(f);
                  }}
                >
                  {refImage ? (
                    <img src={refImage} alt="关键帧" className="dropzone__img" />
                  ) : (
                    <>
                      <Upload size={18} />
                      <span>拖拽或点击上传起始关键帧图片</span>
                      <span className="t-11 fg-3">支持结合中文运镜与雨雪波光特效</span>
                    </>
                  )}
                  <input
                    type="file"
                    accept="image/*"
                    hidden
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleFile(f);
                    }}
                  />
                </label>
              </div>
            )}

            <div className="panel-section">
              <div className="row row--between">
                <span className="panel-section__title">画面与运镜描述（支持中英文）</span>
                <button className="btn btn--ghost btn--xs" onClick={handleRandomInspiration}>
                  <Wand2 size={12} /> 随机灵感
                </button>
              </div>

              <div className="prompt-box">
                <textarea
                  placeholder="直接用中文描述画面主体、环境氛围与镜头运动（如：小黄鸭在湖面游动，波光粼粼，平滑推进）…"
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                      e.preventDefault();
                      void handleSubmit();
                    }
                  }}
                />
                <div className="prompt-box__foot">
                  <span>中文语义自动解析</span>
                  <span>时长 ≈ {(frames / Math.max(1, fps)).toFixed(1)}s</span>
                </div>
              </div>

              <div className="row row--wrap row--gap-4">
                {CAMERA_TAGS.map((ct) => (
                  <button
                    key={ct.label}
                    className="btn btn--xs"
                    onClick={() => {
                      if (!prompt.includes(ct.snippet)) setPrompt((p) => p.trim() + ct.snippet);
                    }}
                  >
                    + {ct.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="panel-section">
              <div className="row row--between">
                <span className="panel-section__title">视频画幅</span>
                <span className="t-11 fg-3 mono num">
                  {width} × {height}
                </span>
              </div>
              <div className="ratio-grid ratio-grid--3">
                {VIDEO_RATIOS.map((r) => {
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

            <div className="field">
              <div className="field__label">
                <span>视频管线与模型</span>
              </div>
              <select className="select" value={model} onChange={(e) => setModel(e.target.value)}>
                {modelChoices.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <div className="field__label">
                <span>总帧数 (Frames)</span>
                <span className="field__value">{frames} 帧</span>
              </div>
              <input
                type="range"
                className="range"
                min="8"
                max="32"
                step="4"
                style={{ ["--pct" as string]: `${((frames - 8) / 24) * 100}%` }}
                value={frames}
                onChange={(e) => setFrames(Number(e.target.value))}
              />
            </div>

            <div className="field">
              <div className="field__label">
                <span>帧率 (FPS)</span>
                <span className="field__value">{fps} FPS</span>
              </div>
              <input
                type="range"
                className="range"
                min="6"
                max="16"
                step="2"
                style={{ ["--pct" as string]: `${((fps - 6) / 10) * 100}%` }}
                value={fps}
                onChange={(e) => setFps(Number(e.target.value))}
              />
            </div>
          </div>

          <div className="studio__panel-foot">
            <button
              className="btn btn--primary btn--lg btn--block"
              disabled={submitting || !prompt.trim()}
              onClick={() => void handleSubmit()}
            >
              {submitting ? <Loader2 size={16} className="spin" /> : <Play size={16} />}
              <span>{submitting ? "正在提交任务…" : "生成动态视频"}</span>
            </button>
          </div>
        </aside>

        {/* Right Preview Stage & Queue */}
        <div className="studio__canvas">
          <div className="studio__canvas-inner">
            <div className="stage">
              {activeJob ? (
                activeJob.status === "completed" && activeJob.preview_urls.length > 0 ? (
                  <>
                    <div className="stage__meta">
                      <span className="tag tag--ok">渲染完成</span>
                      <span className="tag tag--mono">
                        {activeJob.width}×{activeJob.height} · {activeJob.frames}f @ {activeJob.fps}fps
                      </span>
                      <span className="tag">
                        {activeJob.engine === "sdcpp_vulkan_video"
                          ? "本地 Vulkan 合成"
                          : activeJob.engine === "i2v_motion"
                          ? "首帧动态运镜"
                          : "AI 动态场景"}
                      </span>
                    </div>
                    <img
                      src={mediaUrl(activeJob.preview_urls[0])}
                      alt={activeJob.prompt}
                      className="stage__img"
                      style={{ cursor: "default" }}
                    />
                    <div className="stage__toolbar">
                      <a
                        className="btn btn--ghost btn--sm"
                        href={mediaUrl(activeJob.preview_urls[0])}
                        download={`fanduck-video-${activeJob.id}.${
                          activeJob.preview_frames[0]?.split(".").pop() || "webp"
                        }`}
                      >
                        <Download size={13.5} />
                        <span>导出动态视频</span>
                      </a>
                      <button
                        className="btn btn--ghost btn--sm btn--danger"
                        onClick={() => void handleDeleteJob(activeJob.id)}
                      >
                        <Trash2 size={13.5} />
                        <span>删除</span>
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="stack stack--12" style={{ width: 340, textAlign: "center" }}>
                    <div className="row" style={{ justifyContent: "center" }}>
                      <Loader2
                        size={24}
                        className={activeJob.status === "failed" ? "" : "spin"}
                        color={activeJob.status === "failed" ? "var(--err)" : "var(--brand-fg)"}
                      />
                    </div>
                    <div className="h3">
                      {activeJob.status === "failed"
                        ? `渲染失败：${activeJob.error || "未知异常"}`
                        : activeJob.progress < 40
                        ? `正在解析中文语义并生成 AI 场景首帧 (${activeJob.progress}%)…`
                        : `正在合成 24-bit 动态镜头与粒子帧 (${activeJob.progress}%)…`}
                    </div>
                    <div className={`progress ${activeJob.status === "failed" ? "progress--err" : ""}`}>
                      <div className="progress__bar" style={{ width: `${activeJob.progress}%` }} />
                    </div>
                    <div className="t-12 fg-3 ellipsis">{activeJob.prompt}</div>
                    {activeJob.status === "failed" && (
                      <div>
                        <button
                          className="btn btn--sm btn--danger"
                          onClick={() => void handleDeleteJob(activeJob.id)}
                        >
                          <Trash2 size={13} /> 移除失败记录
                        </button>
                      </div>
                    )}
                  </div>
                )
              ) : (
                <div className="empty">
                  <div className="empty__icon">
                    <Film size={20} />
                  </div>
                  <div className="empty__title">暂无视频生成记录</div>
                  <div className="empty__desc">
                    在左侧直接输入中文画面与运镜指令（如“小黄鸭在湖面游动，平滑推进”），点击「生成动态视频」即可合成。
                  </div>
                </div>
              )}
            </div>

            {jobs.length > 0 && (
              <section>
                <div className="section-head">
                  <div>
                    <div className="section-head__title">渲染任务队列 ({jobs.length})</div>
                    <div className="section-head__desc">点击任意卡片切换至主舞台循环播放</div>
                  </div>
                </div>

                <div className="grid grid--3">
                  {jobs.map((job) => (
                    <div
                      key={job.id}
                      className="card card--interactive job"
                      style={{
                        borderColor: activeJob?.id === job.id ? "var(--brand-line)" : undefined,
                      }}
                      onClick={() => setSelectedId(job.id)}
                    >
                      <div className="job__media">
                        {job.status === "completed" && job.preview_urls.length > 0 ? (
                          <img src={mediaUrl(job.preview_urls[0])} alt={job.prompt} />
                        ) : (
                          <div className="stack" style={{ alignItems: "center", color: "var(--fg-3)" }}>
                            <Loader2 size={20} className={job.status === "failed" ? "" : "spin"} />
                            <span className="t-12 num">{job.progress}%</span>
                          </div>
                        )}
                      </div>
                      <div className="job__body">
                        <div className="row row--between">
                          <span className="h3 ellipsis">{job.model}</span>
                          <div className="row row--gap-4">
                            <span
                              className={`tag num ${
                                job.status === "completed"
                                  ? "tag--ok"
                                  : job.status === "failed"
                                  ? "tag--err"
                                  : "tag--brand"
                              }`}
                            >
                              {job.status === "completed" ? "已完成" : `${job.progress}%`}
                            </span>
                            <button
                              className="btn btn--ghost btn--xs btn--icon btn--danger"
                              title="删除"
                              onClick={(e) => void handleDeleteJob(job.id, e)}
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>
                        <div className="t-12 fg-3 ellipsis">{job.prompt}</div>
                        <div className="progress">
                          <div className="progress__bar" style={{ width: `${job.progress}%` }} />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
