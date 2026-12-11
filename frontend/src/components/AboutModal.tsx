import React, { useEffect } from "react";
import { ShieldCheck, Sparkles, X } from "lucide-react";
import { SolisLogo } from "./SolisLogo";

interface AboutModalProps {
  open: boolean;
  onClose: () => void;
}

export const AboutModal: React.FC<AboutModalProps> = ({ open, onClose }) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="overlay overlay--center" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 500 }} onClick={(e) => e.stopPropagation()}>
        <div className="card__head">
          <div className="row row--gap-12">
            <SolisLogo size={38} />
            <div>
              <div className="h3" style={{ fontSize: 15 }}>
                FanDuck AI
              </div>
              <div className="t-12 fg-3">跨平台本地全模态 AI 桌面工作站</div>
            </div>
          </div>
          <button className="btn btn--ghost btn--sm btn--icon" onClick={onClose} aria-label="关闭">
            <X size={15} />
          </button>
        </div>

        <div className="card__body stack stack--16">
          <div className="row row--wrap">
            <span className="tag tag--brand">
              <Sparkles size={11} /> V1.02 Release
            </span>
            <span className="tag tag--ok">
              <ShieldCheck size={11} /> 100% 本地优先 · 内置双引擎
            </span>
            <span className="tag">MIT Open Source</span>
          </div>

          <dl className="kv">
            <dt>项目作者</dt>
            <dd style={{ fontWeight: 600, color: "var(--brand-fg)" }}>FanDuck</dd>
            <dt>当前版本</dt>
            <dd className="mono">V1.02 (1.0.2)</dd>
            <dt>开源协议</dt>
            <dd>MIT License（完全免费开源）</dd>
            <dt>内置引擎</dt>
            <dd className="mono t-12">llama.cpp (Vulkan/CPU) · stable-diffusion.cpp</dd>
            <dt>快捷键</dt>
            <dd className="row row--gap-4">
              <span className="kbd">Ctrl</span>
              <span className="kbd">K</span>
              <span className="t-12 fg-3" style={{ marginRight: 8 }}>
                命令面板
              </span>
              <span className="kbd">Ctrl</span>
              <span className="kbd">1~6</span>
              <span className="t-12 fg-3">切换工作区</span>
            </dd>
          </dl>

          <div
            style={{
              padding: "12px 14px",
              borderRadius: "var(--r-md)",
              background: "var(--bg-1)",
              border: "1px solid var(--line-1)",
              fontSize: 12.5,
              lineHeight: 1.7,
              color: "var(--fg-2)",
            }}
          >
            本项目为完全开源的本地优先（Local-First）人工智能桌面客户端，致力于打破本地 AI
            工具链的部署与使用壁垒。软件将大语言模型推理、AI 图像创作、视频生成与本地自主 Agent
            融为一体，所有数据与推理均在个人设备本地完成，兼顾工业级体验与数据隐私安全。
          </div>

          <div className="row row--between">
            <span className="t-11 fg-3">© 2026 FanDuck · Open Source AI Studio</span>
            <button className="btn btn--primary btn--sm" onClick={onClose}>
              完成
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
