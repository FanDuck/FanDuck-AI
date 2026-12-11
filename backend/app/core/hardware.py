"""Cross-platform hardware and accelerator detection with LocModel-style smart tiering."""

from __future__ import annotations

import platform
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any

import psutil

from app.adapters.sdcpp_engine import detect_sdcpp_devices
from app.config import APP_DATA_DIR


def _detect_nvidia_gpus() -> list[dict[str, Any]]:
    """Query NVIDIA GPU info via nvidia-smi when available."""
    if not shutil.which("nvidia-smi"):
        return []
    try:
        proc = subprocess.run(
            [
                "nvidia-smi",
                "--query-gpu=name,memory.total,memory.used,utilization.gpu",
                "--format=csv,noheader,nounits",
            ],
            capture_output=True,
            text=True,
            timeout=3,
            check=False,
        )
        if proc.returncode != 0:
            return []
        gpus: list[dict[str, Any]] = []
        for line in proc.stdout.strip().splitlines():
            parts = [p.strip() for p in line.split(",")]
            if len(parts) >= 4:
                gpus.append(
                    {
                        "name": parts[0],
                        "vram_total_mb": int(float(parts[1])),
                        "vram_used_mb": int(float(parts[2])),
                        "utilization_pct": int(float(parts[3])),
                        "backend": "CUDA",
                    }
                )
        return gpus
    except Exception:
        return []


def _compute_tier(gpus: list[dict[str, Any]], ram_total_gb: float, is_apple_silicon: bool) -> dict[str, Any]:
    """Compute LocModel-style hardware tier and smart VRAM/RAM offload strategy."""
    vram_gb = round(gpus[0]["vram_total_mb"] / 1024, 1) if gpus else 0.0

    if is_apple_silicon:
        effective_gb = ram_total_gb * 0.75
        if effective_gb >= 24:
            return {
                "tier_name": "Pro / Studio 统一内存工作站",
                "tier_level": "high",
                "max_params": "14B - 32B",
                "recommended_quant": "Q4_K_M / MLX-4bit",
                "offload_strategy": f"Apple Silicon 统一内存 ({ram_total_gb} GB)：Metal/MLX 原生零拷贝加速。",
                "can_run_image": True,
                "can_run_video": True,
            }
        return {
            "tier_name": "Apple Silicon 轻量工作站",
            "tier_level": "medium",
            "max_params": "7B - 8B",
            "recommended_quant": "Q4_K_M / MLX-4bit",
            "offload_strategy": f"统一内存 ({ram_total_gb} GB)：推荐 7B/8B 模型流畅运行。",
            "can_run_image": True,
            "can_run_video": False,
        }

    if vram_gb >= 20:
        return {
            "tier_name": "旗舰级本地算力 (20GB+ VRAM)",
            "tier_level": "ultra",
            "max_params": "32B - 70B",
            "recommended_quant": "Q6_K / Q8_0",
            "offload_strategy": f"全显存高速推理 ({vram_gb} GB VRAM)：70B 模型支持 GPU+RAM 分层卸载。",
            "can_run_image": True,
            "can_run_video": True,
        }
    if vram_gb >= 11:
        return {
            "tier_name": "进阶创作者算力 (12GB+ VRAM)",
            "tier_level": "high",
            "max_params": "14B - 32B",
            "recommended_quant": "Q4_K_M / Q5_K_M",
            "offload_strategy": f"14B 模型全显存运行；32B 模型自动开启显存+内存 ({ram_total_gb} GB) 分层卸载。",
            "can_run_image": True,
            "can_run_video": True,
        }
    if vram_gb >= 6:
        return {
            "tier_name": "主流消费级显卡 (6-10GB VRAM)",
            "tier_level": "medium",
            "max_params": "7B - 14B",
            "recommended_quant": "Q4_K_M",
            "offload_strategy": f"7B/8B 全显存加速；14B+ 自动将部分层与 KV Cache 卸载至系统内存。",
            "can_run_image": True,
            "can_run_video": ram_total_gb >= 16,
        }
    return {
        "tier_name": "CPU / 核显兼容模式",
        "tier_level": "entry",
        "max_params": "1.5B - 7B",
        "recommended_quant": "Q4_K_S / Q4_0",
        "offload_strategy": f"当前使用系统内存 ({ram_total_gb} GB) 推理，推荐 3B/7B Q4 量化模型。",
        "can_run_image": False,
        "can_run_video": False,
    }


def get_hardware_info() -> dict[str, Any]:
    """Return CPU, memory, disk, OS, GPU capabilities, and smart tiering."""
    vm = psutil.virtual_memory()
    disk_target = Path(APP_DATA_DIR.anchor or "/")
    du = psutil.disk_usage(str(disk_target))

    os_name = platform.system()
    arch = platform.machine().lower()
    is_apple_silicon = sys.platform == "darwin" and ("arm" in arch or "apple" in arch)

    gpus = _detect_nvidia_gpus()
    recommended_backend = "cpu"
    if gpus:
        recommended_backend = "cuda"
    elif is_apple_silicon:
        recommended_backend = "mlx_metal"
        gpus = [
            {
                "name": "Apple Silicon Unified GPU",
                "vram_total_mb": int(vm.total / (1024 * 1024)),
                "vram_used_mb": int(vm.used / (1024 * 1024)),
                "utilization_pct": 0,
                "backend": "Metal / MLX",
            }
        ]
    else:
        # Detect AMD Radeon / Intel Arc / Intel Graphics Vulkan devices via bundled ggml-vulkan
        vk_devs = [d for d in detect_sdcpp_devices() if d["id"].lower().startswith("vulkan")]
        if vk_devs:
            recommended_backend = "vulkan"
            shared_mb = int((vm.total * 0.5) / (1024 * 1024))
            gpus = [
                {
                    "name": vk_devs[0]["name"],
                    "vram_total_mb": shared_mb,
                    "vram_used_mb": int((vm.used * 0.25) / (1024 * 1024)),
                    "utilization_pct": 0,
                    "backend": "Vulkan (UMA)",
                }
            ]

    ram_total_gb = round(vm.total / (1024**3), 2)
    tier = _compute_tier(gpus, ram_total_gb, is_apple_silicon)

    return {
        "os": os_name,
        "os_release": platform.release(),
        "arch": arch,
        "python_version": platform.python_version(),
        "cpu_cores_logical": psutil.cpu_count(logical=True) or 1,
        "cpu_percent": psutil.cpu_percent(interval=0.1),
        "ram_total_gb": ram_total_gb,
        "ram_used_gb": round(vm.used / (1024**3), 2),
        "ram_percent": vm.percent,
        "disk_free_gb": round(du.free / (1024**3), 1),
        "disk_total_gb": round(du.total / (1024**3), 1),
        "gpus": gpus,
        "recommended_backend": recommended_backend,
        "macos_mlx_ready": is_apple_silicon,
        "tier": tier,
    }
