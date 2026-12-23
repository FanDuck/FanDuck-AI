export type NavTab = "dashboard" | "chat" | "image" | "video" | "agent" | "models";

export interface HardwareTier {
  tier_name: string;
  tier_level: string;
  max_params: string;
  recommended_quant: string;
  offload_strategy: string;
  can_run_image: boolean;
  can_run_video: boolean;
}

export interface GpuInfo {
  name: string;
  vram_total_mb: number;
  vram_used_mb: number;
  utilization_pct: number;
  backend: string;
}

export interface HardwareInfo {
  os: string;
  os_release: string;
  arch: string;
  python_version: string;
  cpu_cores_logical: number;
  cpu_percent: number;
  ram_total_gb: number;
  ram_used_gb: number;
  ram_percent: number;
  disk_free_gb: number;
  disk_total_gb: number;
  gpus: GpuInfo[];
  recommended_backend: string;
  macos_mlx_ready: boolean;
  tier: HardwareTier;
}

export interface SystemInfoResponse {
  hardware: HardwareInfo;
  engines: {
    llamacpp?: { online: boolean; active_model?: string | null };
    strata?: {
      online: boolean;
      auth_required?: boolean;
      installed?: boolean;
      url: string;
      models?: string[];
    };
    ollama: { online: boolean; installed?: boolean; url: string };
    openai_compat: { online: boolean; url: string };
    comfyui: { online: boolean; url: string };
    sdcpp?: { online: boolean; devices: { id: string; name: string }[] };
  };
  models_dir: string;
  settings: Record<string, string>;
}

export interface ChatSession {
  id: string;
  title: string;
  model: string;
  provider: string;
  created_at: number;
  updated_at: number;
}

export interface ChatMessage {
  id: string;
  session_id: string;
  role: "user" | "assistant" | "system";
  content: string;
  created_at: number;
}

export interface GeneratedImage {
  id: string;
  prompt: string;
  negative_prompt: string;
  model: string;
  width: number;
  height: number;
  steps: number;
  cfg_scale: number;
  seed: number;
  sampler?: string;
  scheduler?: string;
  clip_skip?: number;
  hires_fix?: boolean;
  file_name: string;
  url: string;
  engine: string;
  created_at: number;
  batch_items?: GeneratedImage[];
}

export interface LoraModelInfo {
  name: string;
  stem: string;
  path: string;
  size_mb: number;
}

export interface PngInfoResult {
  has_metadata: boolean;
  raw_text: string;
  prompt: string;
  negative_prompt: string;
  steps: number;
  sampler: string;
  scheduler: string;
  cfg_scale: number;
  seed: number;
  width: number;
  height: number;
  model: string;
  clip_skip: number;
}

export interface VideoJob {
  id: string;
  prompt: string;
  model: string;
  width: number;
  height: number;
  frames: number;
  fps: number;
  status: "queued" | "running" | "completed" | "failed";
  progress: number;
  engine: string;
  preview_frames: string[];
  preview_urls: string[];
  error?: string | null;
  created_at: number;
  updated_at: number;
}

export interface AgentStep {
  step: number;
  thought: string;
  tool: string | null;
  args: Record<string, unknown> | null;
  observation: string | null;
}

export interface AgentRun {
  id: string;
  goal: string;
  workspace: string;
  model: string;
  status: string;
  steps: AgentStep[];
  final_answer: string;
  created_at: number;
}

export interface DownloadTask {
  id: string;
  name: string;
  repo_id: string;
  filename: string;
  source: "huggingface" | "ollama" | "ollama_installer" | "strata_installer";
  url: string;
  dest_path: string;
  status: "downloading" | "paused" | "completed" | "failed" | "cancelled";
  downloaded_bytes: number;
  total_bytes: number;
  progress: number;
  speed_mbps: number;
  error?: string | null;
  created_at: number;
}

export interface HfSearchItem {
  id: string;
  downloads: number;
  likes: number;
  pipeline_tag: string;
  files: string[];
}

export interface LocalModelFile {
  name: string;
  path: string;
  size_mb: number;
  category: "llm" | "llm_shard" | "image" | "video";
  mtime?: number;
}

export interface ModelsListResponse {
  ollama_online: boolean;
  ollama_models: string[];
  strata_online?: boolean;
  strata_models?: string[];
  openai_compat_online: boolean;
  openai_compat_models: string[];
  models_dir: string;
  local_files: LocalModelFile[];
  recommended: {
    name: string;
    ollama_tag?: string;
    category: string;
    size: string;
    vram: string;
    desc: string;
    hf_repo: string;
    hf_file: string;
  }[];
}

export interface DesktopPrefs {
  closeToTray: boolean;
  autoLaunch: boolean;
  alwaysOnTop: boolean;
  hotkey: string;
}

declare global {
  interface Window {
    openlocElectron?: {
      selectDirectory: () => Promise<string | null>;
      selectModelFile: () => Promise<string | null>;
      getPlatform: () => Promise<string>;
      getDesktopPrefs?: () => Promise<DesktopPrefs>;
      updateDesktopPrefs?: (patch: Partial<Omit<DesktopPrefs, "hotkey">>) => Promise<DesktopPrefs>;
      hideToTray?: () => Promise<boolean>;
      quitApp?: () => Promise<boolean>;
      onDesktopPrefsChanged?: (cb: (prefs: DesktopPrefs) => void) => () => void;
      onNavigate?: (cb: (tab: string) => void) => () => void;
      onOpenAbout?: (cb: () => void) => () => void;
    };
  }
}
