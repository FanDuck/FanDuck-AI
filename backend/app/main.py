"""FastAPI application entrypoint for SolisCore with auto-managed local inference lifespans."""

from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.adapters.llamacpp_engine import llamacpp_runtime
from app.adapters.llm_adapter import ensure_ollama_running
from app.config import MEDIA_DIR
from app.core.storage import storage
from app.routers import agent, chat, image, models, openai_api, system, video


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Silently auto-start Ollama in background if installed on host, so user never has to run anything manually
    cfg = storage.get_settings()
    asyncio.create_task(
        ensure_ollama_running(cfg["ollama_url"], models_dir=cfg.get("models_save_dir"))
    )
    try:
        yield
    finally:
        llamacpp_runtime.stop()


app = FastAPI(
    title="FanDuck AI Backend",
    version="1.0.2",
    description="FanDuck AI V1.02 self-contained local AI orchestration server.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/media", StaticFiles(directory=str(MEDIA_DIR)), name="media")

app.include_router(system.router)
app.include_router(models.router)
app.include_router(chat.router)
app.include_router(image.router)
app.include_router(video.router)
app.include_router(agent.router)
app.include_router(openai_api.router)


@app.get("/api/health")
async def health() -> dict[str, str]:
    return {"status": "ok", "service": "soliscore-backend"}
