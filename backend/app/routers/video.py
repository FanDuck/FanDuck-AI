"""AI Video Studio endpoints."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.adapters.video_adapter import submit_video_job
from app.config import VIDEOS_DIR
from app.core.storage import storage

router = APIRouter(prefix="/api/video", tags=["video"])


class VideoGenerateRequest(BaseModel):
    prompt: str
    model: str = "Wan2.1-T2V-1.3B"
    width: int = 640
    height: int = 360
    frames: int = 16
    fps: int = 10
    init_image_base64: str | None = None
    engine_mode: str = "auto"


def _enrich_job(job: dict[str, Any]) -> dict[str, Any]:
    job["preview_urls"] = [f"/media/videos/{name}" for name in job.get("preview_frames", [])]
    return job


@router.get("/jobs")
async def list_jobs() -> list[dict[str, Any]]:
    return [_enrich_job(j) for j in storage.list_video_jobs()]


@router.get("/jobs/{job_id}")
async def get_job(job_id: str) -> dict[str, Any]:
    job = storage.get_video_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Video job not found")
    return _enrich_job(job)


@router.post("/generate")
async def create_video(payload: VideoGenerateRequest) -> dict[str, Any]:
    job = submit_video_job(
        prompt=payload.prompt,
        model=payload.model,
        width=payload.width,
        height=payload.height,
        frames=payload.frames,
        fps=payload.fps,
        init_image_base64=payload.init_image_base64,
        engine_mode=payload.engine_mode,
    )
    return _enrich_job(job)


@router.delete("/jobs/{job_id}")
async def remove_video_job(job_id: str) -> dict[str, str]:
    frames = storage.delete_video_job(job_id)
    for fname in frames:
        fp = VIDEOS_DIR / fname
        if fp.exists():
            fp.unlink(missing_ok=True)
    return {"status": "deleted"}
