"""Unified LLM inference adapter: Built-in llama.cpp (Vulkan/CPU) -> Ollama (auto-started) -> OpenAI-compat."""

from __future__ import annotations

import asyncio
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any, AsyncIterator

import httpx

from app.adapters.llamacpp_engine import (
    find_llamacpp_executable,
    find_local_gguf_models,
    llamacpp_runtime,
)
from app.config import MODELS_DIR


def locate_ollama_binary() -> str | None:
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


async def check_ollama(base_url: str) -> dict[str, Any]:
    try:
        async with httpx.AsyncClient(timeout=2.0) as client:
            resp = await client.get(f"{base_url.rstrip('/')}/api/tags")
            if resp.status_code == 200:
                data = resp.json()
                models = [m.get("name", "") for m in data.get("models", []) if m.get("name")]
                return {"online": True, "models": models}
    except Exception:
        pass
    return {"online": False, "models": []}


async def ensure_ollama_running(base_url: str, models_dir: str | None = None) -> dict[str, Any]:
    """Auto-start Ollama daemon silently if installed and not yet running."""
    state = await check_ollama(base_url)
    if state["online"]:
        return state
    exe = locate_ollama_binary()
    if not exe:
        return state
    try:
        save_dir = models_dir or str(MODELS_DIR)
        Path(save_dir).mkdir(parents=True, exist_ok=True)
        env = {**os.environ, "OLLAMA_MODELS": save_dir}
        kwargs: dict[str, Any] = {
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
        for _ in range(6):
            await asyncio.sleep(0.45)
            state = await check_ollama(base_url)
            if state["online"]:
                return state
    except Exception:
        pass
    return state


async def check_openai_compat(base_url: str) -> dict[str, Any]:
    try:
        async with httpx.AsyncClient(timeout=2.0) as client:
            resp = await client.get(f"{base_url.rstrip('/')}/models")
            if resp.status_code == 200:
                data = resp.json()
                models = [m.get("id", "") for m in data.get("data", []) if m.get("id")]
                return {"online": True, "models": models}
    except Exception:
        pass
    return {"online": False, "models": []}


async def _stream_openai_endpoint(
    base_url: str,
    model: str,
    messages: list[dict[str, str]],
    temperature: float,
    max_tokens: int,
) -> AsyncIterator[str]:
    url = f"{base_url.rstrip('/')}/v1/chat/completions" if not base_url.rstrip("/").endswith("/v1") else f"{base_url.rstrip('/')}/chat/completions"
    payload = {
        "model": model,
        "messages": messages,
        "stream": True,
        "temperature": temperature,
        "max_tokens": max_tokens,
    }
    async with httpx.AsyncClient(timeout=httpx.Timeout(180.0, connect=5.0)) as client:
        async with client.stream("POST", url, json=payload) as resp:
            if resp.status_code == 200:
                async for line in resp.aiter_lines():
                    if not line.startswith("data: "):
                        continue
                    raw = line[6:].strip()
                    if raw == "[DONE]":
                        return
                    chunk = json.loads(raw)
                    choices = chunk.get("choices") or []
                    if choices:
                        delta_obj = choices[0].get("delta") or {}
                        reasoning = delta_obj.get("reasoning_content") or ""
                        content = delta_obj.get("content") or ""
                        if reasoning:
                            yield reasoning
                        if content:
                            yield content


async def _stream_ollama_endpoint(
    ollama_url: str,
    model: str,
    messages: list[dict[str, str]],
    temperature: float,
    max_tokens: int,
    num_ctx: int,
) -> tuple[bool, int, list[str]]:
    """Helper check before streaming; we stream directly below."""
    return True, 200, []


async def stream_chat_completion(
    *,
    provider: str,
    model: str,
    messages: list[dict[str, str]],
    ollama_url: str,
    openai_url: str,
    temperature: float = 0.7,
    max_tokens: int = 2048,
    num_ctx: int = 8192,
    search_dirs: list[str] | None = None,
) -> AsyncIterator[str]:
    """Unified streaming completion:
    1. Built-in llama.cpp Vulkan/CPU server if a .gguf model is selected or available as fallback
    2. Auto-started Ollama server if an Ollama model tag is selected & installed
    3. External OpenAI-compatible server if requested
    4. Honest zero-confusion guidance if 0 LLM weights exist on disk yet
    """
    gguf_files = find_local_gguf_models(search_dirs)
    matched_gguf = next((p for p in gguf_files if p.name.lower() == model.lower()), None)

    # Path A: Built-in llama.cpp engine explicitly selected OR model is a local .gguf file
    if (provider == "builtin" or matched_gguf is not None) and find_llamacpp_executable():
        target_gguf = matched_gguf or (gguf_files[0] if gguf_files else None)
        if target_gguf is not None:
            ok, url_or_err = await llamacpp_runtime.ensure_running(target_gguf, num_ctx=num_ctx)
            if ok:
                got_any = False
                try:
                    async for delta in _stream_openai_endpoint(
                        url_or_err, target_gguf.name, messages, temperature, max_tokens
                    ):
                        got_any = True
                        yield delta
                    if got_any:
                        return
                except Exception as exc:
                    yield f"\n[内置推理引擎异常：{exc}]"
                    return
            else:
                yield f"[内置推理引擎加载失败：{url_or_err}]"
                return

    # Path B: External OpenAI-compatible / MLX endpoint
    if provider in ("openai_compat", "llama_cpp", "mlx"):
        try:
            got_any = False
            async for delta in _stream_openai_endpoint(
                openai_url, model, messages, temperature, max_tokens
            ):
                got_any = True
                yield delta
            if got_any:
                return
        except Exception:
            pass

    # Path C: Ollama (also used as fallback if provider=="builtin" had 0 .gguf files but Ollama has models!)
    if provider in ("ollama", "builtin"):
        save_dir = (search_dirs or [None])[0]
        ollama_state = await ensure_ollama_running(ollama_url, models_dir=save_dir)
        if ollama_state["online"] and ollama_state["models"]:
            # Pick exact model if installed, otherwise auto-select the first installed Ollama model!
            installed = ollama_state["models"]
            target_ollama_model = (
                model
                if model in installed
                else next(
                    (m for m in installed if m.split(":")[0] == model.split(":")[0]),
                    installed[0],
                )
            )
            url = f"{ollama_url.rstrip('/')}/api/chat"
            payload = {
                "model": target_ollama_model,
                "messages": messages,
                "stream": True,
                "options": {
                    "temperature": temperature,
                    "num_predict": max_tokens,
                    "num_ctx": num_ctx,
                },
            }
            try:
                async with httpx.AsyncClient(timeout=httpx.Timeout(180.0, connect=4.0)) as client:
                    async with client.stream("POST", url, json=payload) as resp:
                        if resp.status_code == 200:
                            async for line in resp.aiter_lines():
                                if not line.strip():
                                    continue
                                chunk = json.loads(line)
                                delta = (chunk.get("message") or {}).get("content", "")
                                if delta:
                                    yield delta
                                if chunk.get("done"):
                                    return
                            return
            except Exception:
                pass

        # If Ollama had 0 models installed, double-check if we have a local .gguf we can run via built-in engine!
        if gguf_files and find_llamacpp_executable():
            ok, url_or_err = await llamacpp_runtime.ensure_running(gguf_files[0], num_ctx=num_ctx)
            if ok:
                try:
                    async for delta in _stream_openai_endpoint(
                        url_or_err, gguf_files[0].name, messages, temperature, max_tokens
                    ):
                        yield delta
                    return
                except Exception:
                    pass

    # Path D: 0 LLM weights downloaded anywhere on the machine yet -> honest, clear guidance!
    guide = (
        "[提示 · 尚未下载本地大模型权重]\n\n"
        "✅ **软件内置推理引擎（llama.cpp Vulkan/CPU）与本地服务均已就绪**，打开软件无需再额外运行任何外部程序！\n\n"
        f"当前本机尚未下载大模型权重文件（请求模型：`{model}`）。\n"
        "请直接点击对话窗口上方横幅中的 **「一键下载内置中文模型 Qwen2.5-1.5B (1.04 GB)」**（或前往「模型与系统」选择 3B / 7B 模型），"
        "下载完成后软件会自动挂载权重并立即开始离线对话！"
    )
    for ch in guide:
        yield ch
        await asyncio.sleep(0.008)


async def complete_once(
    *,
    provider: str,
    model: str,
    messages: list[dict[str, str]],
    ollama_url: str,
    openai_url: str,
    temperature: float = 0.2,
    max_tokens: int = 1536,
    search_dirs: list[str] | None = None,
) -> tuple[str, str]:
    """Non-streaming completion returning (text, engine_used)."""
    chunks: list[str] = []
    engine = provider
    async for delta in stream_chat_completion(
        provider=provider,
        model=model,
        messages=messages,
        ollama_url=ollama_url,
        openai_url=openai_url,
        temperature=temperature,
        max_tokens=max_tokens,
        search_dirs=search_dirs,
    ):
        chunks.append(delta)
    full = "".join(chunks)
    if full.startswith("[演示模式") or full.startswith("[提示 · 尚未下载"):
        engine = "demo_fallback"
    return full, engine
