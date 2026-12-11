"""Standalone executable entrypoint for PyInstaller-frozen OpenLocStudio backend."""

from __future__ import annotations

import multiprocessing
import os
import sys

import uvicorn

from app.main import app


def main() -> None:
    multiprocessing.freeze_support()
    port = int(os.environ.get("OPENLOC_PORT", "18421"))
    uvicorn.run(app, host="127.0.0.1", port=port, log_level="warning")


if __name__ == "__main__":
    main()
