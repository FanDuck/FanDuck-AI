"""AI Image generation adapter: ComfyUI -> Built-in stable-diffusion.cpp (Vulkan/CPU) -> Cloud FLUX Trial."""

from __future__ import annotations

import asyncio
import base64
import io
import random
import tempfile
import time
import urllib.parse
import uuid
from pathlib import Path
from typing import Any

import httpx
from PIL import Image, ImageDraw, ImageFilter

from app.adapters.sdcpp_engine import (
    SD_STYLE_PRESETS,
    embed_a1111_png_info,
    ensure_english_prompt,
    find_sdcpp_executable,
    is_lora_weight,
    is_valid_image_checkpoint,
    run_sdcpp_generation,
)
from app.config import IMAGES_DIR, MODELS_DIR


async def check_comfyui(base_url: str) -> bool:
    try:
        async with httpx.AsyncClient(timeout=2.0) as client:
            resp = await client.get(f"{base_url.rstrip('/')}/system_stats")
            return resp.status_code == 200
    except Exception:
        return False


def find_local_image_checkpoints(extra_dirs: list[str]) -> list[Path]:
    """Return all valid single-file image diffusion base checkpoints on disk, newest first."""
    roots = [Path(d) for d in extra_dirs if d] + [MODELS_DIR]
    seen: set[Path] = set()
    found: list[Path] = []
    for root in roots:
        if not root.exists() or not root.is_dir():
            continue
        for ext in ("*.safetensors", "*.ckpt"):
            for fp in root.rglob(ext):
                if any(part in ("blobs", "manifests", "manifests-v2") for part in fp.parts):
                    continue
                resolved = fp.resolve()
                if resolved in seen:
                    continue
                seen.add(resolved)
                if is_valid_image_checkpoint(resolved):
                    found.append(resolved)
    found.sort(key=lambda p: p.stat().st_mtime, reverse=True)
    return found


def find_local_loras(extra_dirs: list[str]) -> list[Path]:
    """Return all local Stable Diffusion LoRA weights (.safetensors), newest first."""
    roots = [Path(d) for d in extra_dirs if d] + [MODELS_DIR]
    seen: set[Path] = set()
    found: list[Path] = []
    for root in roots:
        if not root.exists() or not root.is_dir():
            continue
        for fp in root.rglob("*.safetensors"):
            if any(part in ("blobs", "manifests", "manifests-v2") for part in fp.parts):
                continue
            resolved = fp.resolve()
            if resolved in seen:
                continue
            seen.add(resolved)
            if is_lora_weight(resolved):
                found.append(resolved)
    found.sort(key=lambda p: p.stat().st_mtime, reverse=True)
    return found


def _render_test_pattern(width: int, height: int, seed: int, out_path: Path) -> None:
    """Fast deterministic synthetic image used exclusively by automated API unit tests."""
    rng = random.Random(seed)
    img = Image.new("RGB", (width, height), (18, 24, 32))
    draw = ImageDraw.Draw(img, "RGBA")
    for _ in range(4):
        cx = rng.randint(0, width)
        cy = rng.randint(0, height)
        r = rng.randint(40, max(45, min(width, height) // 2))
        draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(16, 185, 129, 90))
    img = img.filter(ImageFilter.GaussianBlur(radius=12))
    img.save(out_path, format="PNG")


async def _try_cloud_flux_trial(
    prompt_en: str,
    width: int,
    height: int,
    seed: int,
    out_path: Path,
) -> tuple[bool, str]:
    """Zero-config cloud FLUX generation when user has not downloaded a local checkpoint yet."""
    encoded = urllib.parse.quote(prompt_en)
    url = (
        f"https://image.pollinations.ai/prompt/{encoded}"
        f"?width={width}&height={height}&seed={seed}&nologo=true&model=flux"
    )
    try:
        async with httpx.AsyncClient(follow_redirects=True, timeout=35.0) as client:
            resp = await client.get(url)
            ctype = (resp.headers.get("content-type") or "").lower()
            if resp.status_code == 200 and ctype.startswith("image/") and len(resp.content) > 2048:
                with Image.open(io.BytesIO(resp.content)) as im:
                    im.convert("RGB").save(out_path, format="PNG")
                return True, "cloud_flux_trial"
            if resp.status_code in (402, 429):
                return False, "rate_limited"
    except Exception:
        pass
    return False, "unavailable"


def _apply_style_preset(prompt: str, negative_prompt: str, style_preset: str) -> tuple[str, str]:
    preset = SD_STYLE_PRESETS.get(style_preset)
    if not preset or style_preset == "none":
        return prompt, negative_prompt
    pos_add = preset["positive"]
    neg_add = preset["negative"]
    final_pos = f"{prompt.strip()}, {pos_add}" if pos_add and pos_add[:18] not in prompt else prompt
    final_neg = (
        f"{negative_prompt.strip()}, {neg_add}".strip(", ")
        if neg_add and neg_add[:18] not in negative_prompt
        else negative_prompt
    )
    return final_pos, final_neg


async def generate_image(
    *,
    prompt: str,
    negative_prompt: str,
    model: str,
    width: int,
    height: int,
    steps: int,
    cfg_scale: float,
    seed: int,
    comfyui_url: str,
    ollama_url: str = "http://127.0.0.1:11434",
    openai_url: str = "http://127.0.0.1:8080/v1",
    search_dirs: list[str] | None = None,
    init_image_base64: str | None = None,
    mask_image_base64: str | None = None,
    strength: float = 0.65,
    sampler: str = "auto",
    scheduler: str = "auto",
    clip_skip: int = -1,
    style_preset: str = "none",
    hires_fix: bool = False,
    hires_scale: float = 1.5,
    hires_strength: float = 0.55,
    hires_upscaler: str = "Latent",
    tiling: bool = False,
    engine_mode: str = "auto",
) -> dict[str, Any]:
    """Generate a real AI image via ComfyUI, built-in stable-diffusion.cpp (Vulkan/CPU), or Cloud FLUX trial."""
    actual_seed = seed if seed >= 0 else random.randint(1, 2_147_483_647)
    image_id = uuid.uuid4().hex[:12]
    file_name = f"{image_id}.png"
    out_path = IMAGES_DIR / file_name

    styled_prompt, styled_neg = _apply_style_preset(prompt, negative_prompt, style_preset)

    # Unit-test fast path
    if engine_mode == "preview_test":
        _render_test_pattern(width, height, actual_seed, out_path)
        embed_a1111_png_info(
            out_path,
            prompt=styled_prompt,
            negative_prompt=styled_neg,
            steps=steps,
            sampler=sampler,
            scheduler=scheduler,
            cfg_scale=cfg_scale,
            seed=actual_seed,
            width=width,
            height=height,
            model=model,
            clip_skip=clip_skip,
            hires_fix=hires_fix,
            hires_scale=hires_scale,
        )
        return {
            "id": image_id,
            "prompt": prompt,
            "negative_prompt": styled_neg,
            "model": model,
            "width": width,
            "height": height,
            "steps": steps,
            "cfg_scale": cfg_scale,
            "seed": actual_seed,
            "sampler": sampler,
            "scheduler": scheduler,
            "clip_skip": clip_skip,
            "hires_fix": hires_fix,
            "file_name": file_name,
            "engine": "test_pattern",
            "created_at": time.time(),
        }

    # Translate any Chinese prompt segments into English while preserving <lora:...> tags
    prompt_en = await ensure_english_prompt(
        styled_prompt, ollama_url=ollama_url, openai_url=openai_url
    )

    # 1. Try local ComfyUI if online and user didn't explicitly pick cloud trial
    if model != "cloud-flux-trial" and await check_comfyui(comfyui_url):
        comfy_sampler = (
            "dpmpp_2m"
            if sampler == "dpm++2m"
            else "dpmpp_2m_sde"
            if sampler == "dpm++2m_sde"
            else "euler_ancestral"
            if sampler in ("auto", "euler_a")
            else sampler
        )
        comfy_scheduler = "normal" if scheduler in ("auto", "discrete") else scheduler
        workflow = {
            "3": {
                "class_type": "KSampler",
                "inputs": {
                    "seed": actual_seed,
                    "steps": steps,
                    "cfg": cfg_scale,
                    "sampler_name": comfy_sampler,
                    "scheduler": comfy_scheduler,
                    "denoise": 1,
                    "model": ["4", 0],
                    "positive": ["6", 0],
                    "negative": ["7", 0],
                    "latent_image": ["5", 0],
                },
            },
            "4": {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": model}},
            "5": {
                "class_type": "EmptyLatentImage",
                "inputs": {"width": width, "height": height, "batch_size": 1},
            },
            "6": {"class_type": "CLIPTextEncode", "inputs": {"text": prompt_en, "clip": ["4", 1]}},
            "7": {
                "class_type": "CLIPTextEncode",
                "inputs": {"text": styled_neg, "clip": ["4", 1]},
            },
            "8": {"class_type": "VAEDecode", "inputs": {"samples": ["3", 0], "vae": ["4", 2]}},
            "9": {
                "class_type": "SaveImage",
                "inputs": {"filename_prefix": "FanDuckAI", "images": ["8", 0]},
            },
        }
        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                r = await client.post(
                    f"{comfyui_url.rstrip('/')}/prompt", json={"prompt": workflow}
                )
                if r.status_code == 200:
                    prompt_id = r.json().get("prompt_id")
                    if prompt_id:
                        for _ in range(60):
                            await asyncio.sleep(1.0)
                            hist = await client.get(
                                f"{comfyui_url.rstrip('/')}/history/{prompt_id}"
                            )
                            if hist.status_code == 200 and prompt_id in hist.json():
                                outputs = hist.json()[prompt_id].get("outputs", {})
                                for node_out in outputs.values():
                                    imgs = node_out.get("images") or []
                                    if imgs:
                                        info = imgs[0]
                                        img_resp = await client.get(
                                            f"{comfyui_url.rstrip('/')}/view",
                                            params={
                                                "filename": info["filename"],
                                                "subfolder": info.get("subfolder", ""),
                                                "type": info.get("type", "output"),
                                            },
                                        )
                                        if img_resp.status_code == 200:
                                            out_path.write_bytes(img_resp.content)
                                            embed_a1111_png_info(
                                                out_path,
                                                prompt=styled_prompt,
                                                negative_prompt=styled_neg,
                                                steps=steps,
                                                sampler=comfy_sampler,
                                                scheduler=comfy_scheduler,
                                                cfg_scale=cfg_scale,
                                                seed=actual_seed,
                                                width=width,
                                                height=height,
                                                model=model,
                                                clip_skip=clip_skip,
                                            )
                                            return {
                                                "id": image_id,
                                                "prompt": prompt,
                                                "negative_prompt": styled_neg,
                                                "model": model,
                                                "width": width,
                                                "height": height,
                                                "steps": steps,
                                                "cfg_scale": cfg_scale,
                                                "seed": actual_seed,
                                                "sampler": comfy_sampler,
                                                "scheduler": comfy_scheduler,
                                                "file_name": file_name,
                                                "engine": "comfyui",
                                                "created_at": time.time(),
                                            }
        except Exception:
            pass

    # 2. Built-in native stable-diffusion.cpp (Vulkan / CPU) using local single-file checkpoint
    checkpoints = find_local_image_checkpoints(search_dirs or [])
    loras = find_local_loras(search_dirs or [])
    target_ckpt: Path | None = None
    if model != "cloud-flux-trial" and checkpoints:
        target_ckpt = next((p for p in checkpoints if p.name == model), checkpoints[0])

    if target_ckpt and find_sdcpp_executable():
        temp_init: Path | None = None
        temp_mask: Path | None = None
        safe_w = max(256, min(1024, (width // 64) * 64))
        safe_h = max(256, min(1024, (height // 64) * 64))
        try:
            if init_image_base64:
                raw_b64 = init_image_base64.split(",")[-1]
                with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as tf:
                    temp_init = Path(tf.name)
                with Image.open(io.BytesIO(base64.b64decode(raw_b64))) as ref_im:
                    ref_im.convert("RGB").resize((safe_w, safe_h), Image.Resampling.LANCZOS).save(
                        temp_init, format="PNG"
                    )

            if mask_image_base64 and temp_init:
                raw_mask_b64 = mask_image_base64.split(",")[-1]
                with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as mf:
                    temp_mask = Path(mf.name)
                with Image.open(io.BytesIO(base64.b64decode(raw_mask_b64))) as m_im:
                    m_im.convert("L").resize((safe_w, safe_h), Image.Resampling.NEAREST).save(
                        temp_mask, format="PNG"
                    )

            lora_dir = loras[0].parent if loras else target_ckpt.parent

            ok, engine_or_err, applied = await run_sdcpp_generation(
                checkpoint_path=target_ckpt,
                prompt_en=prompt_en,
                negative_prompt=styled_neg,
                width=safe_w,
                height=safe_h,
                steps=steps,
                cfg_scale=cfg_scale,
                seed=actual_seed,
                out_path=out_path,
                init_image_path=temp_init,
                mask_image_path=temp_mask,
                strength=strength,
                sampler=sampler,
                scheduler=scheduler,
                clip_skip=clip_skip,
                hires_fix=hires_fix,
                hires_scale=hires_scale,
                hires_strength=hires_strength,
                hires_upscaler=hires_upscaler,
                tiling=tiling,
                lora_dir=lora_dir,
            )
            if ok:
                with Image.open(out_path) as out_im:
                    final_w, final_h = out_im.size
                embed_a1111_png_info(
                    out_path,
                    prompt=styled_prompt,
                    negative_prompt=styled_neg,
                    steps=applied.get("steps", steps),
                    sampler=applied.get("sampler", sampler),
                    scheduler=applied.get("scheduler", scheduler),
                    cfg_scale=applied.get("cfg_scale", cfg_scale),
                    seed=actual_seed,
                    width=final_w,
                    height=final_h,
                    model=target_ckpt.name,
                    clip_skip=clip_skip,
                    hires_fix=hires_fix,
                    hires_scale=hires_scale,
                )
                return {
                    "id": image_id,
                    "prompt": prompt,
                    "negative_prompt": styled_neg,
                    "model": target_ckpt.name,
                    "width": final_w,
                    "height": final_h,
                    "steps": applied.get("steps", steps),
                    "cfg_scale": applied.get("cfg_scale", cfg_scale),
                    "seed": actual_seed,
                    "sampler": applied.get("sampler", sampler),
                    "scheduler": applied.get("scheduler", scheduler),
                    "clip_skip": clip_skip,
                    "hires_fix": hires_fix,
                    "file_name": file_name,
                    "engine": engine_or_err,
                    "created_at": time.time(),
                }
            raise RuntimeError(f"本地绘图引擎执行失败：{engine_or_err}")
        finally:
            if temp_init and temp_init.exists():
                temp_init.unlink(missing_ok=True)
            if temp_mask and temp_mask.exists():
                temp_mask.unlink(missing_ok=True)

    # 3. No local image checkpoint installed yet -> try Cloud FLUX instant trial
    if engine_mode != "local_only":
        clean_cloud_prompt = urllib.parse.unquote(prompt_en)
        ok_cloud, reason = await _try_cloud_flux_trial(
            prompt_en=clean_cloud_prompt,
            width=width,
            height=height,
            seed=actual_seed,
            out_path=out_path,
        )
        if ok_cloud:
            # If user used Inpainting mask in cloud trial mode, smoothly feather-blend painted region
            if init_image_base64 and mask_image_base64:
                try:
                    raw_init = base64.b64decode(init_image_base64.split(",")[-1])
                    raw_mask = base64.b64decode(mask_image_base64.split(",")[-1])
                    with (
                        Image.open(io.BytesIO(raw_init)) as base_im,
                        Image.open(io.BytesIO(raw_mask)) as mask_im,
                        Image.open(out_path) as gen_im,
                    ):
                        b_rgb = base_im.convert("RGB").resize((width, height), Image.Resampling.LANCZOS)
                        g_rgb = gen_im.convert("RGB").resize((width, height), Image.Resampling.LANCZOS)
                        m_l = (
                            mask_im.convert("L")
                            .resize((width, height), Image.Resampling.BILINEAR)
                            .filter(ImageFilter.GaussianBlur(radius=6))
                        )
                        Image.composite(g_rgb, b_rgb, m_l).save(out_path, format="PNG")
                except Exception:
                    pass

            embed_a1111_png_info(
                out_path,
                prompt=styled_prompt,
                negative_prompt=styled_neg,
                steps=steps,
                sampler="flux_euler",
                scheduler="simple",
                cfg_scale=cfg_scale,
                seed=actual_seed,
                width=width,
                height=height,
                model="FLUX.1-Trial",
            )
            return {
                "id": image_id,
                "prompt": prompt,
                "negative_prompt": styled_neg,
                "model": "FLUX.1-Trial (免配体验)",
                "width": width,
                "height": height,
                "steps": steps,
                "cfg_scale": cfg_scale,
                "seed": actual_seed,
                "sampler": "flux_euler",
                "scheduler": "simple",
                "file_name": file_name,
                "engine": "cloud_flux_trial",
                "created_at": time.time(),
            }
        if reason == "rate_limited":
            raise RuntimeError(
                "尚未下载本地绘图模型，且免配置在线体验通道触发频率限制（每45秒1张）。"
                "请点击『一键下载 DreamShaper8-LCM 本地模型 (1.99 GB)』，下载后即可本机无限次高速离线出图！"
            )

    raise RuntimeError(
        "尚未安装本地 Stable Diffusion 绘图模型权重。请点击『一键下载 DreamShaper8-LCM 本地模型 (1.99 GB)』后即可离线生成图像。"
    )
