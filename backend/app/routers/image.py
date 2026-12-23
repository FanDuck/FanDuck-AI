"""Stable Diffusion Pro Studio endpoints: generation, batching, inpainting, LoRAs, Magic Prompt, and PNG Info."""

from __future__ import annotations

import base64
import random
import time
import uuid
from typing import Any

from fastapi import APIRouter, HTTPException
from PIL import Image, ImageFilter
from pydantic import BaseModel

from app.adapters.image_adapter import (
    find_local_image_checkpoints,
    find_local_loras,
    generate_image,
)
from app.adapters.sdcpp_engine import (
    SD_STYLE_PRESETS,
    detect_sdcpp_devices,
    embed_a1111_png_info,
    enhance_sd_prompt,
    find_sdcpp_executable,
    parse_png_info,
)
from app.config import IMAGES_DIR
from app.core.storage import storage

router = APIRouter(prefix="/api/image", tags=["image"])


class ImageGenerateRequest(BaseModel):
    prompt: str
    negative_prompt: str = "low quality, blurry, watermark, deformed, bad anatomy, ugly"
    model: str = "DreamShaper8_LCM.safetensors"
    width: int = 512
    height: int = 512
    steps: int = 20
    cfg_scale: float = 7.0
    seed: int = -1
    batch_count: int = 1
    sampler: str = "auto"
    scheduler: str = "auto"
    clip_skip: int = -1
    style_preset: str = "none"
    hires_fix: bool = False
    hires_scale: float = 1.5
    hires_strength: float = 0.55
    hires_upscaler: str = "Latent"
    tiling: bool = False
    init_image_base64: str | None = None
    mask_image_base64: str | None = None
    strength: float = 0.65
    engine_mode: str = "auto"


class MagicPromptRequest(BaseModel):
    prompt: str
    style_preset: str = "none"


class PngInfoRequest(BaseModel):
    image_base64: str


@router.get("/status")
async def get_image_engine_status() -> dict[str, Any]:
    cfg = storage.get_settings()
    dirs = [cfg.get("models_save_dir", ""), cfg.get("models_scan_dir", "")]
    ckpts = find_local_image_checkpoints(dirs)
    loras = find_local_loras(dirs)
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
        "installed_loras": [
            {
                "name": p.name,
                "stem": p.stem,
                "path": str(p),
                "size_mb": round(p.stat().st_size / (1024 * 1024), 1),
            }
            for p in loras
        ],
        "style_presets": [
            {"id": k, "label": v["label"], "negative": v["negative"]}
            for k, v in SD_STYLE_PRESETS.items()
        ],
    }


@router.get("/gallery")
async def get_gallery() -> list[dict[str, Any]]:
    items = storage.list_images()
    for item in items:
        item["url"] = f"/media/images/{item['file_name']}"
    return items


@router.post("/magic-prompt")
async def magic_expand_prompt(payload: MagicPromptRequest) -> dict[str, str]:
    cfg = storage.get_settings()
    return await enhance_sd_prompt(
        raw_prompt=payload.prompt,
        style_preset=payload.style_preset,
        ollama_url=cfg["ollama_url"],
        openai_url=cfg["openai_compat_url"],
    )


@router.post("/png-info")
async def inspect_png_metadata(payload: PngInfoRequest) -> dict[str, Any]:
    try:
        raw_b64 = payload.image_base64.split(",")[-1]
        img_bytes = base64.b64decode(raw_b64)
        return parse_png_info(img_bytes)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"无法读取该 PNG 图像信息：{exc}") from exc


@router.post("/generate")
async def create_image(payload: ImageGenerateRequest) -> dict[str, Any]:
    cfg = storage.get_settings()
    count = max(1, min(4, payload.batch_count))
    base_seed = payload.seed if payload.seed >= 0 else random.randint(1, 2_147_483_000)

    batch_records: list[dict[str, Any]] = []
    try:
        for idx in range(count):
            cur_seed = base_seed + idx
            record = await generate_image(
                prompt=payload.prompt,
                negative_prompt=payload.negative_prompt,
                model=payload.model,
                width=payload.width,
                height=payload.height,
                steps=payload.steps,
                cfg_scale=payload.cfg_scale,
                seed=cur_seed,
                comfyui_url=cfg["comfyui_url"],
                ollama_url=cfg["ollama_url"],
                openai_url=cfg["openai_compat_url"],
                search_dirs=[cfg.get("models_save_dir", ""), cfg.get("models_scan_dir", "")],
                init_image_base64=payload.init_image_base64,
                mask_image_base64=payload.mask_image_base64,
                strength=payload.strength,
                sampler=payload.sampler,
                scheduler=payload.scheduler,
                clip_skip=payload.clip_skip,
                style_preset=payload.style_preset,
                hires_fix=payload.hires_fix,
                hires_scale=payload.hires_scale,
                hires_strength=payload.hires_strength,
                hires_upscaler=payload.hires_upscaler,
                tiling=payload.tiling,
                engine_mode=payload.engine_mode,
            )
            storage.add_image(record)
            record["url"] = f"/media/images/{record['file_name']}"
            batch_records.append(record)
    except RuntimeError as exc:
        if batch_records:
            primary = dict(batch_records[0])
            primary["batch_items"] = batch_records
            return primary
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    primary = dict(batch_records[0])
    primary["batch_items"] = batch_records
    return primary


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

    embed_a1111_png_info(
        out_path,
        prompt=src_rec["prompt"],
        negative_prompt=src_rec["negative_prompt"],
        steps=src_rec["steps"],
        sampler="lanczos_2x",
        scheduler="default",
        cfg_scale=src_rec["cfg_scale"],
        seed=src_rec["seed"],
        width=new_w,
        height=new_h,
        model=src_rec["model"],
    )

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
