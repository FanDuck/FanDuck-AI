"""Unified LLM inference adapter: Built-in llama.cpp (Vulkan/CPU) -> Strata (MoE Hybrid Offload) -> Ollama -> OpenAI-compat."""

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


def locate_strata_binary() -> str | None:
    """Locate Strata CLI or Strata Desktop binary across Windows, macOS, and Linux."""
    found = shutil.which("strata")
    if found:
        return found
    candidates: list[Path] = []
    if sys.platform == "win32":
        local_app = os.environ.get("LOCALAPPDATA") or str(Path.home() / "AppData" / "Local")
        prog_files = os.environ.get("ProgramFiles") or r"C:\Program Files"
        candidates.extend(
            [
                Path(local_app) / "Strata" / "terminal" / "current" / "bin" / "strata.exe",
                Path(local_app) / "Programs" / "Strata" / "Strata.exe",
                Path(local_app) / "Strata" / "Strata.exe",
                Path(prog_files) / "Strata" / "Strata.exe",
            ]
        )
    elif sys.platform == "darwin":
        candidates.extend(
            [
                Path("/Applications/Strata.app/Contents/MacOS/Strata"),
                Path.home() / ".local" / "share" / "strata" / "terminal" / "current" / "bin" / "strata",
                Path("/usr/local/bin/strata"),
                Path("/opt/homebrew/bin/strata"),
            ]
        )
    else:
        candidates.extend(
            [
                Path.home() / ".local" / "share" / "strata" / "terminal" / "current" / "bin" / "strata",
                Path("/usr/local/bin/strata"),
                Path("/usr/bin/strata"),
            ]
        )
    for c in candidates:
        if c.exists() and c.is_file():
            return str(c)
    return None


def _build_auth_headers(api_key: str = "") -> dict[str, str]:
    eff = (api_key or os.environ.get("STRATA_API_KEY") or "").strip()
    if eff:
        return {"Authorization": f"Bearer {eff}"}
    return {}


async def check_strata(base_url: str, api_key: str = "") -> dict[str, Any]:
    """Check Strata local MoE runtime (default http://127.0.0.1:18000/v1)."""
    clean = (base_url or "http://127.0.0.1:18000/v1").rstrip("/")
    models_url = f"{clean}/models" if clean.endswith("/v1") else f"{clean}/v1/models"
    try:
        async with httpx.AsyncClient(timeout=1.8) as client:
            resp = await client.get(models_url, headers=_build_auth_headers(api_key))
            if resp.status_code == 200:
                data = resp.json()
                raw_list = data.get("data") if isinstance(data, dict) else []
                models = [m.get("id", "") for m in (raw_list or []) if isinstance(m, dict) and m.get("id")]
                return {"online": True, "auth_required": False, "models": models}
            if resp.status_code in (401, 403):
                return {"online": True, "auth_required": True, "models": []}
    except Exception:
        pass
    return {"online": False, "auth_required": False, "models": []}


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


async def check_openai_compat(base_url: str, api_key: str = "") -> dict[str, Any]:
    clean = base_url.rstrip("/")
    models_url = f"{clean}/models" if clean.endswith("/v1") else f"{clean}/v1/models"
    try:
        async with httpx.AsyncClient(timeout=2.0) as client:
            resp = await client.get(models_url, headers=_build_auth_headers(api_key))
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
    api_key: str = "",
) -> AsyncIterator[str]:
    clean = base_url.rstrip("/")
    url = f"{clean}/chat/completions" if clean.endswith("/v1") else f"{clean}/v1/chat/completions"
    payload = {
        "model": model,
        "messages": messages,
        "stream": True,
        "temperature": temperature,
        "max_tokens": max_tokens,
    }
    headers = _build_auth_headers(api_key)
    async with httpx.AsyncClient(timeout=httpx.Timeout(180.0, connect=5.0)) as client:
        async with client.stream("POST", url, json=payload, headers=headers) as resp:
            if resp.status_code in (401, 403):
                raise RuntimeError("API 密钥校验未通过 (401)，请在「模型与系统 → 桌面与系统设置」填写对应的 Strata API Key。")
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


async def stream_chat_completion(
    *,
    provider: str,
    model: str,
    messages: list[dict[str, str]],
    ollama_url: str,
    openai_url: str,
    strata_url: str = "http://127.0.0.1:18000/v1",
    strata_api_key: str = "",
    temperature: float = 0.7,
    max_tokens: int = 2048,
    num_ctx: int = 8192,
    search_dirs: list[str] | None = None,
) -> AsyncIterator[str]:
    """Unified streaming completion:
    1. Strata High-Performance MoE Engine (RAM+VRAM hybrid offloading on port 18000) when provider=='strata'
    2. Built-in llama.cpp Vulkan/CPU server if a .gguf model is selected or available
    3. Auto-started Ollama server if an Ollama model tag is selected & installed
    4. External OpenAI-compatible server if requested
    """
    # Path 0: Strata MoE Hybrid Offloading Engine explicitly selected
    if provider == "strata":
        strata_state = await check_strata(strata_url, strata_api_key)
        if strata_state["online"]:
            if strata_state.get("auth_required"):
                yield (
                    "[Strata 鉴权提示]\n\n"
                    "✅ 已检测到本机正在运行的 **Strata 高性能推理服务**，但该端点启用了 API 密钥保护。\n"
                    "请前往左侧 **「模型与系统 → 桌面与系统设置」** 填入您的 `Strata API Key` 后即可直接高速对话！"
                )
                return
            installed_strata = strata_state["models"]
            target_strata_model = (
                model
                if (not installed_strata or model in installed_strata)
                else installed_strata[0]
            )
            try:
                got_any = False
                async for delta in _stream_openai_endpoint(
                    strata_url,
                    target_strata_model,
                    messages,
                    temperature,
                    max_tokens,
                    api_key=strata_api_key,
                ):
                    got_any = True
                    yield delta
                if got_any:
                    return
            except Exception as exc:
                yield f"[Strata 推理连接异常：{exc}]"
                return
        else:
            yield (
                "[提示 · 未检测到运行中的 Strata 服务]\n\n"
                "**Strata** 是专为“中小显存 + 大内存”跨级运行大型 MoE 混合专家模型优化的高速引擎（默认端点 `127.0.0.1:18000/v1`）。\n\n"
                "- 若尚未安装或启动：请前往左侧 **「模型与系统 → 桌面与系统设置」** 点击 **「一键下载 / 启动 Strata 引擎」**；\n"
                "- 或者在下方切换回 **「内置智核引擎 (免安装直跑)」** / **「Ollama 引擎」** 立即离线对话。"
            )
            return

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

    # Path C: Ollama (also used as fallback if provider=="builtin" had 0 .gguf files)
    if provider in ("ollama", "builtin"):
        save_dir = (search_dirs or [None])[0]
        ollama_state = await ensure_ollama_running(ollama_url, models_dir=save_dir)
        if ollama_state["online"] and ollama_state["models"]:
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

        # Fallback check: if Strata happens to be online with loaded models, seamlessly bridge to it!
        strata_fallback = await check_strata(strata_url, strata_api_key)
        if strata_fallback["online"] and strata_fallback["models"]:
            try:
                target_s = (
                    model
                    if model in strata_fallback["models"]
                    else strata_fallback["models"][0]
                )
                async for delta in _stream_openai_endpoint(
                    strata_url, target_s, messages, temperature, max_tokens, api_key=strata_api_key
                ):
                    yield delta
                return
            except Exception:
                pass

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
        "请直接点击对话窗口上方横幅中的 **「一键下载内置中文模型 Qwen2.5-1.5B (1.04 GB)」**（或切换至 **Strata / Ollama** 引擎），"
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
    strata_url: str = "http://127.0.0.1:18000/v1",
    strata_api_key: str = "",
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
        strata_url=strata_url,
        strata_api_key=strata_api_key,
        temperature=temperature,
        max_tokens=max_tokens,
        search_dirs=search_dirs,
    ):
        chunks.append(delta)
    full = "".join(chunks)
    if (
        full.startswith("[演示模式")
        or full.startswith("[提示 ·")
        or full.startswith("[Strata ")
    ):
        engine = "demo_fallback"
    return full, engine
