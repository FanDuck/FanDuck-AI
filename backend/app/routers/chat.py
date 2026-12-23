"""Local LLM chat sessions and SSE streaming completions."""

from __future__ import annotations

import json
from typing import Any

from fastapi import APIRouter
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from app.adapters.llm_adapter import stream_chat_completion
from app.core.storage import storage

router = APIRouter(prefix="/api/chat", tags=["chat"])


class CreateSessionRequest(BaseModel):
    title: str = "新对话"
    model: str = "qwen2.5-1.5b-instruct-q4_k_m.gguf"
    provider: str = "builtin"


class SendMessageRequest(BaseModel):
    session_id: str
    content: str
    model: str = "qwen2.5-1.5b-instruct-q4_k_m.gguf"
    provider: str = "builtin"
    system_prompt: str = "你是一个运行在用户本地电脑上的开源 AI 助手，回答清晰、准确且有条理。"
    temperature: float = 0.7
    max_tokens: int = 2048
    num_ctx: int = 8192


@router.get("/sessions")
async def list_sessions() -> list[dict[str, Any]]:
    return storage.list_chat_sessions()


@router.post("/sessions")
async def create_session(payload: CreateSessionRequest) -> dict[str, Any]:
    return storage.create_chat_session(payload.title, payload.model, payload.provider)


@router.delete("/sessions/{session_id}")
async def delete_session(session_id: str) -> dict[str, str]:
    storage.delete_chat_session(session_id)
    return {"status": "deleted"}


@router.get("/sessions/{session_id}/messages")
async def get_messages(session_id: str) -> list[dict[str, Any]]:
    return storage.get_chat_messages(session_id)


@router.post("/stream")
async def stream_message(payload: SendMessageRequest) -> StreamingResponse:
    cfg = storage.get_settings()
    storage.add_chat_message(payload.session_id, "user", payload.content)

    history = storage.get_chat_messages(payload.session_id)
    llm_messages: list[dict[str, str]] = []
    if payload.system_prompt.strip():
        llm_messages.append({"role": "system", "content": payload.system_prompt.strip()})
    for msg in history:
        llm_messages.append({"role": msg["role"], "content": msg["content"]})

    async def event_generator():
        full_reply: list[str] = []
        async for delta in stream_chat_completion(
            provider=payload.provider,
            model=payload.model,
            messages=llm_messages,
            ollama_url=cfg["ollama_url"],
            openai_url=cfg["openai_compat_url"],
            strata_url=cfg.get("strata_url", "http://127.0.0.1:18000/v1"),
            strata_api_key=cfg.get("strata_api_key", ""),
            temperature=payload.temperature,
            max_tokens=payload.max_tokens,
            num_ctx=payload.num_ctx,
            search_dirs=[cfg.get("models_save_dir", ""), cfg.get("models_scan_dir", "")],
        ):
            full_reply.append(delta)
            yield f"data: {json.dumps({'delta': delta}, ensure_ascii=False)}\n\n"

        final_text = "".join(full_reply)
        saved = storage.add_chat_message(payload.session_id, "assistant", final_text)
        yield f"data: {json.dumps({'done': True, 'message': saved}, ensure_ascii=False)}\n\n"

    return StreamingResponse(event_generator(), media_type="text/event-stream")
