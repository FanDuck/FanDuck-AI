"""Lightweight SQLite persistence for OpenLocStudio."""

from __future__ import annotations

import json
import sqlite3
import time
import uuid
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterator

from app.config import DB_PATH, DEFAULT_SETTINGS


def _init_schema(conn: sqlite3.Connection) -> None:
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS chat_sessions (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            model TEXT NOT NULL,
            provider TEXT NOT NULL,
            created_at REAL NOT NULL,
            updated_at REAL NOT NULL
        );

        CREATE TABLE IF NOT EXISTS chat_messages (
            id TEXT PRIMARY KEY,
            session_id TEXT NOT NULL,
            role TEXT NOT NULL,
            content TEXT NOT NULL,
            created_at REAL NOT NULL,
            FOREIGN KEY(session_id) REFERENCES chat_sessions(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS generated_images (
            id TEXT PRIMARY KEY,
            prompt TEXT NOT NULL,
            negative_prompt TEXT NOT NULL,
            model TEXT NOT NULL,
            width INTEGER NOT NULL,
            height INTEGER NOT NULL,
            steps INTEGER NOT NULL,
            cfg_scale REAL NOT NULL,
            seed INTEGER NOT NULL,
            file_name TEXT NOT NULL,
            engine TEXT NOT NULL,
            created_at REAL NOT NULL
        );

        CREATE TABLE IF NOT EXISTS video_jobs (
            id TEXT PRIMARY KEY,
            prompt TEXT NOT NULL,
            model TEXT NOT NULL,
            width INTEGER NOT NULL,
            height INTEGER NOT NULL,
            frames INTEGER NOT NULL,
            fps INTEGER NOT NULL,
            status TEXT NOT NULL,
            progress INTEGER NOT NULL,
            engine TEXT NOT NULL,
            preview_frames TEXT NOT NULL,
            error TEXT,
            created_at REAL NOT NULL,
            updated_at REAL NOT NULL
        );

        CREATE TABLE IF NOT EXISTS agent_runs (
            id TEXT PRIMARY KEY,
            goal TEXT NOT NULL,
            workspace TEXT NOT NULL,
            model TEXT NOT NULL,
            status TEXT NOT NULL,
            steps_json TEXT NOT NULL,
            final_answer TEXT,
            created_at REAL NOT NULL
        );
        """
    )


class Storage:
    """Thread-safe SQLite helper."""

    def __init__(self, db_path: Path = DB_PATH) -> None:
        self.db_path = db_path
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        with self.connect() as conn:
            _init_schema(conn)
            for key, value in DEFAULT_SETTINGS.items():
                conn.execute(
                    "INSERT OR IGNORE INTO settings(key, value) VALUES(?, ?)",
                    (key, value),
                )

    @contextmanager
    def connect(self) -> Iterator[sqlite3.Connection]:
        conn = sqlite3.connect(str(self.db_path), check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON;")
        try:
            yield conn
            conn.commit()
        finally:
            conn.close()

    # --- Settings ---
    def get_settings(self) -> dict[str, str]:
        with self.connect() as conn:
            rows = conn.execute("SELECT key, value FROM settings").fetchall()
        data = dict(DEFAULT_SETTINGS)
        for row in rows:
            data[row["key"]] = row["value"]
        return data

    def update_settings(self, updates: dict[str, str]) -> dict[str, str]:
        with self.connect() as conn:
            for k, v in updates.items():
                conn.execute(
                    "INSERT INTO settings(key, value) VALUES(?, ?) "
                    "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                    (k, str(v)),
                )
        return self.get_settings()

    # --- Chat ---
    def list_chat_sessions(self) -> list[dict[str, Any]]:
        with self.connect() as conn:
            rows = conn.execute(
                "SELECT * FROM chat_sessions ORDER BY updated_at DESC"
            ).fetchall()
        return [dict(r) for r in rows]

    def create_chat_session(self, title: str, model: str, provider: str) -> dict[str, Any]:
        now = time.time()
        sid = uuid.uuid4().hex[:12]
        with self.connect() as conn:
            conn.execute(
                "INSERT INTO chat_sessions(id, title, model, provider, created_at, updated_at) "
                "VALUES(?, ?, ?, ?, ?, ?)",
                (sid, title, model, provider, now, now),
            )
        return {
            "id": sid,
            "title": title,
            "model": model,
            "provider": provider,
            "created_at": now,
            "updated_at": now,
        }

    def delete_chat_session(self, session_id: str) -> None:
        with self.connect() as conn:
            conn.execute("DELETE FROM chat_sessions WHERE id = ?", (session_id,))

    def get_chat_messages(self, session_id: str) -> list[dict[str, Any]]:
        with self.connect() as conn:
            rows = conn.execute(
                "SELECT * FROM chat_messages WHERE session_id = ? ORDER BY created_at ASC",
                (session_id,),
            ).fetchall()
        return [dict(r) for r in rows]

    def add_chat_message(self, session_id: str, role: str, content: str) -> dict[str, Any]:
        now = time.time()
        mid = uuid.uuid4().hex[:12]
        with self.connect() as conn:
            conn.execute(
                "INSERT INTO chat_messages(id, session_id, role, content, created_at) "
                "VALUES(?, ?, ?, ?, ?)",
                (mid, session_id, role, content, now),
            )
            if role == "user" and content.strip():
                short_title = content.strip().splitlines()[0][:24]
                conn.execute(
                    "UPDATE chat_sessions SET updated_at = ?, "
                    "title = CASE WHEN title IN ('新对话', '新本地对话') THEN ? ELSE title END "
                    "WHERE id = ?",
                    (now, short_title, session_id),
                )
            else:
                conn.execute(
                    "UPDATE chat_sessions SET updated_at = ? WHERE id = ?",
                    (now, session_id),
                )
        return {
            "id": mid,
            "session_id": session_id,
            "role": role,
            "content": content,
            "created_at": now,
        }

    # --- Images ---
    def add_image(self, record: dict[str, Any]) -> dict[str, Any]:
        with self.connect() as conn:
            conn.execute(
                """
                INSERT INTO generated_images(
                    id, prompt, negative_prompt, model, width, height,
                    steps, cfg_scale, seed, file_name, engine, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    record["id"],
                    record["prompt"],
                    record["negative_prompt"],
                    record["model"],
                    record["width"],
                    record["height"],
                    record["steps"],
                    record["cfg_scale"],
                    record["seed"],
                    record["file_name"],
                    record["engine"],
                    record["created_at"],
                ),
            )
        return record

    def list_images(self, limit: int = 40) -> list[dict[str, Any]]:
        with self.connect() as conn:
            rows = conn.execute(
                "SELECT * FROM generated_images ORDER BY created_at DESC LIMIT ?",
                (limit,),
            ).fetchall()
        return [dict(r) for r in rows]

    def get_image(self, image_id: str) -> dict[str, Any] | None:
        with self.connect() as conn:
            row = conn.execute(
                "SELECT * FROM generated_images WHERE id = ?", (image_id,)
            ).fetchone()
        return dict(row) if row else None

    def delete_image(self, image_id: str) -> str | None:
        with self.connect() as conn:
            row = conn.execute(
                "SELECT file_name FROM generated_images WHERE id = ?", (image_id,)
            ).fetchone()
            if not row:
                return None
            conn.execute("DELETE FROM generated_images WHERE id = ?", (image_id,))
            return row["file_name"]

    # --- Video Jobs ---
    def create_video_job(self, job: dict[str, Any]) -> dict[str, Any]:
        with self.connect() as conn:
            conn.execute(
                """
                INSERT INTO video_jobs(
                    id, prompt, model, width, height, frames, fps,
                    status, progress, engine, preview_frames, error, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    job["id"],
                    job["prompt"],
                    job["model"],
                    job["width"],
                    job["height"],
                    job["frames"],
                    job["fps"],
                    job["status"],
                    job["progress"],
                    job["engine"],
                    json.dumps(job.get("preview_frames", [])),
                    job.get("error"),
                    job["created_at"],
                    job["updated_at"],
                ),
            )
        return job

    def update_video_job(self, job_id: str, **fields: Any) -> None:
        if not fields:
            return
        fields["updated_at"] = time.time()
        if "preview_frames" in fields and isinstance(fields["preview_frames"], list):
            fields["preview_frames"] = json.dumps(fields["preview_frames"])
        assignments = ", ".join(f"{k} = ?" for k in fields)
        values = list(fields.values()) + [job_id]
        with self.connect() as conn:
            conn.execute(f"UPDATE video_jobs SET {assignments} WHERE id = ?", values)

    def list_video_jobs(self, limit: int = 30) -> list[dict[str, Any]]:
        with self.connect() as conn:
            rows = conn.execute(
                "SELECT * FROM video_jobs ORDER BY created_at DESC LIMIT ?", (limit,)
            ).fetchall()
        result = []
        for r in rows:
            d = dict(r)
            d["preview_frames"] = json.loads(d.get("preview_frames") or "[]")
            result.append(d)
        return result

    def get_video_job(self, job_id: str) -> dict[str, Any] | None:
        with self.connect() as conn:
            row = conn.execute("SELECT * FROM video_jobs WHERE id = ?", (job_id,)).fetchone()
        if not row:
            return None
        d = dict(row)
        d["preview_frames"] = json.loads(d.get("preview_frames") or "[]")
        return d

    def delete_video_job(self, job_id: str) -> list[str]:
        with self.connect() as conn:
            row = conn.execute(
                "SELECT preview_frames FROM video_jobs WHERE id = ?", (job_id,)
            ).fetchone()
            if not row:
                return []
            frames = json.loads(row["preview_frames"] or "[]")
            conn.execute("DELETE FROM video_jobs WHERE id = ?", (job_id,))
            return frames

    # --- Agent Runs ---
    def save_agent_run(self, run: dict[str, Any]) -> dict[str, Any]:
        with self.connect() as conn:
            conn.execute(
                """
                INSERT INTO agent_runs(id, goal, workspace, model, status, steps_json, final_answer, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    run["id"],
                    run["goal"],
                    run["workspace"],
                    run["model"],
                    run["status"],
                    json.dumps(run["steps"], ensure_ascii=False),
                    run.get("final_answer"),
                    run["created_at"],
                ),
            )
        return run

    def list_agent_runs(self, limit: int = 20) -> list[dict[str, Any]]:
        with self.connect() as conn:
            rows = conn.execute(
                "SELECT * FROM agent_runs ORDER BY created_at DESC LIMIT ?", (limit,)
            ).fetchall()
        out = []
        for r in rows:
            d = dict(r)
            d["steps"] = json.loads(d.pop("steps_json") or "[]")
            out.append(d)
        return out

    def delete_agent_run(self, run_id: str) -> None:
        with self.connect() as conn:
            conn.execute("DELETE FROM agent_runs WHERE id = ?", (run_id,))


storage = Storage()
