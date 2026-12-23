"""Local ReAct Agent runner with tool-calling loop and offline fallback."""

from __future__ import annotations

import json
import re
import time
import uuid
from typing import Any

from app.adapters.llm_adapter import complete_once
from app.agent.tools import TOOL_DESCRIPTIONS, execute_tool
from app.core.storage import storage


def _extract_json_block(text: str) -> dict[str, Any] | None:
    text = text.strip()
    try:
        obj = json.loads(text)
        if isinstance(obj, dict):
            return obj
    except Exception:
        pass
    match = re.search(r"\{[\s\S]*\}", text)
    if match:
        try:
            obj = json.loads(match.group(0))
            if isinstance(obj, dict):
                return obj
        except Exception:
            pass
    return None


async def run_agent_task(
    *,
    goal: str,
    workspace: str,
    provider: str,
    model: str,
    ollama_url: str,
    openai_url: str,
    strata_url: str = "http://127.0.0.1:18000/v1",
    strata_api_key: str = "",
    max_steps: int = 5,
    search_dirs: list[str] | None = None,
) -> dict[str, Any]:
    """Execute a multi-step local agent task and persist the trace."""
    run_id = uuid.uuid4().hex[:12]
    steps: list[dict[str, Any]] = []
    final_answer = ""

    system_prompt = (
        "You are SolisCore Local Agent running on the user's machine.\n"
        f"Current workspace: {workspace}\n\n"
        f"{TOOL_DESCRIPTIONS}\n"
        "Think step-by-step and output strictly one JSON object per turn."
    )
    messages: list[dict[str, str]] = [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": goal},
    ]

    used_demo = False
    for step_idx in range(1, max_steps + 1):
        reply, engine = await complete_once(
            provider=provider,
            model=model,
            messages=messages,
            ollama_url=ollama_url,
            openai_url=openai_url,
            strata_url=strata_url,
            strata_api_key=strata_api_key,
            search_dirs=search_dirs,
        )
        if engine == "demo_fallback":
            used_demo = True
            break

        parsed = _extract_json_block(reply)
        if not parsed:
            steps.append(
                {
                    "step": step_idx,
                    "thought": reply,
                    "tool": None,
                    "args": None,
                    "observation": None,
                }
            )
            final_answer = reply
            break

        if "final_answer" in parsed:
            steps.append(
                {
                    "step": step_idx,
                    "thought": "已收集足够信息，准备输出最终结论。",
                    "tool": None,
                    "args": None,
                    "observation": None,
                }
            )
            final_answer = str(parsed["final_answer"])
            break

        tool_name = str(parsed.get("tool", ""))
        tool_args = parsed.get("args") or {}
        if not isinstance(tool_args, dict):
            tool_args = {}

        observation = execute_tool(tool_name, tool_args, workspace)
        steps.append(
            {
                "step": step_idx,
                "thought": f"调用本地工具 `{tool_name}`",
                "tool": tool_name,
                "args": tool_args,
                "observation": observation,
            }
        )
        messages.append({"role": "assistant", "content": reply})
        messages.append(
            {
                "role": "user",
                "content": f"Tool `{tool_name}` observation:\n{observation}\n\nContinue or provide final_answer JSON.",
            }
        )

    if used_demo:
        # Execute real local inspection tools so the user can see live sandboxed tool execution
        ws_files = execute_tool("list_files", {"path": "."}, workspace)
        sys_info = execute_tool("system_info", {}, workspace)
        steps.append(
            {
                "step": 1,
                "thought": "未检测到本地 Ollama/llama.cpp 服务，自动演示安全工作区扫描工具。",
                "tool": "list_files",
                "args": {"path": "."},
                "observation": ws_files,
            }
        )
        steps.append(
            {
                "step": 2,
                "thought": "获取本机硬件与推理后端状态。",
                "tool": "system_info",
                "args": {},
                "observation": sys_info,
            }
        )
        final_answer = (
            f"[演示模式 · 真实工具已执行]\n"
            f"目标：「{goal}」\n"
            f"已完成工作区 `{workspace}` 的目录扫描与硬件检查。"
            f"启动本地 Ollama（如 `qwen2.5:7b`）后即可由大模型自主规划并执行多步读写任务。"
        )
    elif not final_answer:
        final_answer = "已达到最大执行步数，请查看上方工具调用轨迹。"

    run_record = {
        "id": run_id,
        "goal": goal,
        "workspace": workspace,
        "model": model,
        "status": "completed",
        "steps": steps,
        "final_answer": final_answer,
        "created_at": time.time(),
    }
    storage.save_agent_run(run_record)
    return run_record
