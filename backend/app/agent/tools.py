"""Safe, workspace-sandboxed tools for the Local Agent."""

from __future__ import annotations

import ast
import operator
from pathlib import Path
from typing import Any

from app.core.hardware import get_hardware_info

_SAFE_OPS = {
    ast.Add: operator.add,
    ast.Sub: operator.sub,
    ast.Mult: operator.mul,
    ast.Div: operator.truediv,
    ast.FloorDiv: operator.floordiv,
    ast.Mod: operator.mod,
    ast.Pow: operator.pow,
    ast.USub: operator.neg,
    ast.UAdd: operator.pos,
}


def _safe_eval_ast(node: ast.AST) -> float | int:
    if isinstance(node, ast.Expression):
        return _safe_eval_ast(node.body)
    if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)):
        return node.value
    if isinstance(node, ast.BinOp) and type(node.op) in _SAFE_OPS:
        return _SAFE_OPS[type(node.op)](_safe_eval_ast(node.left), _safe_eval_ast(node.right))
    if isinstance(node, ast.UnaryOp) and type(node.op) in _SAFE_OPS:
        return _SAFE_OPS[type(node.op)](_safe_eval_ast(node.operand))
    raise ValueError("Unsupported mathematical expression")


def _resolve_in_workspace(workspace: Path, rel_path: str) -> Path:
    ws_resolved = workspace.resolve()
    target = (ws_resolved / rel_path).resolve()
    if target != ws_resolved and not target.is_relative_to(ws_resolved):
        raise PermissionError(f"Path '{rel_path}' escapes workspace '{ws_resolved}'")
    return target


def execute_tool(name: str, args: dict[str, Any], workspace_dir: str) -> str:
    """Execute a named tool safely inside the given workspace."""
    workspace = Path(workspace_dir)
    if not workspace.exists():
        return f"Error: workspace '{workspace_dir}' does not exist."

    try:
        if name == "list_files":
            rel = str(args.get("path", "."))
            target = _resolve_in_workspace(workspace, rel)
            if not target.is_dir():
                return f"Error: '{rel}' is not a directory."
            items = []
            for entry in sorted(target.iterdir(), key=lambda p: (not p.is_dir(), p.name.lower()))[:60]:
                tag = "[DIR]" if entry.is_dir() else f"[{entry.stat().st_size} B]"
                items.append(f"{tag} {entry.name}")
            return "\n".join(items) if items else "(empty directory)"

        if name == "read_file":
            rel = str(args.get("path", ""))
            if not rel:
                return "Error: 'path' is required."
            target = _resolve_in_workspace(workspace, rel)
            if not target.is_file():
                return f"Error: file '{rel}' not found."
            text = target.read_text(encoding="utf-8", errors="replace")
            if len(text) > 6000:
                return text[:6000] + "\n... (truncated)"
            return text

        if name == "write_file":
            rel = str(args.get("path", ""))
            content = str(args.get("content", ""))
            if not rel:
                return "Error: 'path' is required."
            target = _resolve_in_workspace(workspace, rel)
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(content, encoding="utf-8")
            return f"Successfully wrote {len(content)} chars to '{rel}'."

        if name == "calculate":
            expr = str(args.get("expression", "")).strip()
            if not expr:
                return "Error: 'expression' is required."
            tree = ast.parse(expr, mode="eval")
            result = _safe_eval_ast(tree)
            return f"{expr} = {result}"

        if name == "system_info":
            info = get_hardware_info()
            return (
                f"OS: {info['os']} ({info['arch']})\n"
                f"CPU Cores: {info['cpu_cores_logical']} | Usage: {info['cpu_percent']}%\n"
                f"RAM: {info['ram_used_gb']} / {info['ram_total_gb']} GB ({info['ram_percent']}%)\n"
                f"Recommended Backend: {info['recommended_backend']}\n"
                f"GPUs: {info['gpus']}"
            )

        return f"Unknown tool: {name}"
    except Exception as exc:
        return f"Tool error ({name}): {exc}"


TOOL_DESCRIPTIONS = """Available tools (respond ONLY with valid JSON when calling a tool):
1. list_files: {"tool": "list_files", "args": {"path": "."}}
2. read_file: {"tool": "read_file", "args": {"path": "relative/file.txt"}}
3. write_file: {"tool": "write_file", "args": {"path": "relative/file.txt", "content": "..."}}
4. calculate: {"tool": "calculate", "args": {"expression": "2 + 3 * 4"}}
5. system_info: {"tool": "system_info", "args": {}}

When you have the final answer for the user, respond with:
{"final_answer": "your clear summary here"}"""
