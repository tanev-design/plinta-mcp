#!/usr/bin/env python3
"""
Lightweight tool-selection eval harness for plinta-mcp.

Works against any OpenAI-compatible chat-completions endpoint — tested with:
  - Local llama.cpp server (e.g. Qwen 4 35B-A3B at http://127.0.0.1:8081/v1)
  - Ollama / vLLM / OpenAI / Anthropic-compatible gateways

Usage:
  python evals/run_eval.py --dry-run
  python evals/run_eval.py --base-url http://127.0.0.1:8081/v1 --model qwen4-35b-a3b
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

TOOL_SCHEMAS = [
    {
        "type": "function",
        "function": {
            "name": "plinta_route",
            "description": "Route a task prompt (EN or BG) to only the 1-3 relevant Plinta playbooks.",
            "parameters": {
                "type": "object",
                "properties": {
                    "prompt": {"type": "string"},
                    "workspaceDir": {"type": "string"},
                    "maxPlaybooks": {"type": "integer"},
                },
                "required": ["prompt"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "plinta_get_playbook",
            "description": "Fetch the full Markdown content of one Plinta playbook by two-digit ID ('01'..'12').",
            "parameters": {
                "type": "object",
                "properties": {"id": {"type": "string"}},
                "required": ["id"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "plinta_search_terms",
            "description": "Search the 660 bilingual EN/BG craft, UI/UX, backend, DevOps, AI, and SEO lexicon.",
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {"type": "string"},
                    "category": {"type": "string"},
                    "lang": {"type": "string", "enum": ["en", "bg", "both"]},
                    "limit": {"type": "integer"},
                },
                "required": ["query"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "plinta_get_prompt",
            "description": "Fetch a curated Plinta AI prompt blueprint by ID (e.g. 'p03') or keyword query.",
            "parameters": {
                "type": "object",
                "properties": {"id": {"type": "string"}, "query": {"type": "string"}},
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "plinta_gate",
            "description": "Run the sandboxed static craft, syntax, anti-FOUC, and secret-leak gate on a directory.",
            "parameters": {
                "type": "object",
                "properties": {"targetDir": {"type": "string"}},
                "required": ["targetDir"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "plinta_budget_report",
            "description": "Compare token cost of loading all 12 playbooks vs routing a specific prompt.",
            "parameters": {
                "type": "object",
                "properties": {"prompt": {"type": "string"}},
                "required": ["prompt"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "plinta_doctor",
            "description": "Check Plinta MCP server health, corpus counts, and active sandbox roots.",
            "parameters": {"type": "object", "properties": {}},
        },
    },
]

SYSTEM_PROMPT = (
    "You are an engineering agent with access to the plinta-mcp tools. "
    "Pick the single best tool call for the user request."
)


def call_openai_compat(base_url: str, api_key: str, model: str, prompt: str, timeout: int = 60) -> dict:
    url = base_url.rstrip("/") + "/chat/completions"
    payload = {
        "model": model,
        "temperature": 0.0,
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": prompt},
        ],
        "tools": TOOL_SCHEMAS,
        "tool_choice": "auto",
    }
    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"

    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers=headers,
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def score_case(case: dict, tool_calls: list[dict]) -> tuple[bool, str]:
    if not tool_calls:
        return False, "no tool call returned"
    tc = tool_calls[0]
    fn = tc.get("function", {})
    name = fn.get("name", "")
    if name != case["expect_tool"]:
        return False, f"expected {case['expect_tool']}, got {name}"

    raw_args = fn.get("arguments", "{}")
    try:
        args = json.loads(raw_args) if isinstance(raw_args, str) else raw_args
    except json.JSONDecodeError:
        return False, f"invalid JSON args: {raw_args}"

    for key in case.get("expect_arg_keys", []):
        if key not in args or args[key] in ("", None):
            return False, f"missing required arg '{key}' in {args}"

    for key, expected_val in case.get("expect_arg_values", {}).items():
        if str(args.get(key)) != str(expected_val):
            return False, f"arg '{key}' expected '{expected_val}', got '{args.get(key)}'"

    return True, f"ok ({name})"


def main() -> int:
    parser = argparse.ArgumentParser(description="Evaluate LLM tool-selection accuracy on plinta-mcp.")
    parser.add_argument("--base-url", default="http://127.0.0.1:8081/v1")
    parser.add_argument("--model", default="qwen4-35b-a3b")
    parser.add_argument("--api-key", default=os.environ.get("OPENAI_API_KEY", ""))
    parser.add_argument("--dry-run", action="store_true", help="Validate eval cases and scoring without HTTP calls.")
    parser.add_argument("--out", default="", help="Optional path to save JSON eval report.")
    args = parser.parse_args()

    cases_path = Path(__file__).with_name("cases.json")
    cases = json.loads(cases_path.read_text(encoding="utf-8"))
    tool_names = {t["function"]["name"] for t in TOOL_SCHEMAS}

    if args.dry_run:
        for case in cases:
            assert case["expect_tool"] in tool_names, f"Unknown tool in case {case['id']}: {case['expect_tool']}"
        print(f"Dry run OK: {len(cases)} eval cases validated against {len(tool_names)} tool schemas.")
        return 0

    results = []
    passed = 0
    for case in cases:
        t0 = time.perf_counter()
        try:
            resp = call_openai_compat(args.base_url, args.api_key, args.model, case["prompt"])
            msg = resp["choices"][0]["message"]
            tool_calls = msg.get("tool_calls") or []
            ok, reason = score_case(case, tool_calls)
            usage = resp.get("usage", {})
        except urllib.error.URLError as exc:
            print(f"Endpoint unreachable ({args.base_url}): {exc}", file=sys.stderr)
            return 2
        except Exception as exc:
            ok, reason, usage = False, f"error: {exc}", {}

        latency_ms = round((time.perf_counter() - t0) * 1000, 1)
        if ok:
            passed += 1
        results.append(
            {
                "id": case["id"],
                "passed": ok,
                "reason": reason,
                "latency_ms": latency_ms,
                "prompt_tokens": usage.get("prompt_tokens"),
                "completion_tokens": usage.get("completion_tokens"),
            }
        )
        mark = "PASS" if ok else "FAIL"
        print(f"[{mark}] {case['id']:22s} {latency_ms:7.1f} ms  {reason}")

    summary = {
        "model": args.model,
        "base_url": args.base_url,
        "passed": passed,
        "total": len(cases),
        "accuracy_pct": round((passed / len(cases)) * 100, 1),
        "results": results,
    }
    print(f"\nScore: {passed}/{len(cases)} ({summary['accuracy_pct']}%)")

    if args.out:
        Path(args.out).write_text(json.dumps(summary, indent=2), encoding="utf-8")
        print(f"Saved report: {args.out}")

    return 0 if passed == len(cases) else 1


if __name__ == "__main__":
    raise SystemExit(main())
