import type {
  AgentRun,
  ChatMessage,
  ChatSession,
  DownloadTask,
  GeneratedImage,
  HfSearchItem,
  LoraModelInfo,
  ModelsListResponse,
  PngInfoResult,
  SystemInfoResponse,
  VideoJob,
} from "../types";

export const API_BASE =
  typeof window !== "undefined" && window.location.protocol === "file:"
    ? "http://127.0.0.1:18421"
    : "";

export function mediaUrl(path: string): string {
  if (!path) return "";
  if (path.startsWith("http")) return path;
  return `${API_BASE}${path}`;
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { "Content-Type": "application/json", ...(options?.headers || {}) },
    ...options,
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  getSystemInfo: () => request<SystemInfoResponse>("/api/system/info"),
  startOllama: () =>
    request<{ status: string; installed: boolean; download_url?: string; message?: string }>(
      "/api/system/ollama/start",
      { method: "POST" }
    ),
  downloadOllamaInstaller: (save_dir?: string, auto_run = true) =>
    request<DownloadTask>("/api/system/ollama/download-installer", {
      method: "POST",
      body: JSON.stringify({ save_dir: save_dir || null, auto_run }),
    }),
  startStrata: () =>
    request<{ status: string; installed: boolean; download_url?: string; message?: string }>(
      "/api/system/strata/start",
      { method: "POST" }
    ),
  downloadStrataInstaller: (save_dir?: string, auto_run = true) =>
    request<DownloadTask>("/api/system/strata/download-installer", {
      method: "POST",
      body: JSON.stringify({ save_dir: save_dir || null, auto_run }),
    }),
  updateSettings: (settings: Record<string, string>) =>
    request<Record<string, string>>("/api/system/settings", {
      method: "PUT",
      body: JSON.stringify({ settings }),
    }),

  listModels: () => request<ModelsListResponse>("/api/models"),
  pullOllamaModel: (name: string) =>
    request<{ status: string; model: string }>("/api/models/ollama/pull", {
      method: "POST",
      body: JSON.stringify({ name }),
    }),
  deleteOllamaModel: (name: string) =>
    request<{ status: string }>(`/api/models/ollama/${encodeURIComponent(name)}`, {
      method: "DELETE",
    }),
  importLocalModel: (source_path: string) =>
    request<{ status: string; name: string; path: string }>("/api/models/import", {
      method: "POST",
      body: JSON.stringify({ source_path }),
    }),
  openModelsDir: () =>
    request<{ path: string }>("/api/models/open-dir", { method: "POST" }),
  registerGgufToOllama: (file_path: string, model_name?: string) =>
    request<{ status: string; model: string }>("/api/models/register-gguf", {
      method: "POST",
      body: JSON.stringify({ file_path, model_name }),
    }),
  deleteLocalModelFile: (file_path: string) =>
    request<{ status: string; path: string }>("/api/models/delete-local", {
      method: "POST",
      body: JSON.stringify({ file_path }),
    }),
  searchHfModels: (q: string, mirror: string) =>
    request<HfSearchItem[]>(
      `/api/models/hf/search?q=${encodeURIComponent(q)}&mirror=${encodeURIComponent(mirror)}`
    ),
  listDownloads: () => request<DownloadTask[]>("/api/models/downloads"),
  startHfDownload: (repo_id: string, filename: string, mirror_base: string) =>
    request<DownloadTask>("/api/models/download/hf", {
      method: "POST",
      body: JSON.stringify({ repo_id, filename, mirror_base }),
    }),
  startOllamaDownload: (name: string) =>
    request<DownloadTask>("/api/models/download/ollama", {
      method: "POST",
      body: JSON.stringify({ name }),
    }),
  pauseDownload: (id: string) =>
    request<DownloadTask>(`/api/models/downloads/${id}/pause`, { method: "POST" }),
  resumeDownload: (id: string) =>
    request<DownloadTask>(`/api/models/downloads/${id}/resume`, { method: "POST" }),
  cancelDownload: (id: string) =>
    request<DownloadTask>(`/api/models/downloads/${id}/cancel`, { method: "POST" }),

  listChatSessions: () => request<ChatSession[]>("/api/chat/sessions"),
  createChatSession: (title: string, model: string, provider: string) =>
    request<ChatSession>("/api/chat/sessions", {
      method: "POST",
      body: JSON.stringify({ title, model, provider }),
    }),
  deleteChatSession: (id: string) =>
    request<{ status: string }>(`/api/chat/sessions/${id}`, { method: "DELETE" }),
  getChatMessages: (id: string) =>
    request<ChatMessage[]>(`/api/chat/sessions/${id}/messages`),

  async streamChat(
    payload: {
      session_id: string;
      content: string;
      model: string;
      provider: string;
      system_prompt: string;
      temperature: number;
      max_tokens: number;
      num_ctx?: number;
    },
    onDelta: (delta: string) => void
  ): Promise<void> {
    const res = await fetch(`${API_BASE}/api/chat/stream`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok || !res.body) {
      throw new Error(`Stream failed: ${res.status}`);
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";
      for (const line of lines) {
        if (!line.startsWith("data: ")) continue;
        const jsonStr = line.slice(6).trim();
        if (!jsonStr) continue;
        const evt = JSON.parse(jsonStr) as { delta?: string; done?: boolean };
        if (evt.delta) onDelta(evt.delta);
      }
    }
  },

  listImages: () => request<GeneratedImage[]>("/api/image/gallery"),
  getImageStatus: () =>
    request<{
      sdcpp_ready: boolean;
      devices: { id: string; name: string }[];
      installed_checkpoints: { name: string; path: string; size_mb: number }[];
      installed_loras?: LoraModelInfo[];
      style_presets?: { id: string; label: string; negative: string }[];
    }>("/api/image/status"),
  magicPrompt: (prompt: string, style_preset: string) =>
    request<{ prompt: string; negative_prompt: string }>("/api/image/magic-prompt", {
      method: "POST",
      body: JSON.stringify({ prompt, style_preset }),
    }),
  inspectPngInfo: (image_base64: string) =>
    request<PngInfoResult>("/api/image/png-info", {
      method: "POST",
      body: JSON.stringify({ image_base64 }),
    }),
  generateImage: (payload: {
    prompt: string;
    negative_prompt: string;
    model: string;
    width: number;
    height: number;
    steps: number;
    cfg_scale: number;
    seed: number;
    batch_count?: number;
    sampler?: string;
    scheduler?: string;
    clip_skip?: number;
    style_preset?: string;
    hires_fix?: boolean;
    hires_scale?: number;
    hires_strength?: number;
    hires_upscaler?: string;
    tiling?: boolean;
    init_image_base64?: string | null;
    mask_image_base64?: string | null;
    strength?: number;
  }) =>
    request<GeneratedImage>("/api/image/generate", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  deleteImage: (id: string) =>
    request<{ status: string }>(`/api/image/${id}`, { method: "DELETE" }),
  upscaleImage: (id: string) =>
    request<GeneratedImage>(`/api/image/${id}/upscale`, { method: "POST" }),

  listVideoJobs: () => request<VideoJob[]>("/api/video/jobs"),
  getVideoJob: (id: string) => request<VideoJob>(`/api/video/jobs/${id}`),
  generateVideo: (payload: {
    prompt: string;
    model: string;
    width: number;
    height: number;
    frames: number;
    fps: number;
    init_image_base64?: string | null;
  }) =>
    request<VideoJob>("/api/video/generate", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  deleteVideoJob: (id: string) =>
    request<{ status: string }>(`/api/video/jobs/${id}`, { method: "DELETE" }),

  listAgentRuns: () => request<AgentRun[]>("/api/agent/runs"),
  deleteAgentRun: (id: string) =>
    request<{ status: string }>(`/api/agent/runs/${id}`, { method: "DELETE" }),
  runAgent: (payload: {
    goal: string;
    workspace: string;
    model: string;
    provider: string;
    max_steps?: number;
  }) =>
    request<AgentRun>("/api/agent/run", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
};
