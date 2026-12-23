"""Cross-platform configuration and directory management for OpenLocStudio."""

from __future__ import annotations

import os
import sys
from pathlib import Path


def get_app_data_dir() -> Path:
    """Return platform-specific persistent application data directory."""
    env_dir = os.environ.get("OPENLOC_DATA_DIR")
    if env_dir:
        path = Path(env_dir)
    elif sys.platform == "win32":
        base = os.environ.get("APPDATA") or str(Path.home() / "AppData" / "Roaming")
        path = Path(base) / "OpenLocStudio"
    elif sys.platform == "darwin":
        path = Path.home() / "Library" / "Application Support" / "OpenLocStudio"
    else:
        base = os.environ.get("XDG_DATA_HOME") or str(Path.home() / ".local" / "share")
        path = Path(base) / "OpenLocStudio"

    path.mkdir(parents=True, exist_ok=True)
    return path


APP_DATA_DIR = get_app_data_dir()
MEDIA_DIR = APP_DATA_DIR / "media"
IMAGES_DIR = MEDIA_DIR / "images"
VIDEOS_DIR = MEDIA_DIR / "videos"
MODELS_DIR = APP_DATA_DIR / "models"
DB_PATH = APP_DATA_DIR / "openlocstudio.db"

for _d in (MEDIA_DIR, IMAGES_DIR, VIDEOS_DIR, MODELS_DIR):
    _d.mkdir(parents=True, exist_ok=True)

DEFAULT_SETTINGS: dict[str, str] = {
    "ollama_url": "http://127.0.0.1:11434",
    "strata_url": "http://127.0.0.1:18000/v1",
    "strata_api_key": "",
    "openai_compat_url": "http://127.0.0.1:8080/v1",
    "comfyui_url": "http://127.0.0.1:8188",
    "default_llm_provider": "ollama",
    "default_llm_model": "qwen2.5:7b",
    "models_save_dir": str(MODELS_DIR),
    "models_scan_dir": str(MODELS_DIR),
    "agent_workspace": str(Path.home()),
}
