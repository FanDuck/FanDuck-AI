"""Local Agent execution and history endpoints."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter
from pydantic import BaseModel

from app.agent.runner import run_agent_task
from app.core.storage import storage

router = APIRouter(prefix="/api/agent", tags=["agent"])


class AgentRunRequest(BaseModel):
    goal: str
    workspace: str | None = None
    model: str = "qwen2.5:7b"
    provider: str = "ollama"
    max_steps: int = 5


@router.get("/runs")
async def list_runs() -> list[dict[str, Any]]:
    return storage.list_agent_runs()


@router.post("/run")
async def execute_agent(payload: AgentRunRequest) -> dict[str, Any]:
    cfg = storage.get_settings()
    ws = (payload.workspace or "").strip() or cfg["agent_workspace"]
    return await run_agent_task(
        goal=payload.goal,
        workspace=ws,
        provider=payload.provider,
        model=payload.model,
        ollama_url=cfg["ollama_url"],
        openai_url=cfg["openai_compat_url"],
        strata_url=cfg.get("strata_url", "http://127.0.0.1:18000/v1"),
        strata_api_key=cfg.get("strata_api_key", ""),
        max_steps=payload.max_steps,
        search_dirs=[cfg.get("models_save_dir", ""), cfg.get("models_scan_dir", "")],
    )


@router.delete("/runs/{run_id}")
async def delete_run(run_id: str) -> dict[str, str]:
    storage.delete_agent_run(run_id)
    return {"status": "deleted"}
