"""Built-in native stable-diffusion.cpp (Vulkan / CPU / Metal) engine, LoRA scanner, PNG Info, and Magic Prompt."""

from __future__ import annotations

import asyncio
import io
import json
import re
import subprocess
import sys
from pathlib import Path
from typing import Any

import httpx
from PIL import Image, PngImagePlugin

from app.adapters.llamacpp_engine import LLAMACPP_BASE_URL, llamacpp_runtime
from app.adapters.llm_adapter import check_ollama, complete_once

_CJK_RE = re.compile(r"[\u4e00-\u9fff]")
_LORA_TAG_RE = re.compile(r"<lora:[^>]+>", re.IGNORECASE)

ALLOWED_SAMPLERS = {
    "euler",
    "euler_a",
    "heun",
    "dpm2",
    "dpm++2s_a",
    "dpm++2m",
    "dpm++2mv2",
    "dpm++2m_sde",
    "ipndm",
    "lcm",
    "ddim_trailing",
    "tcd",
}

ALLOWED_SCHEDULERS = {
    "discrete",
    "karras",
    "exponential",
    "ays",
    "gits",
    "sgm_uniform",
    "simple",
    "smoothstep",
    "lcm",
}

SD_STYLE_PRESETS: dict[str, dict[str, str]] = {
    "none": {
        "label": "原汁原味",
        "positive": "",
        "negative": "low quality, blurry, watermark, deformed, bad anatomy, ugly",
    },
    "realistic": {
        "label": "超写实摄影",
        "positive": "RAW photo, photorealistic, shot on Sony A7R V 85mm f/1.4 lens, natural skin texture, subsurface scattering, soft volumetric lighting, ultra detailed, 8k uhd",
        "negative": "cartoon, anime, 3d render, painting, illustration, plastic skin, blurry, deformed hands, extra fingers, bad anatomy, watermark",
    },
    "anime": {
        "label": "二次元动漫",
        "positive": "masterpiece, best quality, ultra-detailed anime key visual, vibrant cel shading, expressive eyes, clean lineart, makoto shinkai atmospheric lighting, pixiv featured",
        "negative": "photorealistic, 3d, lowres, bad anatomy, bad hands, missing fingers, extra digit, fewer digits, blurry, watermark, signature",
    },
    "ghibli": {
        "label": "吉卜力治愈",
        "positive": "Studio Ghibli inspired hand-painted animation background, lush watercolor textures, warm nostalgic sunlight, whimsical clouds, healing pastel palette, Hayao Miyazaki aesthetic",
        "negative": "dark, horror, photorealistic, harsh neon, noisy, blurry, low quality, deformed, watermark",
    },
    "chinese_ink": {
        "label": "东方国风水墨",
        "positive": "traditional Chinese ink wash masterpiece, elegant xuan paper texture, poetic mist and golden accents, Oriental aesthetic, delicate brushwork, ethereal composition",
        "negative": "modern plastic, neon cyberpunk, ugly, deformed, blurry, watermark, western text",
    },
    "cyberpunk": {
        "label": "赛博朋克",
        "positive": "cyberpunk futuristic metropolis, holographic neon reflections on rain-slick asphalt, moody teal and magenta rim lighting, anamorphic lens flare, Unreal Engine 5 cinematic render, 8k",
        "negative": " rustic, medieval, blurry, washed out, low contrast, bad anatomy, watermark",
    },
    "3d_toy": {
        "label": "3D 盲盒潮玩",
        "positive": "cute Pop Mart blind box vinyl figure, Octane Render, C4D studio softbox lighting, smooth subsurface clay & matte PVC material, tilt-shift miniature photography, 8k",
        "negative": "2d sketch, flat, gritty, horror, lowres, jagged edges, blurry, deformed, watermark",
    },
    "cinematic": {
        "label": "电影胶片",
        "positive": "cinematic film still, ARRI Alexa 65 anamorphic lens, dramatic chiaroscuro lighting, Kodak Portra 400 subtle film grain, rich color grading, shallow depth of field, masterpiece",
        "negative": "amateur snapshot, overexposed, flat lighting, cartoon, blurry, deformed, watermark",
    },
    "architecture": {
        "label": "建筑与室内",
        "positive": "award-winning architectural photography, ArchDaily featured, minimalist organic materials, golden hour Tyndall light rays, crisp geometry, ultra wide angle, 8k photorealistic",
        "negative": "cluttered, distorted perspective, crooked lines, blurry, lowres, people, watermark",
    },
    "pixel": {
        "label": "精美像素风",
        "positive": "16-bit HD-2D pixel art masterpiece, Octopath Traveler atmospheric lighting, crisp pixel clusters, rich dithering, nostalgic fantasy game aesthetic",
        "negative": "blurry anti-aliasing, realistic photo, 3d smooth mesh, messy artifacts, watermark",
    },
}

# Offline fallback dictionary for common Chinese visual concepts when completely air-gapped
_OFFLINE_ZH_DICT: list[tuple[str, str]] = [
    ("小黄鸭", "cute fluffy yellow duckling"),
    ("小鸭子", "cute duckling"),
    ("鸭子", "duck"),
    ("小猫", "cute fluffy kitten"),
    ("橘白小猫", "fluffy ginger and white kitten"),
    ("猫咪", "cute cat"),
    ("猫", "cat"),
    ("小狗", "cute puppy"),
    ("狗", "dog"),
    ("汉服少女", "elegant young Chinese woman in flowing Hanfu"),
    ("女孩", "young girl"),
    ("少女", "young woman"),
    ("男孩", "young boy"),
    ("宇航员", "astronaut"),
    ("机甲", "futuristic mecha"),
    ("机器人", "futuristic robot"),
    ("游动", "swimming gently "),
    ("撑伞", "holding a translucent umbrella "),
    ("坐在", "sitting on "),
    ("站在", "standing on "),
    ("漫步", "strolling through "),
    ("奔跑", "running "),
    ("湖面上", "calm reflective lake water"),
    ("湖面", "reflective lake surface"),
    ("雪地上", "snow-covered ground"),
    ("雪地", "snowy landscape"),
    ("下雪", "falling snow"),
    ("雪花", "floating snowflakes"),
    ("樱花", "blooming cherry blossoms"),
    ("江南水乡", "traditional Jiangnan water town with stone bridges"),
    ("古镇", "ancient riverside town"),
    ("森林", "misty forest"),
    ("海边", "ocean beach"),
    ("星空", "starry night sky"),
    ("银河", "Milky Way galaxy"),
    ("极光", "aurora borealis"),
    ("阳光", "warm golden sunlight"),
    ("雨夜", "rainy night"),
    ("霓虹", "glowing neon lights"),
    ("波光粼粼", "sparkling water ripples"),
    ("赛博朋克", "cyberpunk neon city"),
    ("城市", "cityscape"),
    ("古风", "traditional Chinese aesthetic"),
    ("水墨", "ink wash painting"),
    ("动漫", "anime illustration"),
    ("写实", "photorealistic, ultra detailed"),
    ("高清", "8k, sharp focus, masterpiece"),
]


def find_sdcpp_executable() -> Path | None:
    """Locate bundled stable-diffusion.cpp CLI executable in dev or PyInstaller/Electron bundle."""
    exe_name = "sd-cli.exe" if sys.platform == "win32" else "sd-cli"
    candidates: list[Path] = []

    if getattr(sys, "frozen", False):
        exe_dir = Path(sys.executable).resolve().parent
        candidates.append(exe_dir / "engines" / "sdcpp" / exe_name)
        candidates.append(exe_dir.parent / "engines" / "sdcpp" / exe_name)

    here = Path(__file__).resolve()
    backend_root = here.parents[2]
    candidates.append(backend_root / "engines" / "sdcpp" / exe_name)

    for c in candidates:
        if c.exists() and c.is_file():
            return c
    return None


def detect_sdcpp_devices() -> list[dict[str, str]]:
    """Return compute devices supported by bundled stable-diffusion.cpp (e.g. Vulkan0, CPU)."""
    exe = find_sdcpp_executable()
    if not exe:
        return []
    try:
        kwargs: dict[str, Any] = {
            "capture_output": True,
            "text": True,
            "encoding": "utf-8",
            "errors": "replace",
            "timeout": 4,
            "check": False,
            "cwd": str(exe.parent),
        }
        if sys.platform == "win32":
            kwargs["creationflags"] = subprocess.CREATE_NO_WINDOW
        proc = subprocess.run([str(exe), "--list-devices"], **kwargs)
        devices: list[dict[str, str]] = []
        for line in (proc.stdout or "").splitlines():
            if "\t" in line:
                dev_id, desc = line.split("\t", 1)
                devices.append({"id": dev_id.strip(), "name": desc.strip()})
        return devices
    except Exception:
        return []


def is_lora_weight(path: Path) -> bool:
    """Return True if path looks like a Stable Diffusion LoRA weight (.safetensors)."""
    if not path.exists() or not path.is_file():
        return False
    low = path.name.lower()
    if not low.endswith(".safetensors"):
        return False
    if re.match(r"^model-\d+-of-\d+\.safetensors$", low):
        return False
    if any(k in low for k in ("wan2", "wan_", "svd", "animatediff", "vae")):
        return False
    parts_low = [p.lower() for p in path.parts]
    if "lora" in low or "loras" in parts_low:
        return True
    size_mb = path.stat().st_size / (1024 * 1024)
    return 2.0 <= size_mb < 420.0


def is_valid_image_checkpoint(path: Path) -> bool:
    """Return True if file is a full single-file image diffusion checkpoint (excluding LoRAs & LLM shards)."""
    if not path.exists() or not path.is_file():
        return False
    low = path.name.lower()
    if re.match(r"^model-\d+-of-\d+\.safetensors$", low):
        return False
    if any(k in low for k in ("wan2", "wan_", "svd", "animatediff")):
        return False
    if not low.endswith((".safetensors", ".ckpt")):
        return False
    if is_lora_weight(path):
        return False
    return True


async def ensure_english_prompt(prompt: str, ollama_url: str, openai_url: str) -> str:
    """Translate Chinese segments in prompt to English while keeping <lora:name:weight> tags intact."""
    lora_tags = _LORA_TAG_RE.findall(prompt)
    clean_prompt = _LORA_TAG_RE.sub("", prompt).strip()

    if not _CJK_RE.search(clean_prompt):
        return f"{clean_prompt} {' '.join(lora_tags)}".strip()

    translated_core: str | None = None

    # 1. Try built-in llama.cpp if currently online
    if llamacpp_runtime.active_model_name:
        try:
            async with httpx.AsyncClient(timeout=8.0) as client:
                r = await client.post(
                    f"{LLAMACPP_BASE_URL}/v1/chat/completions",
                    json={
                        "model": llamacpp_runtime.active_model_name,
                        "messages": [
                            {
                                "role": "system",
                                "content": "Translate the user's Stable Diffusion image prompt into concise English visual tags. Keep existing English tags and (weights:1.2) intact. Output ONLY the English prompt.",
                            },
                            {"role": "user", "content": clean_prompt},
                        ],
                        "temperature": 0.2,
                        "max_tokens": 200,
                    },
                )
                if r.status_code == 200:
                    cand = (
                        ((r.json().get("choices") or [{}])[0].get("message") or {}).get("content")
                        or ""
                    ).strip().strip("\"'")
                    if cand and not _CJK_RE.search(cand):
                        translated_core = cand
        except Exception:
            pass

    # 2. Try local Ollama LLM if online & has at least 1 model
    if not translated_core:
        ollama_state = await check_ollama(ollama_url)
        if ollama_state["online"] and ollama_state["models"]:
            local_llm = ollama_state["models"][0]
            sys_msg = (
                "Translate the user's image generation prompt into concise, natural English visual description "
                "for Stable Diffusion. Keep any existing English style tags intact. Output ONLY the final English prompt."
            )
            reply, engine = await complete_once(
                provider="ollama",
                model=local_llm,
                messages=[
                    {"role": "system", "content": sys_msg},
                    {"role": "user", "content": clean_prompt},
                ],
                ollama_url=ollama_url,
                openai_url=openai_url,
                temperature=0.2,
                max_tokens=200,
            )
            cleaned = reply.strip().strip('"').strip("'")
            if cleaned and engine != "demo_fallback" and not _CJK_RE.search(cleaned):
                translated_core = cleaned

    # 3. Fast lightweight HTTP translation for Chinese segments
    if not translated_core:
        try:
            async with httpx.AsyncClient(timeout=4.5, follow_redirects=True) as client:
                r = await client.get(
                    "https://translate.googleapis.com/translate_a/single",
                    params={"client": "gtx", "sl": "zh-CN", "tl": "en", "dt": "t", "q": clean_prompt},
                )
                if r.status_code == 200:
                    data = r.json()
                    t = "".join(seg[0] for seg in (data[0] or []) if seg and seg[0]).strip()
                    if t:
                        translated_core = t
        except Exception:
            pass

    if not translated_core:
        try:
            async with httpx.AsyncClient(timeout=4.5, follow_redirects=True) as client:
                r = await client.get(
                    "https://api.mymemory.translated.net/get",
                    params={"q": clean_prompt, "langpair": "zh|en"},
                )
                if r.status_code == 200:
                    t = ((r.json().get("responseData") or {}).get("translatedText") or "").strip()
                    if t:
                        translated_core = t
        except Exception:
            pass

    # 4. Air-gapped offline dictionary fallback
    if not translated_core:
        out = clean_prompt
        for zh, en in _OFFLINE_ZH_DICT:
            out = out.replace(zh, f" {en} ")
        translated_core = re.sub(r"\s+", " ", out).strip()

    if lora_tags:
        return f"{translated_core} {' '.join(lora_tags)}".strip()
    return translated_core


async def enhance_sd_prompt(
    raw_prompt: str,
    style_preset: str,
    ollama_url: str,
    openai_url: str,
) -> dict[str, str]:
    """Expand a brief user idea into a rich Stable Diffusion prompt + matched negative prompt."""
    seed_idea = raw_prompt.strip() or "静谧雪地上的橘白小猫"
    lora_tags = _LORA_TAG_RE.findall(seed_idea)
    core_idea = _LORA_TAG_RE.sub("", seed_idea).strip()
    preset = SD_STYLE_PRESETS.get(style_preset) or SD_STYLE_PRESETS["none"]

    # Try active local LLM (built-in llama.cpp or Ollama) for creative bilingual expansion
    sys_instruction = (
        "你是一位顶级的 Stable Diffusion 提示词架构师。请将用户的简短画面想法扩写为高质量的中英双语混合 Stable Diffusion 提示词："
        "前半部分用精炼优美的中文补充构图、主体细节、光影氛围与镜头景深（不超过45字），后半部分附上英文专业画质与光影 Tag（如 masterpiece, best quality, volumetric lighting, 8k, detailed texture）。"
        "直接输出最终提示词文本，不要任何解释、引号或前缀。"
    )
    expanded: str | None = None

    if llamacpp_runtime.active_model_name:
        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                r = await client.post(
                    f"{LLAMACPP_BASE_URL}/v1/chat/completions",
                    json={
                        "model": llamacpp_runtime.active_model_name,
                        "messages": [
                            {"role": "system", "content": sys_instruction},
                            {
                                "role": "user",
                                "content": f"风格倾向：{preset['label']}\n原始想法：{core_idea}",
                            },
                        ],
                        "temperature": 0.6,
                        "max_tokens": 220,
                    },
                )
                if r.status_code == 200:
                    cand = (
                        ((r.json().get("choices") or [{}])[0].get("message") or {}).get("content")
                        or ""
                    ).strip().strip("\"'")
                    if len(cand) > len(core_idea):
                        expanded = re.sub(r"<think>[\s\S]*?</think>", "", cand).strip()
        except Exception:
            pass

    if not expanded:
        ollama_state = await check_ollama(ollama_url)
        if ollama_state["online"] and ollama_state["models"]:
            reply, engine = await complete_once(
                provider="ollama",
                model=ollama_state["models"][0],
                messages=[
                    {"role": "system", "content": sys_instruction},
                    {"role": "user", "content": f"风格倾向：{preset['label']}\n原始想法：{core_idea}"},
                ],
                ollama_url=ollama_url,
                openai_url=openai_url,
                temperature=0.6,
                max_tokens=220,
            )
            cleaned = re.sub(r"<think>[\s\S]*?</think>", "", reply).strip().strip("\"'")
            if cleaned and engine != "demo_fallback" and len(cleaned) > len(core_idea):
                expanded = cleaned

    # Zero-LLM instant SD Master Prompt Composer fallback
    if not expanded:
        style_tail = preset["positive"] or (
            "masterpiece, best quality, intricate details, dramatic volumetric lighting, "
            "cinematic composition, shallow depth of field, ultra-detailed, 8k uhd"
        )
        expanded = f"{core_idea}，精致构图与丰富环境细节，电影级自然体积光影，细腻材质纹理, {style_tail}"

    if lora_tags:
        expanded = f"{expanded} {' '.join(lora_tags)}"

    return {
        "prompt": expanded,
        "negative_prompt": preset["negative"],
    }


def embed_a1111_png_info(
    png_path: Path,
    *,
    prompt: str,
    negative_prompt: str,
    steps: int,
    sampler: str,
    scheduler: str,
    cfg_scale: float,
    seed: int,
    width: int,
    height: int,
    model: str,
    clip_skip: int = -1,
    hires_fix: bool = False,
    hires_scale: float = 1.5,
) -> None:
    """Write standard Automatic1111 / SD WebUI compatible 'parameters' PNG metadata chunk."""
    if not png_path.exists():
        return
    try:
        meta_parts = [
            f"Steps: {steps}",
            f"Sampler: {sampler}",
            f"Schedule type: {scheduler}",
            f"CFG scale: {cfg_scale}",
            f"Seed: {seed}",
            f"Size: {width}x{height}",
            f"Model: {model}",
        ]
        if clip_skip > 0:
            meta_parts.append(f"Clip skip: {clip_skip}")
        if hires_fix:
            meta_parts.append(f"Hires upscale: {hires_scale}")
        meta_Parts_str = ", ".join(meta_parts)
        parameters_blob = f"{prompt}\nNegative prompt: {negative_prompt}\n{meta_Parts_str}"

        with Image.open(png_path) as im:
            pnginfo = PngImagePlugin.PngInfo()
            pnginfo.add_text("parameters", parameters_blob)
            pnginfo.add_text("Software", "FanDuck AI Studio (Stable Diffusion Engine)")
            im.save(png_path, format="PNG", pnginfo=pnginfo)
    except Exception:
        pass


def parse_png_info(image_bytes: bytes) -> dict[str, Any]:
    """Parse Stable Diffusion generation metadata from A1111 / Forge / Civitai / ComfyUI / FanDuck PNGs."""
    with Image.open(io.BytesIO(image_bytes)) as im:
        width, height = im.size
        info = dict(im.info or {})

    raw_params = (
        info.get("parameters")
        or info.get("Comment")
        or info.get("Description")
        or info.get("UserComment")
        or ""
    )
    if isinstance(raw_params, bytes):
        raw_params = raw_params.decode("utf-8", errors="replace")
    raw_params = str(raw_params).strip()

    result: dict[str, Any] = {
        "has_metadata": False,
        "raw_text": raw_params,
        "prompt": "",
        "negative_prompt": "",
        "steps": 20,
        "sampler": "auto",
        "scheduler": "auto",
        "cfg_scale": 7.0,
        "seed": -1,
        "width": width,
        "height": height,
        "model": "",
        "clip_skip": -1,
    }

    # Case 1: Standard A1111 / Forge / sd.cpp / FanDuck 'parameters' text block
    if raw_params and ("Steps:" in raw_params or "Negative prompt:" in raw_params):
        result["has_metadata"] = True
        lines = raw_params.splitlines()
        kv_line = ""
        if lines and "Steps:" in lines[-1]:
            kv_line = lines[-1]
            body = "\n".join(lines[:-1])
        else:
            body = raw_params

        if "Negative prompt:" in body:
            pos_part, neg_part = body.split("Negative prompt:", 1)
            result["prompt"] = pos_part.strip()
            result["negative_prompt"] = neg_part.strip()
        else:
            result["prompt"] = body.strip()

        if kv_line:
            pairs: dict[str, str] = {}
            for chunk in kv_line.split(","):
                if ":" in chunk:
                    k, v = chunk.split(":", 1)
                    pairs[k.strip().lower()] = v.strip()
            if "steps" in pairs:
                try:
                    result["steps"] = int(float(pairs["steps"]))
                except ValueError:
                    pass
            if "sampler" in pairs:
                s_low = pairs["sampler"].lower().replace(" ", "_")
                for cand in ALLOWED_SAMPLERS:
                    if cand in s_low or s_low.startswith(cand):
                        result["sampler"] = cand
                        break
            if "schedule type" in pairs:
                sch_low = pairs["schedule type"].lower()
                if sch_low in ALLOWED_SCHEDULERS:
                    result["scheduler"] = sch_low
            if "cfg scale" in pairs:
                try:
                    result["cfg_scale"] = float(pairs["cfg scale"])
                except ValueError:
                    pass
            if "seed" in pairs:
                try:
                    result["seed"] = int(pairs["seed"])
                except ValueError:
                    pass
            if "size" in pairs and "x" in pairs["size"].lower():
                try:
                    w_s, h_s = pairs["size"].lower().split("x", 1)
                    result["width"] = int(w_s)
                    result["height"] = int(h_s)
                except ValueError:
                    pass
            if "model" in pairs:
                result["model"] = pairs["model"]
            if "clip skip" in pairs:
                try:
                    result["clip_skip"] = int(pairs["clip skip"])
                except ValueError:
                    pass
        return result

    # Case 2: ComfyUI workflow 'prompt' JSON embedded in PNG chunk
    comfy_raw = info.get("prompt")
    if comfy_raw:
        try:
            graph = json.loads(comfy_raw if isinstance(comfy_raw, str) else comfy_raw.decode("utf-8"))
            if isinstance(graph, dict):
                texts: list[str] = []
                for node in graph.values():
                    if not isinstance(node, dict):
                        continue
                    ctype = str(node.get("class_type") or "")
                    inputs = node.get("inputs") or {}
                    if "CLIPTextEncode" in ctype and isinstance(inputs.get("text"), str):
                        texts.append(inputs["text"])
                    if "KSampler" in ctype:
                        if "steps" in inputs:
                            result["steps"] = int(inputs["steps"])
                        if "cfg" in inputs:
                            result["cfg_scale"] = float(inputs["cfg"])
                        if "seed" in inputs:
                            result["seed"] = int(inputs["seed"])
                    if "CheckpointLoader" in ctype and isinstance(inputs.get("ckpt_name"), str):
                        result["model"] = inputs["ckpt_name"]
                if texts:
                    result["prompt"] = texts[0]
                    if len(texts) > 1:
                        result["negative_prompt"] = texts[1]
                result["has_metadata"] = True
                result["raw_text"] = json.dumps(graph, ensure_ascii=False, indent=2)[:1500]
                return result
        except Exception:
            pass

    if raw_params:
        result["has_metadata"] = True
        result["prompt"] = raw_params

    return result


async def run_sdcpp_generation(
    *,
    checkpoint_path: Path,
    prompt_en: str,
    negative_prompt: str,
    width: int,
    height: int,
    steps: int,
    cfg_scale: float,
    seed: int,
    out_path: Path,
    init_image_path: Path | None = None,
    mask_image_path: Path | None = None,
    strength: float = 0.65,
    sampler: str = "auto",
    scheduler: str = "auto",
    clip_skip: int = -1,
    hires_fix: bool = False,
    hires_scale: float = 1.5,
    hires_strength: float = 0.55,
    hires_upscaler: str = "Latent",
    tiling: bool = False,
    lora_dir: Path | None = None,
) -> tuple[bool, str, dict[str, Any]]:
    """Run bundled stable-diffusion.cpp CLI asynchronously. Returns (success, engine_or_err, applied_meta)."""
    exe = find_sdcpp_executable()
    if not exe:
        return False, "未找到内置 sd-cli 引擎", {}

    low_name = checkpoint_path.name.lower()
    actual_steps = steps
    actual_cfg = cfg_scale
    actual_sampler = sampler if sampler in ALLOWED_SAMPLERS else "euler_a"
    actual_scheduler = scheduler if scheduler in ALLOWED_SCHEDULERS else ""

    if sampler == "auto" or sampler not in ALLOWED_SAMPLERS:
        if "lcm" in low_name or "lcm" in prompt_en.lower() or "hyper-sd" in prompt_en.lower():
            actual_sampler = "lcm" if "lcm" in low_name or "lcm" in prompt_en.lower() else "euler_a"
            if steps >= 15:
                actual_steps = 6 if "lcm" in low_name else 8
            if cfg_scale >= 4.0:
                actual_cfg = 1.8
        elif "turbo" in low_name:
            actual_sampler = "euler_a"
            if steps >= 12:
                actual_steps = 4
            if cfg_scale >= 3.5:
                actual_cfg = 1.5
        else:
            actual_sampler = "euler_a"

    safe_w = max(256, min(1024, (width // 64) * 64))
    safe_h = max(256, min(1024, (height // 64) * 64))

    cmd = [
        str(exe),
        "-m",
        str(checkpoint_path),
        "-p",
        prompt_en,
        "-n",
        negative_prompt,
        "-W",
        str(safe_w),
        "-H",
        str(safe_h),
        "--steps",
        str(actual_steps),
        "--cfg-scale",
        str(actual_cfg),
        "--sampling-method",
        actual_sampler,
        "-s",
        str(seed),
        "--vae-tiling",
        "-o",
        str(out_path),
    ]

    if actual_scheduler:
        cmd.extend(["--scheduler", actual_scheduler])

    if clip_skip in (1, 2, 3, 4):
        cmd.extend(["--clip-skip", str(clip_skip)])

    if lora_dir and lora_dir.exists() and "<lora:" in prompt_en.lower():
        cmd.extend(["--lora-model-dir", str(lora_dir)])

    if init_image_path and init_image_path.exists():
        cmd.extend(["-i", str(init_image_path), "--strength", str(round(strength, 2))])
        if mask_image_path and mask_image_path.exists():
            cmd.extend(["--mask", str(mask_image_path)])

    if hires_fix and not init_image_path:
        safe_scale = round(max(1.2, min(2.0, hires_scale)), 2)
        safe_h_str = round(max(0.2, min(0.85, hires_strength)), 2)
        safe_upscaler = (
            hires_upscaler
            if hires_upscaler in ("Latent", "Lanczos", "Nearest", "Latent (bicubic)")
            else "Latent"
        )
        cmd.extend(
            [
                "--hires",
                "--hires-scale",
                str(safe_scale),
                "--hires-denoising-strength",
                str(safe_h_str),
                "--hires-upscaler",
                safe_upscaler,
            ]
        )

    if tiling:
        cmd.append("--circular")

    def _invoke() -> subprocess.CompletedProcess[str]:
        kwargs: dict[str, Any] = {
            "capture_output": True,
            "text": True,
            "encoding": "utf-8",
            "errors": "replace",
            "timeout": 420,
            "check": False,
            "cwd": str(exe.parent),
        }
        if sys.platform == "win32":
            kwargs["creationflags"] = subprocess.CREATE_NO_WINDOW
        return subprocess.run(cmd, **kwargs)

    proc = await asyncio.to_thread(_invoke)
    applied = {
        "steps": actual_steps,
        "cfg_scale": actual_cfg,
        "sampler": actual_sampler,
        "scheduler": actual_scheduler or "default",
    }
    if proc.returncode == 0 and out_path.exists() and out_path.stat().st_size > 1024:
        used_vulkan = "vulkan" in (proc.stdout + proc.stderr).lower()
        return True, "sdcpp_vulkan" if used_vulkan else "sdcpp_cpu", applied

    err_tail = ((proc.stderr or "") + "\n" + (proc.stdout or "")).strip()[-320:]
    return False, err_tail or f"sd-cli exited with {proc.returncode}", applied
