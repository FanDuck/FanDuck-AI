"""Async model download manager supporting HuggingFace/HF-Mirror (with Range resume) & Ollama."""

from __future__ import annotations

import asyncio
import json
import os
import subprocess
import sys
import time
import uuid
from pathlib import Path
from typing import Any

import httpx

from app.config import APP_DATA_DIR, MODELS_DIR


class ModelDownloadManager:
    """In-memory + disk-resumable download manager for GGUF/Safetensors & Ollama models."""

    def __init__(self) -> None:
        self.tasks: dict[str, dict[str, Any]] = {}
        self._handles: dict[str, asyncio.Task[None]] = {}
        self._control: dict[str, str] = {}  # "run" | "pause" | "cancel"

    def list_tasks(self) -> list[dict[str, Any]]:
        return sorted(self.tasks.values(), key=lambda t: t["created_at"], reverse=True)

    def start_hf_download(
        self,
        *,
        repo_id: str,
        filename: str,
        mirror_base: str = "https://hf-mirror.com",
        dest_dir: Path | None = None,
    ) -> dict[str, Any]:
        task_id = uuid.uuid4().hex[:12]
        clean_base = mirror_base.rstrip("/")
        url = f"{clean_base}/{repo_id}/resolve/main/{filename}"
        target_dir = dest_dir or MODELS_DIR
        target_dir.mkdir(parents=True, exist_ok=True)
        dest = target_dir / Path(filename).name
        task = {
            "id": task_id,
            "name": f"{repo_id} / {Path(filename).name}",
            "repo_id": repo_id,
            "filename": Path(filename).name,
            "source": "huggingface",
            "url": url,
            "dest_path": str(dest),
            "status": "downloading",
            "downloaded_bytes": 0,
            "total_bytes": 0,
            "progress": 0,
            "speed_mbps": 0.0,
            "error": None,
            "created_at": time.time(),
        }
        self.tasks[task_id] = task
        self._control[task_id] = "run"
        self._handles[task_id] = asyncio.create_task(self._run_hf_task(task_id))
        return task

    def start_ollama_installer_download(
        self,
        *,
        save_dir: str | None = None,
        auto_run: bool = True,
    ) -> dict[str, Any]:
        task_id = uuid.uuid4().hex[:12]
        if sys.platform == "darwin":
            url = "https://ollama.com/download/Ollama-darwin.zip"
            fname = "Ollama-darwin.zip"
        else:
            url = "https://ollama.com/download/OllamaSetup.exe"
            fname = "OllamaSetup.exe"

        target_dir = Path(save_dir) if save_dir else (APP_DATA_DIR / "installers")
        target_dir.mkdir(parents=True, exist_ok=True)
        dest = target_dir / fname

        task = {
            "id": task_id,
            "name": f"Ollama 安装包 ({fname})",
            "repo_id": "ollama_installer",
            "filename": fname,
            "source": "ollama_installer",
            "url": url,
            "dest_path": str(dest),
            "auto_run": auto_run,
            "status": "downloading",
            "downloaded_bytes": 0,
            "total_bytes": 0,
            "progress": 0,
            "speed_mbps": 0.0,
            "error": None,
            "created_at": time.time(),
        }
        self.tasks[task_id] = task
        self._control[task_id] = "run"
        self._handles[task_id] = asyncio.create_task(self._run_installer_task(task_id))
        return task

    async def start_strata_installer_download(
        self,
        *,
        save_dir: str | None = None,
        auto_run: bool = True,
    ) -> dict[str, Any]:
        """Resolve latest official Niko1221/Strata release installer and download with resume support."""
        task_id = uuid.uuid4().hex[:12]
        if sys.platform == "darwin":
            url = "https://github.com/Niko1221/Strata/releases/download/v0.2.31/Strata-0.2.31-macos-arm64.dmg"
            fname = "Strata-macos-arm64.dmg"
            asset_pattern = "macos-arm64.dmg"
        else:
            url = "https://github.com/Niko1221/Strata/releases/download/v0.2.31/Strata-0.2.31-windows-x64-setup.exe"
            fname = "Strata-windows-x64-setup.exe"
            asset_pattern = "windows-x64-setup.exe"

        try:
            async with httpx.AsyncClient(timeout=5.0, follow_redirects=True) as client:
                r = await client.get("https://api.github.com/repos/Niko1221/Strata/releases/latest")
                if r.status_code == 200:
                    for asset in r.json().get("assets") or []:
                        aname = str(asset.get("name") or "")
                        if aname.endswith(asset_pattern) and asset.get("browser_download_url"):
                            url = str(asset["browser_download_url"])
                            fname = aname
                            break
        except Exception:
            pass

        target_dir = Path(save_dir) if save_dir else (APP_DATA_DIR / "installers")
        target_dir.mkdir(parents=True, exist_ok=True)
        dest = target_dir / fname

        task = {
            "id": task_id,
            "name": f"Strata 高性能 MoE 引擎安装包 ({fname})",
            "repo_id": "strata_installer",
            "filename": fname,
            "source": "strata_installer",
            "url": url,
            "dest_path": str(dest),
            "auto_run": auto_run,
            "status": "downloading",
            "downloaded_bytes": 0,
            "total_bytes": 0,
            "progress": 0,
            "speed_mbps": 0.0,
            "error": None,
            "created_at": time.time(),
        }
        self.tasks[task_id] = task
        self._control[task_id] = "run"
        self._handles[task_id] = asyncio.create_task(self._run_installer_task(task_id))
        return task

    async def _run_installer_task(self, task_id: str) -> None:
        await self._run_hf_task(task_id)
        task = self.tasks.get(task_id)
        if task and task["status"] == "completed" and task.get("auto_run"):
            dest = Path(task["dest_path"])
            try:
                if sys.platform == "win32" and dest.exists():
                    os.startfile(str(dest))  # type: ignore[attr-defined]
                elif sys.platform == "darwin" and dest.exists():
                    subprocess.Popen(["open", str(dest)])
            except Exception:
                pass

    async def _run_hf_task(self, task_id: str) -> None:
        task = self.tasks[task_id]
        dest = Path(task["dest_path"])
        part = Path(f"{dest}.part")
        part.parent.mkdir(parents=True, exist_ok=True)

        existing = part.stat().st_size if part.exists() else 0
        task["downloaded_bytes"] = existing
        headers = {"Range": f"bytes={existing}-"} if existing > 0 else {}

        try:
            async with httpx.AsyncClient(
                follow_redirects=True,
                timeout=httpx.Timeout(60.0, connect=10.0),
            ) as client:
                async with client.stream("GET", task["url"], headers=headers) as resp:
                    if resp.status_code not in (200, 206):
                        task["status"] = "failed"
                        task["error"] = f"HTTP {resp.status_code}"
                        return

                    content_len = int(resp.headers.get("content-length") or 0)
                    if resp.status_code == 206:
                        total = existing + content_len
                        mode = "ab"
                    else:
                        total = content_len
                        existing = 0
                        mode = "wb"
                    task["total_bytes"] = total

                    last_t = time.monotonic()
                    bytes_since = 0

                    with part.open(mode) as fp:
                        async for chunk in resp.aiter_bytes(chunk_size=1024 * 256):
                            ctrl = self._control.get(task_id, "run")
                            if ctrl == "cancel":
                                task["status"] = "cancelled"
                                part.unlink(missing_ok=True)
                                return
                            if ctrl == "pause":
                                task["status"] = "paused"
                                task["speed_mbps"] = 0.0
                                return

                            fp.write(chunk)
                            existing += len(chunk)
                            bytes_since += len(chunk)
                            task["downloaded_bytes"] = existing
                            if total > 0:
                                task["progress"] = min(99, int(existing * 100 / total))

                            now = time.monotonic()
                            dt = now - last_t
                            if dt >= 0.5:
                                task["speed_mbps"] = round((bytes_since / (1024 * 1024)) / dt, 2)
                                last_t = now
                                bytes_since = 0

            part.replace(dest)
            task["progress"] = 100
            task["speed_mbps"] = 0.0
            task["status"] = "completed"
        except Exception as exc:
            task["status"] = "failed"
            task["speed_mbps"] = 0.0
            task["error"] = str(exc)

    def start_ollama_download(self, *, model_name: str, ollama_url: str) -> dict[str, Any]:
        task_id = uuid.uuid4().hex[:12]
        task = {
            "id": task_id,
            "name": model_name,
            "repo_id": "ollama",
            "filename": model_name,
            "source": "ollama",
            "url": f"{ollama_url.rstrip('/')}/api/pull",
            "dest_path": "Ollama Store",
            "status": "downloading",
            "downloaded_bytes": 0,
            "total_bytes": 0,
            "progress": 0,
            "speed_mbps": 0.0,
            "error": None,
            "created_at": time.time(),
        }
        self.tasks[task_id] = task
        self._control[task_id] = "run"
        self._handles[task_id] = asyncio.create_task(self._run_ollama_task(task_id))
        return task

    async def _run_ollama_task(self, task_id: str) -> None:
        task = self.tasks[task_id]
        try:
            async with httpx.AsyncClient(timeout=httpx.Timeout(300.0, connect=5.0)) as client:
                async with client.stream(
                    "POST",
                    task["url"],
                    json={"name": task["filename"], "stream": True},
                ) as resp:
                    if resp.status_code != 200:
                        task["status"] = "failed"
                        task["error"] = f"Ollama HTTP {resp.status_code}"
                        return
                    async for line in resp.aiter_lines():
                        if self._control.get(task_id) == "cancel":
                            task["status"] = "cancelled"
                            return
                        if not line.strip():
                            continue
                        evt = json.loads(line)
                        if evt.get("error"):
                            task["status"] = "failed"
                            task["error"] = str(evt["error"])
                            return
                        total = int(evt.get("total") or 0)
                        completed = int(evt.get("completed") or 0)
                        if total > 0:
                            task["total_bytes"] = total
                            task["downloaded_bytes"] = completed
                            task["progress"] = min(99, int(completed * 100 / total))
                        if evt.get("status") == "success":
                            task["progress"] = 100
                            task["status"] = "completed"
                            return
            task["progress"] = 100
            task["status"] = "completed"
        except Exception as exc:
            task["status"] = "failed"
            task["error"] = str(exc)

    def pause_task(self, task_id: str) -> dict[str, Any] | None:
        if task_id not in self.tasks:
            return None
        self._control[task_id] = "pause"
        self.tasks[task_id]["status"] = "paused"
        return self.tasks[task_id]

    def resume_task(self, task_id: str) -> dict[str, Any] | None:
        task = self.tasks.get(task_id)
        if not task:
            return None
        if task["status"] not in ("paused", "failed"):
            return task
        self._control[task_id] = "run"
        task["status"] = "downloading"
        task["error"] = None
        if task["source"] in ("huggingface", "ollama_installer", "strata_installer"):
            self._handles[task_id] = asyncio.create_task(self._run_hf_task(task_id))
        else:
            self._handles[task_id] = asyncio.create_task(self._run_ollama_task(task_id))
        return task

    def cancel_task(self, task_id: str) -> dict[str, Any] | None:
        if task_id not in self.tasks:
            return None
        self._control[task_id] = "cancel"
        self.tasks[task_id]["status"] = "cancelled"
        return self.tasks[task_id]


download_manager = ModelDownloadManager()


async def search_huggingface_models(query: str, mirror_base: str = "https://hf-mirror.com") -> list[dict[str, Any]]:
    """Search HuggingFace/HF-Mirror for GGUF/Safetensors models."""
    url = f"{mirror_base.rstrip('/')}/api/models"
    params = {"search": query, "limit": 10, "sort": "downloads", "direction": -1, "full": "true"}
    try:
        async with httpx.AsyncClient(timeout=6.0, follow_redirects=True) as client:
            resp = await client.get(url, params=params)
            if resp.status_code != 200:
                return []
            items = resp.json()
            results: list[dict[str, Any]] = []
            for item in items:
                siblings = item.get("siblings") or []
                model_files = [
                    s["rfilename"]
                    for s in siblings
                    if isinstance(s.get("rfilename"), str)
                    and s["rfilename"].lower().endswith((".gguf", ".safetensors"))
                ][:6]
                results.append(
                    {
                        "id": item.get("id", ""),
                        "downloads": item.get("downloads", 0),
                        "likes": item.get("likes", 0),
                        "pipeline_tag": item.get("pipeline_tag", "text-generation"),
                        "files": model_files,
                    }
                )
            return results
    except Exception:
        return []
