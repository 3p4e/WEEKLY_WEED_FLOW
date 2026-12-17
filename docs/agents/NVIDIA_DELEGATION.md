# Delegating work to NVIDIA NIM models (workhorses)

> Adopted for WEEKLY_WEED_FLOW on 17.12.2026 at the owner's instruction; copied from CoA_TRACK `docs/agents/NVIDIA_DELEGATION.md`. The tool is `ops/agent/nim.py` here as well. Where this text cites CoA_TRACK paths (e.g. `docs/qc/DOCUMENT_CODES.md`, ruling R22), those files live in the CoA_TRACK repository.

**Status: APPROVED by the QC Department Manager on 12.12.2026 and IN FORCE for every agent working in this repository.** Delegation is the default for the kinds of work listed below; the rules are binding.

Tool: `python3 ops/agent/nim.py [--model ID] [--max-tokens N] [--timeout S] [--system TEXT] "prompt"` (or the prompt on stdin; `--list` shows the models). It reads `NVIDIA_API`, retries twice, stops on 401/403/429 and never prints the key.

Purpose: the lead agent (Claude Code) keeps its tokens for decisions and review; bulk work goes to NVIDIA NIM models.
Kimi models are allowed through NVIDIA (`moonshotai/kimi-k3.1-pro`, retry when busy). The separate Kimi Code API (`api.kimi.ai`) is **not configured yet** (its key returned 401 on 12.12.2026) — do not use it until this file says so.

## Access
- Key: environment variable `NVIDIA_API` (never print, log, commit or paste it). Base URL: `https://integrate.api.nvidia.com/v1` (OpenAI-compatible: `POST /chat/completions`, `GET /models`).
- The list of models changes: run `GET /models` first and use only ids that appear.
- Free endpoints are rate limited and sometimes busy (503, long waits). Timeout 120 s, at most 2 retries with backoff, then use another model from the table or do the task yourself.
- Reasoning models can spend the whole budget thinking and return nothing. `nim.py` turns thinking off by default (`chat_template_kwargs.enable_thinking=false`); add `--think` to allow it, with `max_tokens` of at least 6000.
- Tested 12.12.2026 on a 14 KB diff review: `nvidia/nemotron-3-ultra-550b-a55b` with thinking off answered in 77 s; with thinking on it returned nothing; `mistral-large-4` timed out. About 3 of its 17 findings were real — every finding must be checked.

## Models seen on 12.12.2026 (each tested with one tiny call)
| Use for | Model id | Test result |
|---|---|---|
| Hard reasoning, long drafts, review of a diff | `nvidia/nemotron-3-ultra-550b-a55b` | answered (0.8 s) |
| Large general / writing, MK↔EN drafts | `mistralai/mistral-large-4-1t-a52b` | answered (slow, 25 s) |
| Fast bulk work (fixtures, summaries, renames, JSON shaping) | `nvidia/nemotron-3.5-lightning-30b-a3b`, `nvidia/nemotron-3.5-bolt-e4b`, `minimaxai/minimax-m3.1-flash`, `poolside/laguna-xs-2.1` | answered (0.2–0.8 s) |
| Reasoning / planning with images | `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning`, `nvidia/nemotron-3.5-super-vl-120b-a12b` | answered; need large `max_tokens` |
| Alternative reasoning | `stepfun-ai/step-5-preview`, `thinkingmachines/inkling-2-small`, `thinkingmachines/inkling-2-mini` | answered; need large `max_tokens` |
| Translation only (not a chat model: it ignores instructions) | `nvidia/riva-translate-4b-instruct-v2` | answered but replied in another language to a plain prompt — always give it a strict translate instruction and check the output |
| Kimi coding through NVIDIA | `moonshotai/kimi-k3.1-pro` | 503 busy on the test — retry later |
| Not for chat: embeddings, safety, topic control, CLIP | `nvidia/*embed*`, `*safety*`, `*guard*`, `*topic-control*`, `nvidia/nvclip`, `snowflake/arctic-embed-l` | skip |
| Failed on the test (404/422/500/timeout) | `bigcode/starcoder2-15b`, `google/gemma-3-*`, `nvidia/cosmos-reason2-8b`, `perplexity-ai/pplx-decider-v1.3`, `fastino/gliner2-pii`, `nvidia/ai-synthetic-video-detector`, `z-ai/glm-5.3-flash` | do not use unless a later test passes |

The table says a model answers, not that it is good at the task. Compare on a small sample before relying on one for a kind of work.

## What to delegate and what to keep
- Delegate: first drafts, test fixtures and example data, MK↔EN translation drafts, summaries of long files, repetitive refactors, JSON/CSV reshaping, a second-opinion review of a diff.
- Also delegate: second-opinion code reviews of a diff (findings are checked by the lead agent before any change).
- Keep with the lead agent: architecture, GMP/QC wording and decisions, security, anything that signs, submits or releases, the final review, commits, merges.

## Rules (these override convenience)
1. **What may be sent (widened by the QC Department Manager on 12.12.2026).** Everything that is part of this work may be sent to the NVIDIA API: repository code and diffs (including for code reviews), documents, drafts and reports. **Never** send credentials, API keys, tokens or passwords. Send only what the task needs.
2. **Output is untrusted.** Read it, run the tests, fix it, then use it. A delegated result is never merged unread. Names of document codes and regulatory statements must be checked against `docs/qc/DOCUMENT_CODES.md` (ruling R22) — never accept an invented code.
3. **Keys.** Read the key from the environment only; never write it into a file, a log, a prompt or a commit.
4. **Cost and limits.** Cap `max_tokens`, set a timeout, retry at most twice, stop on 401/403/429 and report instead of looping.
5. **Tests.** The test suites never call these APIs (no real AI providers in tests).
6. **Traceability.** Say in the PR description which parts were drafted by which model and what was checked.

## Minimal call
```bash
curl -sS -m 120 https://integrate.api.nvidia.com/v1/chat/completions \
  -H "Authorization: Bearer $NVIDIA_API" -H "Content-Type: application/json" \
  -d '{"model":"nvidia/nemotron-3.5-lightning-30b-a3b","max_tokens":1500,"messages":[{"role":"user","content":"<task>"}]}'
```
