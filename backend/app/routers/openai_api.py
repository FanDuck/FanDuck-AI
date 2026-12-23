"""OpenAI-compatible local API server (/v1/models and /v1/chat/completions)."""

from __future__ import annotations

import json
import time
import uuid
from typing import Any

from fastapi import APIRouter
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from app.adapters.llamacpp_engine import find_local_gguf_models
from app.adapters.llm_adapter import (
    check_ollama,
    check_openai_compat,
    check_strata,
    complete_once,
    stream_chat_completion,
)
from app.core.storage import storage

router = APIRouter(prefix="/v1", tags=["openai-compatible"])


class OpenAIChatRequest(BaseModel):
    model: str = "qwen2.5:7b"
    messages: list[dict[str, str]]
    temperature: float = 0.7
    max_tokens: int = 2048
    stream: bool = False


@router.get("/models")
async def list_v1_models() -> dict[str, Any]:
    cfg = storage.get_settings()
    ggufs = [p.name for p in find_local_gguf_models([cfg.get("models_save_dir", ""), cfg.get("models_scan_dir", "")])]
    ollama = await check_ollama(cfg["ollama_url"])
    strata = await check_strata(
        cfg.get("strata_url", "http://127.0.0.1:18000/v1"),
        cfg.get("strata_api_key", ""),
    )
    openai_compat = await check_openai_compat(cfg["openai_compat_url"])
    names = list(dict.fromkeys(ggufs + strata["models"] + ollama["models"] + openai_compat["models"]))
    if not names:
        names = ["qwen2.5-1.5b-instruct-q4_k_m.gguf"]
    now = int(time.time())
    return {
        "object": "list",
        "data": [
            {"id": m, "object": "model", "created": now, "owned_by": "soliscore-local"}
            for m in names
        ],
    }


@router.post("/chat/completions")
async def chat_completions(payload: OpenAIChatRequest) -> Any:
    cfg = storage.get_settings()
    provider = "builtin"
    search_dirs = [cfg.get("models_save_dir", ""), cfg.get("models_scan_dir", "")]
    completion_id = f"chatcmpl-{uuid.uuid4().hex[:16]}"
    created = int(time.time())

    if payload.stream:
        async def sse_gen():
            async for delta in stream_chat_completion(
                provider=provider,
                model=payload.model,
                messages=payload.messages,
                ollama_url=cfg["ollama_url"],
                openai_url=cfg["openai_compat_url"],
                strata_url=cfg.get("strata_url", "http://127.0.0.1:18000/v1"),
                strata_api_key=cfg.get("strata_api_key", ""),
                temperature=payload.temperature,
                max_tokens=payload.max_tokens,
                search_dirs=search_dirs,
            ):
                chunk = {
                    "id": completion_id,
                    "object": "chat.completion.chunk",
                    "created": created,
                    "model": payload.model,
                    "choices": [{"index": 0, "delta": {"content": delta}, "finish_reason": None}],
                }
                yield f"data: {json.dumps(chunk, ensure_ascii=False)}\n\n"
            done_chunk = {
                "id": completion_id,
                "object": "chat.completion.chunk",
                "created": created,
                "model": payload.model,
                "choices": [{"index": 0, "delta": {}, "finish_reason": "stop"}],
            }
            yield f"data: {json.dumps(done_chunk)}\n\n"
            yield "data: [DONE]\n\n"

        return StreamingResponse(sse_gen(), media_type="text/event-stream")

    text, _ = await complete_once(
        provider=provider,
        model=payload.model,
        messages=payload.messages,
        ollama_url=cfg["ollama_url"],
        openai_url=cfg["openai_compat_url"],
        strata_url=cfg.get("strata_url", "http://127.0.0.1:18000/v1"),
        strata_api_key=cfg.get("strata_api_key", ""),
        temperature=payload.temperature,
        max_tokens=payload.max_tokens,
        search_dirs=search_dirs,
    )
    return {
        "id": completion_id,
        "object": "chat.completion",
        "created": created,
        "model": payload.model,
        "choices": [
            {
                "index": 0,
                "message": {"role": "assistant", "content": text},
                "finish_reason": "stop",
            }
        ],
    }
