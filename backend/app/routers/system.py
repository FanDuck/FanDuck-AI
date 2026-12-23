"""System hardware, engine connectivity, one-click Ollama & Strata launchers, and settings endpoints."""

from __future__ import annotations

import asyncio
import os
import shutil
import subprocess
import sys
from pathlib import Path

from fastapi import APIRouter
from pydantic import BaseModel

from app.adapters.image_adapter import check_comfyui
from app.adapters.llamacpp_engine import find_llamacpp_executable, llamacpp_runtime
from app.adapters.llm_adapter import (
    check_ollama,
    check_openai_compat,
    check_strata,
    locate_strata_binary,
)
from app.adapters.sdcpp_engine import detect_sdcpp_devices, find_sdcpp_executable
from app.config import MODELS_DIR
from app.core.downloader import download_manager
from app.core.hardware import get_hardware_info
from app.core.storage import storage

router = APIRouter(prefix="/api/system", tags=["system"])


class SettingsUpdate(BaseModel):
    settings: dict[str, str]


class EngineInstallerRequest(BaseModel):
    save_dir: str | None = None
    auto_run: bool = True


def find_ollama_executable() -> str | None:
    """Locate Ollama CLI binary across Windows, macOS, and Linux."""
    found = shutil.which("ollama")
    if found:
        return found

    candidates: list[Path] = []
    if sys.platform == "win32":
        local_app = os.environ.get("LOCALAPPDATA") or str(Path.home() / "AppData" / "Local")
        prog_files = os.environ.get("ProgramFiles") or r"C:\Program Files"
        candidates.extend(
            [
                Path(local_app) / "Programs" / "Ollama" / "ollama.exe",
                Path(prog_files) / "Ollama" / "ollama.exe",
            ]
        )
    elif sys.platform == "darwin":
        candidates.extend(
            [
                Path("/Applications/Ollama.app/Contents/Resources/ollama"),
                Path("/usr/local/bin/ollama"),
                Path("/opt/homebrew/bin/ollama"),
            ]
        )
    else:
        candidates.extend([Path("/usr/local/bin/ollama"), Path("/usr/bin/ollama")])

    for c in candidates:
        if c.exists() and c.is_file():
            return str(c)
    return None


@router.get("/info")
async def system_info() -> dict:
    cfg = storage.get_settings()
    strata_url = cfg.get("strata_url", "http://127.0.0.1:18000/v1")
    strata_key = cfg.get("strata_api_key", "")
    ollama_status, strata_status, openai_status, comfy_online = await asyncio.gather(
        check_ollama(cfg["ollama_url"]),
        check_strata(strata_url, strata_key),
        check_openai_compat(cfg["openai_compat_url"]),
        check_comfyui(cfg["comfyui_url"]),
    )
    return {
        "hardware": get_hardware_info(),
        "engines": {
            "llamacpp": {
                "online": find_llamacpp_executable() is not None,
                "active_model": llamacpp_runtime.active_model_name,
            },
            "strata": {
                "online": strata_status["online"],
                "auth_required": strata_status.get("auth_required", False),
                "installed": locate_strata_binary() is not None,
                "url": strata_url,
                "models": strata_status["models"],
            },
            "ollama": {
                "online": ollama_status["online"],
                "installed": find_ollama_executable() is not None,
                "url": cfg["ollama_url"],
            },
            "openai_compat": {"online": openai_status["online"], "url": cfg["openai_compat_url"]},
            "comfyui": {"online": comfy_online, "url": cfg["comfyui_url"]},
            "sdcpp": {
                "online": find_sdcpp_executable() is not None,
                "devices": detect_sdcpp_devices(),
            },
        },
        "models_dir": str(MODELS_DIR),
        "settings": cfg,
    }


@router.post("/ollama/start")
async def start_ollama() -> dict:
    """One-click start local Ollama daemon if installed."""
    cfg = storage.get_settings()
    status = await check_ollama(cfg["ollama_url"])
    if status["online"]:
        return {"status": "already_running", "installed": True}

    exe = find_ollama_executable()
    if not exe:
        return {
            "status": "not_installed",
            "installed": False,
            "download_url": "https://ollama.com/download",
            "message": "本机尚未安装 Ollama，请先下载安装后再点击一键启动。",
        }

    try:
        save_dir = cfg.get("models_save_dir") or str(MODELS_DIR)
        Path(save_dir).mkdir(parents=True, exist_ok=True)
        env = {**os.environ, "OLLAMA_MODELS": save_dir}
        kwargs: dict = {
            "stdout": subprocess.DEVNULL,
            "stderr": subprocess.DEVNULL,
            "stdin": subprocess.DEVNULL,
            "env": env,
        }
        if sys.platform == "win32":
            kwargs["creationflags"] = (
                subprocess.CREATE_NEW_PROCESS_GROUP | subprocess.DETACHED_PROCESS
            )
        else:
            kwargs["start_new_session"] = True

        subprocess.Popen([exe, "serve"], **kwargs)

        for _ in range(8):
            await asyncio.sleep(0.5)
            check = await check_ollama(cfg["ollama_url"])
            if check["online"]:
                return {"status": "started", "installed": True}

        return {"status": "starting", "installed": True}
    except Exception as exc:
        return {"status": "error", "installed": True, "message": str(exc)}


@router.post("/ollama/download-installer")
async def download_ollama_installer(payload: EngineInstallerRequest) -> dict:
    """Download official Ollama installer to user-selected directory and optionally run it."""
    return download_manager.start_ollama_installer_download(
        save_dir=payload.save_dir,
        auto_run=payload.auto_run,
    )


@router.post("/strata/start")
async def start_strata() -> dict:
    """One-click start local Strata MoE inference runtime if installed."""
    cfg = storage.get_settings()
    strata_url = cfg.get("strata_url", "http://127.0.0.1:18000/v1")
    strata_key = cfg.get("strata_api_key", "")
    status = await check_strata(strata_url, strata_key)
    if status["online"]:
        return {"status": "already_running", "installed": True}

    exe = locate_strata_binary()
    if not exe:
        return {
            "status": "not_installed",
            "installed": False,
            "download_url": "https://github.com/Niko1221/Strata/releases/latest",
            "message": "本机尚未安装 Strata，可一键下载官方安装程序自动配置。",
        }

    try:
        exe_path = Path(exe)
        cmd = [exe, "launch"] if exe_path.name.lower().startswith("strata") and "terminal" in str(exe_path).lower() else [exe]
        kwargs: dict = {
            "stdout": subprocess.DEVNULL,
            "stderr": subprocess.DEVNULL,
            "stdin": subprocess.DEVNULL,
        }
        if sys.platform == "win32":
            kwargs["creationflags"] = (
                subprocess.CREATE_NEW_PROCESS_GROUP | subprocess.DETACHED_PROCESS
            )
        else:
            kwargs["start_new_session"] = True

        subprocess.Popen(cmd, **kwargs)
        for _ in range(8):
            await asyncio.sleep(0.5)
            check = await check_strata(strata_url, strata_key)
            if check["online"]:
                return {"status": "started", "installed": True}

        return {"status": "starting", "installed": True}
    except Exception as exc:
        return {"status": "error", "installed": True, "message": str(exc)}


@router.post("/strata/download-installer")
async def download_strata_installer(payload: EngineInstallerRequest) -> dict:
    """Download official Strata installer (Niko1221/Strata) and optionally auto-launch setup."""
    return await download_manager.start_strata_installer_download(
        save_dir=payload.save_dir,
        auto_run=payload.auto_run,
    )


@router.get("/settings")
async def get_settings() -> dict[str, str]:
    return storage.get_settings()


@router.put("/settings")
async def update_settings(payload: SettingsUpdate) -> dict[str, str]:
    return storage.update_settings(payload.settings)
