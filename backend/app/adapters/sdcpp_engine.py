"""Built-in native stable-diffusion.cpp (Vulkan / CPU / Metal) discovery, prompt translation, and runner."""

from __future__ import annotations

import asyncio
import re
import subprocess
import sys
from pathlib import Path
from typing import Any

import httpx

from app.adapters.llm_adapter import check_ollama, complete_once

_CJK_RE = re.compile(r"[\u4e00-\u9fff]")

# Offline fallback dictionary for common Chinese visual concepts when completely air-gapped
_OFFLINE_ZH_DICT: list[tuple[str, str]] = [
    ("小黄鸭", "cute fluffy yellow duckling"),
    ("小鸭子", "cute duckling"),
    ("鸭子", "duck"),
    ("小猫", "cute fluffy kitten"),
    ("猫咪", "cute cat"),
    ("猫", "cat"),
    ("小狗", "cute puppy"),
    ("狗", "dog"),
    ("女孩", "young girl"),
    ("少女", "young woman"),
    ("男孩", "young boy"),
    ("宇航员", "astronaut"),
    ("机器人", "futuristic robot"),
    ("游动", "swimming gently "),
    ("坐在", "sitting on "),
    ("站在", "standing on "),
    ("奔跑", "running "),
    ("湖面上", "calm reflective lake water"),
    ("湖面", "reflective lake surface"),
    ("雪地上", "snow-covered ground"),
    ("雪地", "snowy landscape"),
    ("下雪", "falling snow"),
    ("雪花", "floating snowflakes"),
    ("森林", "misty forest"),
    ("海边", "ocean beach"),
    ("星空", "starry night sky"),
    ("阳光", "warm golden sunlight"),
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

    # 1. PyInstaller frozen bundle: resources/backend/openloc-backend.exe -> sibling engines/sdcpp/
    if getattr(sys, "frozen", False):
        exe_dir = Path(sys.executable).resolve().parent
        candidates.append(exe_dir / "engines" / "sdcpp" / exe_name)
        candidates.append(exe_dir.parent / "engines" / "sdcpp" / exe_name)

    # 2. Dev workspace: backend/app/adapters/sdcpp_engine.py -> backend/engines/sdcpp/
    here = Path(__file__).resolve()
    backend_root = here.parents[2]
    candidates.append(backend_root / "engines" / "sdcpp" / exe_name)

    for c in candidates:
        if c.exists() and c.is_file():
            return c
    return None


def detect_sdcpp_devices() -> list[dict[str, str]]:
    """Return compute devices supported by bundled stable-diffusion.cpp (e.g. Vulkan0 Intel/AMD/NVIDIA, CPU)."""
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


def is_valid_image_checkpoint(path: Path) -> bool:
    """Return True if file is a usable single-file image diffusion model (excluding multi-part LLM shards)."""
    if not path.exists() or not path.is_file():
        return False
    low = path.name.lower()
    if re.match(r"^model-\d+-of-\d+\.safetensors$", low):
        return False
    if any(k in low for k in ("wan2", "wan_", "svd", "animatediff")):
        return False
    return low.endswith((".safetensors", ".ckpt"))


async def ensure_english_prompt(prompt: str, ollama_url: str, openai_url: str) -> str:
    """Translate Chinese segments in prompt to English so CLIP encoders render accurately."""
    if not _CJK_RE.search(prompt):
        return prompt

    # 1. Try local Ollama LLM if online & has at least 1 model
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
                {"role": "user", "content": prompt},
            ],
            ollama_url=ollama_url,
            openai_url=openai_url,
            temperature=0.2,
            max_tokens=200,
        )
        cleaned = reply.strip().strip('"').strip("'")
        if cleaned and engine != "demo_fallback" and not _CJK_RE.search(cleaned):
            return cleaned

    # 2. Fast lightweight HTTP translation for Chinese segments
    try:
        async with httpx.AsyncClient(timeout=4.5, follow_redirects=True) as client:
            r = await client.get(
                "https://translate.googleapis.com/translate_a/single",
                params={"client": "gtx", "sl": "zh-CN", "tl": "en", "dt": "t", "q": prompt},
            )
            if r.status_code == 200:
                data = r.json()
                translated = "".join(seg[0] for seg in (data[0] or []) if seg and seg[0])
                if translated.strip():
                    return translated.strip()
    except Exception:
        pass

    try:
        async with httpx.AsyncClient(timeout=4.5, follow_redirects=True) as client:
            r = await client.get(
                "https://api.mymemory.translated.net/get",
                params={"q": prompt, "langpair": "zh|en"},
            )
            if r.status_code == 200:
                t = ((r.json().get("responseData") or {}).get("translatedText") or "").strip()
                if t:
                    return t
    except Exception:
        pass

    # 3. Air-gapped offline dictionary fallback
    out = prompt
    for zh, en in _OFFLINE_ZH_DICT:
        out = out.replace(zh, f" {en} ")
    return re.sub(r"\s+", " ", out).strip()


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
    strength: float = 0.65,
) -> tuple[bool, str]:
    """Run bundled stable-diffusion.cpp CLI asynchronously. Returns (success, message_or_engine)."""
    exe = find_sdcpp_executable()
    if not exe:
        return False, "未找到内置 sd-cli 引擎"

    low_name = checkpoint_path.name.lower()
    # Auto-tune sampling parameters for LCM / Turbo distilled checkpoints when user left standard defaults
    actual_steps = steps
    actual_cfg = cfg_scale
    sampler = "euler_a"

    if "lcm" in low_name:
        sampler = "lcm"
        if steps >= 15:
            actual_steps = 6
        if cfg_scale >= 4.0:
            actual_cfg = 1.8
    elif "turbo" in low_name:
        sampler = "euler_a"
        if steps >= 12:
            actual_steps = 4
        if cfg_scale >= 3.5:
            actual_cfg = 1.5

    # Ensure dimensions are multiples of 64 for UNet/VAE compatibility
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
        sampler,
        "-s",
        str(seed),
        "--vae-tiling",
        "-o",
        str(out_path),
    ]

    if init_image_path and init_image_path.exists():
        cmd.extend(["-i", str(init_image_path), "--strength", str(round(strength, 2))])

    def _invoke() -> subprocess.CompletedProcess[str]:
        kwargs: dict[str, Any] = {
            "capture_output": True,
            "text": True,
            "encoding": "utf-8",
            "errors": "replace",
            "timeout": 300,
            "check": False,
            "cwd": str(exe.parent),
        }
        if sys.platform == "win32":
            kwargs["creationflags"] = subprocess.CREATE_NO_WINDOW
        return subprocess.run(cmd, **kwargs)

    proc = await asyncio.to_thread(_invoke)
    if proc.returncode == 0 and out_path.exists() and out_path.stat().st_size > 1024:
        used_vulkan = "vulkan" in (proc.stdout + proc.stderr).lower()
        return True, "sdcpp_vulkan" if used_vulkan else "sdcpp_cpu"

    err_tail = ((proc.stderr or "") + "\n" + (proc.stdout or "")).strip()[-320:]
    return False, err_tail or f"sd-cli exited with {proc.returncode}"
