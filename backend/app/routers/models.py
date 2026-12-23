"""Local model discovery, Ollama streaming pull, HuggingFace/HF-Mirror downloader & GGUF registration."""

from __future__ import annotations

import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any

import httpx
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.adapters.llm_adapter import check_ollama, check_openai_compat, check_strata
from app.config import MODELS_DIR
from app.core.downloader import download_manager, search_huggingface_models
from app.core.storage import storage
from app.routers.system import find_ollama_executable

router = APIRouter(prefix="/api/models", tags=["models"])

RECOMMENDED_CATALOG = [
    {
        "name": "qwen2.5-1.5b-instruct-q4_k_m.gguf",
        "ollama_tag": "qwen2.5:1.5b",
        "category": "llm",
        "size": "1.04 GB",
        "vram": "2 GB+ / 任意电脑秒跑",
        "desc": "【零门槛极速首选】通义千问 2.5 1.5B 中文对话模型，软件内置引擎直接运行，无需外部服务",
        "hf_repo": "Qwen/Qwen2.5-1.5B-Instruct-GGUF",
        "hf_file": "qwen2.5-1.5b-instruct-q4_k_m.gguf",
    },
    {
        "name": "qwen2.5-3b-instruct-q4_k_m.gguf",
        "ollama_tag": "qwen2.5:3b",
        "category": "llm",
        "size": "1.96 GB",
        "vram": "4 GB+ / 核显流畅",
        "desc": "通义千问 2.5 3B 均衡版，兼顾响应速度与中文写作/代码质量，内置引擎直接运行",
        "hf_repo": "Qwen/Qwen2.5-3B-Instruct-GGUF",
        "hf_file": "qwen2.5-3b-instruct-q4_k_m.gguf",
    },
    {
        "name": "Qwen2.5-7B-Instruct-Q4_K_M.gguf",
        "ollama_tag": "qwen2.5:7b",
        "category": "llm",
        "size": "4.36 GB",
        "vram": "6 GB+",
        "desc": "通义千问 2.5 7B 主力全能模型，中文综合问答与本地 Agent 工具调用首选",
        "hf_repo": "bartowski/Qwen2.5-7B-Instruct-GGUF",
        "hf_file": "Qwen2.5-7B-Instruct-Q4_K_M.gguf",
    },
    {
        "name": "DeepSeek-R1-Distill-Qwen-7B-Q4_K_M.gguf",
        "ollama_tag": "deepseek-r1:7b",
        "category": "llm",
        "size": "4.36 GB",
        "vram": "6 GB+",
        "desc": "DeepSeek R1 7B 深度推理模型，支持完整 <think> 思考链折叠展示与复杂逻辑分析",
        "hf_repo": "bartowski/DeepSeek-R1-Distill-Qwen-7B-GGUF",
        "hf_file": "DeepSeek-R1-Distill-Qwen-7B-Q4_K_M.gguf",
    },
    {
        "name": "DreamShaper8_LCM.safetensors",
        "category": "image",
        "size": "1.99 GB",
        "vram": "4 GB+ / 核显可跑",
        "desc": "【首选推荐】DreamShaper 8 极速 LCM 单文件绘图模型，内置 Vulkan/CPU 引擎 6 步快速出图",
        "hf_repo": "Lykon/dreamshaper-8-lcm",
        "hf_file": "DreamShaper8_LCM.safetensors",
    },
    {
        "name": "DreamShaper_8_pruned.safetensors",
        "category": "image",
        "size": "1.99 GB",
        "vram": "4 GB+ / 核显可跑",
        "desc": "DreamShaper 8 经典全能写实与奇幻单文件大模型（支持 DPM++ 2M Karras 高质感采样）",
        "hf_repo": "Lykon/DreamShaper",
        "hf_file": "DreamShaper_8_pruned.safetensors",
    },
    {
        "name": "AbsoluteReality_1.8.1_pruned.safetensors",
        "category": "image",
        "size": "1.99 GB",
        "vram": "4 GB+ / 核显可跑",
        "desc": "【SD 超写实人像】AbsoluteReality 1.81 商业级照片写实与光影人像大模型",
        "hf_repo": "Lykon/AbsoluteReality",
        "hf_file": "AbsoluteReality_1.8.1_pruned.safetensors",
    },
    {
        "name": "Counterfeit-V3.0_fp16.safetensors",
        "category": "image",
        "size": "3.95 GB",
        "vram": "6 GB+",
        "desc": "【SD 二次元殿堂】Counterfeit V3.0 经典动漫插画大模型（建议开启 CLIP Skip 2）",
        "hf_repo": "gsdf/Counterfeit-V3.0",
        "hf_file": "Counterfeit-V3.0_fp16.safetensors",
    },
    {
        "name": "Hyper-SD15-8steps-lora.safetensors",
        "category": "image",
        "size": "256 MB",
        "vram": "任意设备通用",
        "desc": "【LoRA 加速微调】字节开源 Hyper-SD 8 步极速画质增强 LoRA，挂载至任意 SD1.5 底模即可极速出图",
        "hf_repo": "ByteDance/Hyper-SD",
        "hf_file": "Hyper-SD15-8steps-lora.safetensors",
    },
    {
        "name": "sd_xl_turbo_1.0_fp16.safetensors",
        "category": "image",
        "size": "6.46 GB",
        "vram": "8 GB+",
        "desc": "SDXL Turbo 4 步高速高清文生图/图生图模型（适合 8G+ 显存或大内存设备）",
        "hf_repo": "stabilityai/sdxl-turbo",
        "hf_file": "sd_xl_turbo_1.0_fp16.safetensors",
    },
    {
        "name": "Wan2.1-T2V-1.3B",
        "category": "video",
        "size": "4.2 GB",
        "vram": "8 GB+",
        "desc": "通义万相 Wan2.1 轻量本地视频生成模型（8G 显存可跑）",
        "hf_repo": "Comfy-Org/Wan_2.1_ComfyUI_repackaged",
        "hf_file": "split_files/diffusion_models/wan2.1_t2v_1.3B_fp16.safetensors",
    },
]


class PullModelRequest(BaseModel):
    name: str


class HfDownloadRequest(BaseModel):
    repo_id: str
    filename: str
    mirror_base: str = "https://hf-mirror.com"


class ImportModelRequest(BaseModel):
    source_path: str


class RegisterGgufRequest(BaseModel):
    file_path: str
    model_name: str | None = None


def _infer_category(filename: str) -> str:
    low = filename.lower()
    if low.endswith(".gguf"):
        return "llm"
    if re.match(r"^model-\d+-of-\d+\.safetensors$", low):
        return "llm_shard"
    if "wan" in low or "svd" in low or "animatediff" in low or "video" in low:
        return "video"
    return "image"


@router.get("")
async def list_models() -> dict[str, Any]:
    cfg = storage.get_settings()
    ollama = await check_ollama(cfg["ollama_url"])
    strata = await check_strata(
        cfg.get("strata_url", "http://127.0.0.1:18000/v1"),
        cfg.get("strata_api_key", ""),
    )
    openai_compat = await check_openai_compat(cfg["openai_compat_url"])

    save_dir_str = (cfg.get("models_save_dir") or str(MODELS_DIR)).strip()
    save_dir = Path(save_dir_str)
    save_dir.mkdir(parents=True, exist_ok=True)

    scan_dirs: list[Path] = [save_dir, MODELS_DIR]
    custom_dir_str = (cfg.get("models_scan_dir") or "").strip()
    if custom_dir_str:
        scan_dirs.append(Path(custom_dir_str))

    seen_paths: set[Path] = set()
    local_files: list[dict[str, Any]] = []
    for base_dir in scan_dirs:
        if not base_dir.exists() or not base_dir.is_dir():
            continue
        for ext in ("*.gguf", "*.safetensors", "*.ckpt", "*.pt", "*.bin"):
            for fp in base_dir.rglob(ext):
                if any(part in ("blobs", "manifests", "manifests-v2") for part in fp.parts):
                    continue
                resolved = fp.resolve()
                if resolved in seen_paths:
                    continue
                seen_paths.add(resolved)
                stat = fp.stat()
                local_files.append(
                    {
                        "name": fp.name,
                        "path": str(resolved),
                        "size_mb": round(stat.st_size / (1024 * 1024), 1),
                        "category": _infer_category(fp.name),
                        "mtime": stat.st_mtime,
                    }
                )

    local_files.sort(key=lambda x: x["mtime"], reverse=True)

    return {
        "ollama_online": ollama["online"],
        "ollama_models": ollama["models"],
        "strata_online": strata["online"],
        "strata_models": strata["models"],
        "openai_compat_online": openai_compat["online"],
        "openai_compat_models": openai_compat["models"],
        "models_dir": str(save_dir),
        "local_files": local_files,
        "recommended": RECOMMENDED_CATALOG,
    }


@router.post("/open-dir")
async def open_models_directory() -> dict[str, str]:
    cfg = storage.get_settings()
    target_dir = Path(cfg.get("models_save_dir") or str(MODELS_DIR))
    target_dir.mkdir(parents=True, exist_ok=True)
    target = str(target_dir)
    try:
        if sys.platform == "win32":
            os.startfile(target)  # type: ignore[attr-defined]
        elif sys.platform == "darwin":
            subprocess.Popen(["open", target])
        else:
            subprocess.Popen(["xdg-open", target])
    except Exception:
        pass
    return {"path": target}


@router.post("/register-gguf")
async def register_gguf_to_ollama(payload: RegisterGgufRequest) -> dict[str, Any]:
    """Register a local .gguf file into Ollama so beginners can chat with it immediately."""
    src = Path(payload.file_path)
    if not src.exists() or not src.is_file():
        raise HTTPException(status_code=404, detail="GGUF 文件不存在")

    exe = find_ollama_executable()
    if not exe:
        raise HTTPException(status_code=400, detail="未检测到 Ollama，请先安装并启动 Ollama")

    raw_name = payload.model_name or src.stem
    clean_name = re.sub(r"[^a-zA-Z0-9._-]", "-", raw_name).lower().strip("-") or "local-gguf"

    with tempfile.NamedTemporaryFile("w", suffix=".Modelfile", delete=False, encoding="utf-8") as mf:
        mf.write(f'FROM "{src.resolve()}"\n')
        modelfile_path = mf.name

    try:
        proc = subprocess.run(
            [exe, "create", clean_name, "-f", modelfile_path],
            capture_output=True,
            text=True,
            timeout=60,
            check=False,
        )
        if proc.returncode != 0:
            raise HTTPException(status_code=502, detail=proc.stderr or proc.stdout or "ollama create 失败")
        return {"status": "registered", "model": clean_name}
    finally:
        Path(modelfile_path).unlink(missing_ok=True)


@router.get("/hf/search")
async def hf_search(q: str = "qwen2.5 gguf", mirror: str = "https://hf-mirror.com") -> list[dict[str, Any]]:
    return await search_huggingface_models(q, mirror_base=mirror)


@router.get("/downloads")
async def list_downloads() -> list[dict[str, Any]]:
    return download_manager.list_tasks()


@router.post("/download/hf")
async def start_hf_download(payload: HfDownloadRequest) -> dict[str, Any]:
    cfg = storage.get_settings()
    save_dir = Path(cfg.get("models_save_dir") or str(MODELS_DIR))
    return download_manager.start_hf_download(
        repo_id=payload.repo_id,
        filename=payload.filename,
        mirror_base=payload.mirror_base,
        dest_dir=save_dir,
    )


@router.post("/download/ollama")
async def start_ollama_download(payload: PullModelRequest) -> dict[str, Any]:
    cfg = storage.get_settings()
    return download_manager.start_ollama_download(
        model_name=payload.name,
        ollama_url=cfg["ollama_url"],
    )


@router.post("/downloads/{task_id}/pause")
async def pause_download(task_id: str) -> dict[str, Any]:
    task = download_manager.pause_task(task_id)
    if not task:
        raise HTTPException(status_code=404, detail="下载任务不存在")
    return task


@router.post("/downloads/{task_id}/resume")
async def resume_download(task_id: str) -> dict[str, Any]:
    task = download_manager.resume_task(task_id)
    if not task:
        raise HTTPException(status_code=404, detail="下载任务不存在")
    return task


@router.post("/downloads/{task_id}/cancel")
async def cancel_download(task_id: str) -> dict[str, Any]:
    task = download_manager.cancel_task(task_id)
    if not task:
        raise HTTPException(status_code=404, detail="下载任务不存在")
    return task


@router.post("/ollama/pull")
async def pull_ollama_model(payload: PullModelRequest) -> dict[str, Any]:
    cfg = storage.get_settings()
    return download_manager.start_ollama_download(
        model_name=payload.name,
        ollama_url=cfg["ollama_url"],
    )


@router.post("/import")
async def import_local_model(payload: ImportModelRequest) -> dict[str, Any]:
    src = Path(payload.source_path)
    if not src.exists() or not src.is_file():
        raise HTTPException(status_code=404, detail="模型文件不存在")
    if src.suffix.lower() not in (".gguf", ".safetensors", ".ckpt", ".pt", ".bin"):
        raise HTTPException(status_code=400, detail="仅支持 .gguf / .safetensors / .ckpt / .pt / .bin 格式")
    cfg = storage.get_settings()
    save_dir = Path(cfg.get("models_save_dir") or str(MODELS_DIR))
    save_dir.mkdir(parents=True, exist_ok=True)
    dest = save_dir / src.name
    if src.resolve() != dest.resolve():
        shutil.copy2(src, dest)
    return {"status": "imported", "name": dest.name, "path": str(dest)}


class DeleteLocalFileRequest(BaseModel):
    file_path: str


@router.post("/delete-local")
async def delete_local_model_file(payload: DeleteLocalFileRequest) -> dict[str, str]:
    target = Path(payload.file_path).resolve()
    if not target.exists() or not target.is_file():
        raise HTTPException(status_code=404, detail="文件不存在")
    if target.suffix.lower() not in (".gguf", ".safetensors", ".ckpt", ".pt", ".bin", ".part"):
        raise HTTPException(status_code=400, detail="仅允许删除模型权重文件")
    cfg = storage.get_settings()
    allowed_roots = [
        MODELS_DIR.resolve(),
        Path(cfg.get("models_save_dir") or str(MODELS_DIR)).resolve(),
    ]
    custom_scan = (cfg.get("models_scan_dir") or "").strip()
    if custom_scan:
        allowed_roots.append(Path(custom_scan).resolve())
    if not any(target.is_relative_to(root) for root in allowed_roots if root.exists()):
        raise HTTPException(status_code=403, detail="仅允许删除模型目录内的文件")
    target.unlink(missing_ok=True)
    return {"status": "deleted", "path": str(target)}


@router.delete("/ollama/{model_name}")
async def delete_ollama_model(model_name: str) -> dict[str, str]:
    cfg = storage.get_settings()
    url = f"{cfg['ollama_url'].rstrip('/')}/api/delete"
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.request("DELETE", url, json={"name": model_name})
            if resp.status_code != 200:
                raise HTTPException(status_code=502, detail=resp.text)
            return {"status": "deleted", "model": model_name}
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=503, detail=f"无法连接 Ollama: {exc}") from exc
