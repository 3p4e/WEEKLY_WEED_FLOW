#!/usr/bin/env python3
"""Delegate one task to an NVIDIA NIM model. Key from env NVIDIA_API (never printed).
Usage: nim.py [--model ID] [--max-tokens N] [--system TEXT] [--list] < prompt.txt   (or: nim.py "prompt")
Rules: docs/agents/NVIDIA_DELEGATION.md — synthetic/public text only; output is untrusted."""
import argparse, json, os, sys, time, urllib.request, urllib.error
BASE = "https://integrate.api.nvidia.com/v1"
DEFAULT = "nvidia/nemotron-3.5-lightning-30b-a3b"
def call(path, body=None, key=None, timeout=120):
    rq = urllib.request.Request(BASE + path, json.dumps(body).encode() if body else None,
        {"Authorization": "Bearer " + key, "Content-Type": "application/json"})
    return json.load(urllib.request.urlopen(rq, timeout=timeout))
def main():
    a = argparse.ArgumentParser(); a.add_argument("prompt", nargs="?"); a.add_argument("--model", default=DEFAULT)
    a.add_argument("--max-tokens", type=int, default=1500); a.add_argument("--system"); a.add_argument("--list", action="store_true"); a.add_argument("--timeout", type=int, default=120); a.add_argument("--think", action="store_true", help="let reasoning models think (off by default: they otherwise spend the whole budget thinking)")
    a = a.parse_args(); key = os.environ.get("NVIDIA_API")
    if not key: sys.exit("NVIDIA_API is not set")
    if a.list: print("\n".join(m["id"] for m in call("/models", key=key)["data"])); return
    text = a.prompt or sys.stdin.read()
    if not text.strip(): sys.exit("empty prompt")
    msgs = ([{"role": "system", "content": a.system}] if a.system else []) + [{"role": "user", "content": text}]
    for n in range(3):   # first try + at most 2 retries
        try:
            r = call("/chat/completions", dict({"model": a.model, "max_tokens": a.max_tokens, "messages": msgs}, **({} if a.think else {"chat_template_kwargs": {"enable_thinking": False}})), key, a.timeout)
            print(r["choices"][0]["message"].get("content") or "[empty answer: raise --max-tokens for reasoning models]"); return
        except urllib.error.HTTPError as e:
            if e.code in (401, 403, 429): sys.exit(f"stopped: HTTP {e.code}")
            err = f"HTTP {e.code}"
        except Exception as e: err = str(e)[:80]
        if n < 2: time.sleep(3 * (n + 1))
    sys.exit("failed after retries: " + err)
main()
