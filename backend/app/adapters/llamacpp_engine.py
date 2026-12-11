"""Built-in native llama.cpp (llama-server Vulkan / CPU) lifecycle manager — zero external dependencies."""

from __future__ import annotations

import asyncio
import atexit
import subprocess
import sys
from pathlib import Path
from typing import Any

import httpx

from app.config import MODELS_DIR

LLAMACPP_PORT = 18422
LLAMACPP_BASE_URL = f"http://127.0.0.1:{LLAMACPP_PORT}"


def find_llamacpp_executable() -> Path | None:
    """Locate bundled llama-server executable in dev or packaged Electron/PyInstaller app."""
    exe_name = "llama-server.exe" if sys.platform == "win32" else "llama-server"
    candidates: list[Path] = []

    if getattr(sys, "frozen", False):
        exe_dir = Path(sys.executable).resolve().parent
        candidates.append(exe_dir / "engines" / "llamacpp" / exe_name)
        candidates.append(exe_dir.parent / "engines" / "llamacpp" / exe_name)

    here = Path(__file__).resolve()
    backend_root = here.parents[2]
    candidates.append(backend_root / "engines" / "llamacpp" / exe_name)

    for c in candidates:
        if c.exists() and c.is_file():
            return c
    return None


def find_local_gguf_models(extra_dirs: list[str] | None = None) -> list[Path]:
    """Return all .gguf LLM weights on disk, newest first."""
    roots = [Path(d) for d in (extra_dirs or []) if d] + [MODELS_DIR]
    seen: set[Path] = set()
    found: list[Path] = []
    for root in roots:
        if not root.exists() or not root.is_dir():
            continue
        for fp in root.rglob("*.gguf"):
            if any(part in ("blobs", "manifests", "manifests-v2") for part in fp.parts):
                continue
            resolved = fp.resolve()
            if resolved in seen:
                continue
            seen.add(resolved)
            found.append(resolved)
    found.sort(key=lambda p: p.stat().st_mtime, reverse=True)
    return found


class LlamaCppRuntime:
    """Manages a single embedded llama-server subprocess on 127.0.0.1:18422."""

    def __init__(self) -> None:
        self._proc: subprocess.Popen[bytes] | None = None
        self._loaded_model: Path | None = None
        self._loaded_ctx: int = 0
        self._lock = asyncio.Lock()

    @property
    def active_model_name(self) -> str | None:
        if self._proc and self._proc.poll() is None and self._loaded_model:
            return self._loaded_model.name
        return None

    async def is_healthy(self) -> bool:
        if not self._proc or self._proc.poll() is not None:
            return False
        try:
            async with httpx.AsyncClient(timeout=1.5) as client:
                r = await client.get(f"{LLAMACPP_BASE_URL}/health")
                return r.status_code == 200
        except Exception:
            return False

    def stop(self) -> None:
        if self._proc and self._proc.poll() is None:
            try:
                self._proc.terminate()
                self._proc.wait(timeout=3)
            except Exception:
                try:
                    self._proc.kill()
                except Exception:
                    pass
        self._proc = None
        self._loaded_model = None

    async def ensure_running(self, gguf_path: Path, num_ctx: int = 8192) -> tuple[bool, str]:
        """Start or reuse embedded llama-server for the given .gguf model."""
        async with self._lock:
            exe = find_llamacpp_executable()
            if not exe:
                return False, "未找到内置 llama-server 引擎"
            if not gguf_path.exists():
                return False, f"模型文件不存在: {gguf_path}"

            resolved = gguf_path.resolve()
            if (
                self._loaded_model == resolved
                and self._loaded_ctx == num_ctx
                and await self.is_healthy()
            ):
                return True, LLAMACPP_BASE_URL

            self.stop()

            cmd = [
                str(exe),
                "-m",
                str(resolved),
                "--host",
                "127.0.0.1",
                "--port",
                str(LLAMACPP_PORT),
                "-c",
                str(max(2048, num_ctx)),
                "-ngl",
                "99",
            ]
            kwargs: dict[str, Any] = {
                "stdout": subprocess.DEVNULL,
                "stderr": subprocess.DEVNULL,
                "stdin": subprocess.DEVNULL,
                "cwd": str(exe.parent),
            }
            if sys.platform == "win32":
                kwargs["creationflags"] = subprocess.CREATE_NO_WINDOW

            try:
                self._proc = subprocess.Popen(cmd, **kwargs)
                self._loaded_model = resolved
                self._loaded_ctx = num_ctx
            except Exception as exc:
                return False, f"启动内置推理引擎失败: {exc}"

            # Wait up to 45s for model weights to mmap & warm up into Vulkan/RAM
            for _ in range(90):
                if self._proc.poll() is not None:
                    code = self._proc.returncode
                    self._proc = None
                    return False, f"内置推理引擎异常退出 (code {code})"
                try:
                    async with httpx.AsyncClient(timeout=1.5) as client:
                        r = await client.get(f"{LLAMACPP_BASE_URL}/health")
                        if r.status_code == 200:
                            return True, LLAMACPP_BASE_URL
                except Exception:
                    pass
                await asyncio.sleep(0.5)

            return False, "加载大模型超时，请检查模型文件是否完整"


llamacpp_runtime = LlamaCppRuntime()
atexit.register(llamacpp_runtime.stop)
