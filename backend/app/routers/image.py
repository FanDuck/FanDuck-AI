"""AI Image Studio endpoints."""

from __future__ import annotations

import time
import uuid
from typing import Any

from fastapi import APIRouter, HTTPException
from PIL import Image, ImageFilter
from pydantic import BaseModel

from app.adapters.image_adapter import find_local_image_checkpoints, generate_image
from app.adapters.sdcpp_engine import detect_sdcpp_devices, find_sdcpp_executable
from app.config import IMAGES_DIR
from app.core.storage import storage

router = APIRouter(prefix="/api/image", tags=["image"])


class ImageGenerateRequest(BaseModel):
    prompt: str
    negative_prompt: str = "low quality, blurry, watermark, deformed"
    model: str = "DreamShaper8_LCM.safetensors"
    width: int = 512
    height: int = 512
    steps: int = 20
    cfg_scale: float = 7.0
    seed: int = -1
    init_image_base64: str | None = None
    strength: float = 0.65
    engine_mode: str = "auto"


@router.get("/status")
async def get_image_engine_status() -> dict[str, Any]:
    cfg = storage.get_settings()
    ckpts = find_local_image_checkpoints(
        [cfg.get("models_save_dir", ""), cfg.get("models_scan_dir", "")]
    )
    exe = find_sdcpp_executable()
    devices = detect_sdcpp_devices() if exe else []
    return {
        "sdcpp_ready": exe is not None,
        "devices": devices,
        "installed_checkpoints": [
            {
                "name": p.name,
                "path": str(p),
                "size_mb": round(p.stat().st_size / (1024 * 1024), 1),
            }
            for p in ckpts
        ],
    }


@router.get("/gallery")
async def get_gallery() -> list[dict[str, Any]]:
    items = storage.list_images()
    for item in items:
        item["url"] = f"/media/images/{item['file_name']}"
    return items


@router.post("/generate")
async def create_image(payload: ImageGenerateRequest) -> dict[str, Any]:
    cfg = storage.get_settings()
    try:
        record = await generate_image(
            prompt=payload.prompt,
            negative_prompt=payload.negative_prompt,
            model=payload.model,
            width=payload.width,
            height=payload.height,
            steps=payload.steps,
            cfg_scale=payload.cfg_scale,
            seed=payload.seed,
            comfyui_url=cfg["comfyui_url"],
            ollama_url=cfg["ollama_url"],
            openai_url=cfg["openai_compat_url"],
            search_dirs=[cfg.get("models_save_dir", ""), cfg.get("models_scan_dir", "")],
            init_image_base64=payload.init_image_base64,
            strength=payload.strength,
            engine_mode=payload.engine_mode,
        )
    except RuntimeError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    storage.add_image(record)
    record["url"] = f"/media/images/{record['file_name']}"
    return record


@router.post("/{image_id}/upscale")
async def upscale_image(image_id: str) -> dict[str, Any]:
    src_rec = storage.get_image(image_id)
    if not src_rec:
        raise HTTPException(status_code=404, detail="图像记录不存在")
    src_path = IMAGES_DIR / src_rec["file_name"]
    if not src_path.exists():
        raise HTTPException(status_code=404, detail="图像文件不存在")

    new_id = uuid.uuid4().hex[:12]
    new_name = f"{new_id}.png"
    out_path = IMAGES_DIR / new_name

    with Image.open(src_path) as im:
        new_w = min(2048, im.width * 2)
        new_h = min(2048, im.height * 2)
        up = im.resize((new_w, new_h), Image.Resampling.LANCZOS)
        up = up.filter(ImageFilter.UnsharpMask(radius=1.2, percent=120, threshold=3))
        up.save(out_path, format="PNG")

    record = {
        "id": new_id,
        "prompt": f"[2x Upscale] {src_rec['prompt']}",
        "negative_prompt": src_rec["negative_prompt"],
        "model": src_rec["model"],
        "width": new_w,
        "height": new_h,
        "steps": src_rec["steps"],
        "cfg_scale": src_rec["cfg_scale"],
        "seed": src_rec["seed"],
        "file_name": new_name,
        "engine": "upscale_2x",
        "created_at": time.time(),
    }
    storage.add_image(record)
    record["url"] = f"/media/images/{new_name}"
    return record


@router.delete("/{image_id}")
async def remove_image(image_id: str) -> dict[str, str]:
    file_name = storage.delete_image(image_id)
    if file_name:
        fp = IMAGES_DIR / file_name
        if fp.exists():
            fp.unlink(missing_ok=True)
    return {"status": "deleted"}
