"""Automated API smoke tests for OpenLocStudio backend."""

from __future__ import annotations

import base64
import time

from fastapi.testclient import TestClient

from app.agent.tools import execute_tool
from app.config import IMAGES_DIR
from app.main import app

client = TestClient(app)


def test_health_and_system_info() -> None:
    r = client.get("/api/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"

    sys_r = client.get("/api/system/info")
    assert sys_r.status_code == 200
    data = sys_r.json()
    assert "hardware" in data
    assert "tier" in data["hardware"]
    assert "engines" in data
    assert data["engines"]["llamacpp"]["online"] is True
    assert data["engines"]["sdcpp"]["online"] is True


def test_openai_compatible_local_api() -> None:
    models_r = client.get("/v1/models")
    assert models_r.status_code == 200
    assert models_r.json()["object"] == "list"

    chat_r = client.post(
        "/v1/chat/completions",
        json={
            "model": "qwen2.5:7b",
            "messages": [{"role": "user", "content": "ping"}],
            "stream": False,
        },
    )
    assert chat_r.status_code == 200
    assert len(chat_r.json()["choices"]) == 1


def test_chat_session_lifecycle() -> None:
    created = client.post(
        "/api/chat/sessions",
        json={"title": "Test Chat", "model": "qwen2.5:7b", "provider": "ollama"},
    )
    assert created.status_code == 200
    sid = created.json()["id"]

    stream_r = client.post(
        "/api/chat/stream",
        json={"session_id": sid, "content": "Hello", "model": "qwen2.5:7b", "provider": "ollama"},
    )
    assert stream_r.status_code == 200
    assert "data:" in stream_r.text

    msgs = client.get(f"/api/chat/sessions/{sid}/messages")
    assert msgs.status_code == 200
    assert len(msgs.json()) == 2

    client.delete(f"/api/chat/sessions/{sid}")


def test_image_generation_and_cleanup() -> None:
    st = client.get("/api/image/status")
    assert st.status_code == 200
    assert st.json()["sdcpp_ready"] is True

    gen = client.post(
        "/api/image/generate",
        json={
            "prompt": "Cyberpunk neon city",
            "width": 512,
            "height": 512,
            "steps": 12,
            "engine_mode": "preview_test",
        },
    )
    assert gen.status_code == 200
    img = gen.json()
    assert img["url"].startswith("/media/images/")

    up = client.post(f"/api/image/{img['id']}/upscale")
    assert up.status_code == 200
    up_img = up.json()
    assert up_img["width"] == 1024

    del_r = client.delete(f"/api/image/{img['id']}")
    assert del_r.status_code == 200
    client.delete(f"/api/image/{up_img['id']}")


def test_models_and_download_queue() -> None:
    r = client.get("/api/models")
    assert r.status_code == 200
    body = r.json()
    assert len(body["recommended"]) >= 5
    assert "models_dir" in body

    dl = client.get("/api/models/downloads")
    assert dl.status_code == 200
    assert isinstance(dl.json(), list)

    start_r = client.post("/api/system/ollama/start")
    assert start_r.status_code == 200
    assert "installed" in start_r.json()


def test_agent_run_sandbox() -> None:
    # Verify unary negative AST math fix
    assert execute_tool("calculate", {"expression": "-5 + 12 * 2"}, ".") == "-5 + 12 * 2 = 19"

    # Verify settings upsert SQLite regression fix
    cur_cfg = client.get("/api/system/settings").json()
    up_r = client.put("/api/system/settings", json={"settings": {"ollama_url": cur_cfg["ollama_url"]}})
    assert up_r.status_code == 200

    run_r = client.post(
        "/api/agent/run",
        json={"goal": "Inspect workspace files", "workspace": "."},
    )
    assert run_r.status_code == 200
    body = run_r.json()
    assert body["status"] == "completed"
    assert len(body["steps"]) >= 1

    del_run = client.delete(f"/api/agent/runs/{body['id']}")
    assert del_run.status_code == 200


def test_chinese_video_generation_and_cleanup() -> None:
    with TestClient(app) as live_client:
        gen_r = live_client.post(
            "/api/video/generate",
            json={
                "prompt": "一只小黄鸭在湖面上游动，雪花飘落，平滑推进镜头",
                "width": 384,
                "height": 256,
                "frames": 8,
                "fps": 8,
                "engine_mode": "preview_test",
            },
        )
        assert gen_r.status_code == 200
        job_id = gen_r.json()["id"]

        poll = {}
        for _ in range(40):
            poll = live_client.get(f"/api/video/jobs/{job_id}").json()
            if poll.get("status") in ("completed", "failed"):
                break
            time.sleep(0.1)

        assert poll.get("status") == "completed"
        assert poll["preview_urls"][0].endswith(".webp")

        del_v = live_client.delete(f"/api/video/jobs/{job_id}")
        assert del_v.status_code == 200


def test_stable_diffusion_pro_pipeline_and_png_info() -> None:
    st = client.get("/api/image/status")
    assert st.status_code == 200
    st_body = st.json()
    assert "installed_loras" in st_body
    assert "style_presets" in st_body

    # 1. Test AI Magic Prompt expansion
    mp = client.post(
        "/api/image/magic-prompt",
        json={"prompt": "雨夜街头的少女", "style_preset": "cyberpunk"},
    )
    assert mp.status_code == 200
    mp_body = mp.json()
    assert "雨夜街头的少女" in mp_body["prompt"] or len(mp_body["prompt"]) > 10
    assert len(mp_body["negative_prompt"]) > 5

    # 2. Test Batch Count (2x) + Pro Sampler/Scheduler/CLIP Skip + A1111 PNG Metadata round-trip
    gen = client.post(
        "/api/image/generate",
        json={
            "prompt": "Cute anime cat in cherry blossoms",
            "negative_prompt": "lowres, blurry",
            "width": 512,
            "height": 512,
            "steps": 22,
            "cfg_scale": 6.5,
            "seed": 123456,
            "batch_count": 2,
            "sampler": "dpm++2m",
            "scheduler": "karras",
            "clip_skip": 2,
            "style_preset": "anime",
            "hires_fix": True,
            "hires_scale": 1.5,
            "engine_mode": "preview_test",
        },
    )
    assert gen.status_code == 200
    primary = gen.json()
    assert "batch_items" in primary
    assert len(primary["batch_items"]) == 2
    assert primary["batch_items"][0]["seed"] == 123456
    assert primary["batch_items"][1]["seed"] == 123457

    # 3. Verify PNG Info metadata extraction from the generated PNG file
    png_file = IMAGES_DIR / primary["file_name"]
    assert png_file.exists()
    b64_png = "data:image/png;base64," + base64.b64encode(png_file.read_bytes()).decode("ascii")
    info_r = client.post("/api/image/png-info", json={"image_base64": b64_png})
    assert info_r.status_code == 200
    parsed = info_r.json()
    assert parsed["has_metadata"] is True
    assert "Cute anime cat" in parsed["prompt"]
    assert parsed["steps"] == 22
    assert parsed["sampler"] == "dpm++2m"
    assert parsed["scheduler"] == "karras"
    assert parsed["seed"] == 123456
    assert parsed["clip_skip"] == 2

    for item in primary["batch_items"]:
        client.delete(f"/api/image/{item['id']}")


def test_strata_engine_status_and_provider_routing() -> None:
    sys_r = client.get("/api/system/info")
    assert sys_r.status_code == 200
    engines = sys_r.json()["engines"]
    assert "strata" in engines
    assert "url" in engines["strata"]

    start_r = client.post("/api/system/strata/start")
    assert start_r.status_code == 200
    assert "installed" in start_r.json()

    created = client.post(
        "/api/chat/sessions",
        json={"title": "Strata Test", "model": "qwen-moe", "provider": "strata"},
    )
    assert created.status_code == 200
    sid = created.json()["id"]

    stream_r = client.post(
        "/api/chat/stream",
        json={"session_id": sid, "content": "Hello Strata", "model": "qwen-moe", "provider": "strata"},
    )
    assert stream_r.status_code == 200
    assert "data:" in stream_r.text
    client.delete(f"/api/chat/sessions/{sid}")
