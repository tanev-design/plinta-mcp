# plinta-mcp

A modular **Ground-Truth Workbench MCP server** in TypeScript (`@modelcontextprotocol/sdk` + `zod`) built on top of [Plinta](https://github.com/tanev-design/plinta) for AI coding agents (**Hermes Agent**, **OpenClaw**, **Claude Code**, **Codex**, and **Antigravity**).

Instead of guessing whether generated UI actually works or dumping **~14,551 tokens** of static instructions into every prompt, `plinta-mcp` gives agents four modular, sandboxed capabilities over stdio:

1. **Live Browser & Static Craft Verification (`verify`)** — headless Chromium (`Playwright` + `axe-core`) multi-viewport audits plus static HTML/CSS/JS, anti-slop, and redacted secret-leak gating.
2. **Local LLM Reality Check (`llm`)** — dense & MoE GGUF VRAM/RAM/KV-cache hardware-fit math with `llama-server` flags, live OpenAI-compatible endpoint probing (TTFT, tok/s, JSON tool-call reliability), and a runnable tool-selection eval harness.
3. **Progressive-Disclosure Craft Corpus (`craft`)** — deterministic zero-LLM routing across **13** playbooks (including Playbook `13`: Motion-First Editorial & Anti-Slop Web Craft), Unicode/Cyrillic BM25 search over **660** EN/BG terms, and **30** prompt blueprints.
4. **Optional Bulgarian Copy Polish (`bg`)** — INSAIT BgGPT 4 (hosted API or local `llama-server`) with programmatic verification that placeholders, HTML tags, URLs, and inline code survive intact.

---

## Honest Frontier vs. Local Positioning

Frontier cloud models (Claude, Gemini, GPT) still lead on complex multi-file architecture and subtle aesthetic judgment. Local quantized models (`Qwen 4 35B-A3B`, `BgGPT 4 27B`, `Qwen 2.5 Coder 14B`) win on privacy, zero marginal token cost, and offline iteration — **if** you keep tool schemas tight and verify outputs with deterministic checks.

`plinta-mcp` is built for both workflows:
- **With frontier models:** replaces self-reported "looks great" UI claims with real Chromium DOM/layout/overflow/`axe-core` evidence and static anti-slop checks.
- **With local models:** cuts static prompt overhead by ~75–92% via deterministic routing, limits active tool schemas via `--modules`, and verifies local endpoint speed and tool-calling reliability before trusting an agent loop.

---

## Modular Architecture & Zero Schema Bloat

Select which modules to register via CLI `--modules=...` or environment variable `PLINTA_MODULES` (comma-separated: `verify`, `llm`, `craft`, `bg`, or `all`):

- **Default (when unset):** `verify,llm,craft` (11 tools total including always-on `plinta_doctor`).
- **Auto-enabled `bg`:** `"bg"` is automatically added to the default set **only** when `BGGPT_API_KEY` or `BGGPT_BASE_URL` is configured in the environment.
- **Strict explicit scoping:** passing `--modules=verify` loads **only 3 tools** (`plinta_doctor`, `plinta_gate`, `plinta_verify_page`), even if BgGPT env vars are set.

| Module | Tool | Purpose |
| :--- | :--- | :--- |
| *always* | `plinta_doctor` | Server health, active modules, BgGPT status, corpus counts, SHA-256 snapshot metadata, Node version, sandbox roots |
| `verify` | `plinta_gate` | Sandboxed static check: HTML viewport/alt/anti-FOUC, CSS braces/`transition:all`/`100vw`/reduced-motion, `slop-*` anti-slop heuristics, JS syntax (`shell: false`), redacted secret scan |
| `verify` | `plinta_verify_page` | Live Playwright + `axe-core` multi-viewport audit (`1440x900` + `390x844` default): console/page errors, failed requests, horizontal overflow, broken images, missing alt, CLS, accessibility violations, optional screenshots |
| `llm` | `plinta_hardware_fit` | Dense & MoE GGUF VRAM/RAM/KV-cache fit calculator (`qwen4-35b-a3b-4bit/2bit`, `bggpt-4-q3.8-27b-q4`, `llama-3.3-70b-q4`, `qwen2.5-coder-14b-q4`, `gemma-3-12b-q4`, or custom) with ready-to-paste `llama-server` flags |
| `llm` | `plinta_llm_probe` | Probes `/health`, `/models`, TTFT, tok/s, and OpenAI-format JSON `tool_calls` reliability on any local or remote OpenAI-compatible server |
| `llm` | `plinta_llm_eval` | Runs the 10-case EN/BG tool-selection eval suite (or sandboxed custom cases JSON) live or offline (`dryRun: true`) |
| `craft` | `plinta_route` | Deterministically routes an EN/BG prompt to 1–3 of 13 playbooks, detects workspace stack (sandboxed), reports token savings |
| `craft` | `plinta_get_playbook` | Loads one playbook (`01`–`13`) with optional `maxChars` cap |
| `craft` | `plinta_search_terms` | Unicode/Cyrillic-aware weighted BM25 search across **660** EN/BG terms with `category`, `lang`, and `limit` |
| `craft` | `plinta_get_prompt` | Retrieves one of **30** curated prompt blueprints by ID (`p01`–`p30`) or keyword query |
| `craft` | `plinta_budget_report` | Compares injecting all 13 playbooks blindly vs. routing a specific prompt |
| `bg` | `plinta_bg_polish` | Polishes Bulgarian copy (`ui`/`editorial`/`business`/`casual`, `Вие`/`ти`) via INSAIT BgGPT 4 and verifies every `{placeholder}`, `{{mustache}}`, `%s`, HTML tag, URL, and inline code token survived |

**MCP Resources (zero tool-schema overhead):** `plinta://stats`, `plinta://playbooks`, `plinta://playbooks/{id}`.

---

## Quick Start

```bash
npm install
npm run typecheck
npm run build
npm test          # 50 unit + security + live Playwright/axe + stdio MCP tests
npm run eval:dry  # validate 10 EN/BG tool-selection eval cases offline
```

### Run With Module Filtering

```bash
# Default modules (verify, llm, craft — plus bg only if BGGPT_* env is set)
node dist/index.js

# Minimal QA-only footprint (3 tools: plinta_doctor, plinta_gate, plinta_verify_page)
node dist/index.js --modules=verify

# Or via environment variable
PLINTA_MODULES=verify,llm node dist/index.js
```

### Sync Fresh Data from a `plinta` Checkout

Runs inside an isolated Node `vm` context (no browser globals, no filesystem access inside evaluated JS):

```bash
node scripts/sync-from-craft-atlas.mjs /path/to/plinta
```

---

## Optional Setup: Playwright & INSAIT BgGPT 4

### Live Browser Verification (`plinta_verify_page`)

`plinta_verify_page` dynamically resolves `playwright` and `axe-core` from local `node_modules`, `PLINTA_PLAYWRIGHT_PATH`, or `~/.cache/jury/node_modules`. If Playwright is not installed on a machine, all other tools keep working and `plinta_verify_page` returns an actionable setup error.

### Bulgarian Copy Polish (`plinta_bg_polish`)

The `bg` module stays disabled by default until you configure either a hosted INSAIT BgGPT 4 API key or a local OpenAI-compatible `llama-server` endpoint (never commit `.env` or API keys):

```bash
# Option A: Hosted INSAIT BgGPT 4 API
export BGGPT_API_KEY="your_bggpt_api_key"
export BGGPT_BASE_URL="https://api.bggpt.ai/v1"
export BGGPT_MODEL="BgGPT-4"

# Option B: Local llama-server running BgGPT 4 GGUF (no key required)
export BGGPT_BASE_URL="http://127.0.0.1:8082/v1"
export BGGPT_MODEL="bggpt-4-27b"
```

---

## Security & Sandbox Guarantees

- **Filesystem sandbox:** `plinta_gate`, `plinta_route` workspace detection, `plinta_verify_page` (`screenshotDir`), and custom `plinta_llm_eval` (`casesPath`) enforce `PLINTA_ALLOWED_DIRS` via canonical `realpathSync()` checks, blocking `../` traversal and symlink escapes. Defaults strictly to `process.cwd()` when unset.
- **No shell injection & redacted secrets:** `plinta_gate` executes `node --check` with `shell: false`, caps scanned files/sizes, and redacts matched secret values so credentials are never echoed back into model context.
- **SSRF & redirect protection:** `plinta_verify_page` and `plinta_llm_probe` allow only `http:`/`https:`, block `file:`, `javascript:`, `data:`, link-local/cloud metadata ranges (`169.254.0.0/16`, `0.0.0.0/8`, `fe80::/10`, `::`, IPv6-mapped IPv4, metadata hostnames), and block `3xx` redirects to forbidden targets while explicitly allowing `127.0.0.1` / `localhost` for local dev previews and local LLM servers.
- **Zero raw API keys in tool arguments:** `plinta_llm_probe` and `plinta_llm_eval` accept `apiKeyEnv` (the *name* of an environment variable), never raw secrets.

---

## Agent Configuration

- **Hermes Agent:** [`deploy/hermes-config.snippet.yaml`](deploy/hermes-config.snippet.yaml)
- **OpenClaw / Claude Code / Codex:** [`examples/openclaw.mcp.json`](examples/openclaw.mcp.json)
- **Linux `systemd` + `journalctl` guide:** [`deploy/plinta-mcp.systemd.md`](deploy/plinta-mcp.systemd.md)

---

## Measured Tests & Benchmarks

### Automated Verification Suite (`npm test`)

- **50 / 50 tests passing across 7 suites** (`vitest run`):
  - `tests/gate.test.ts` (10) — static HTML/CSS/JS checks, `slop-*` anti-slop rules & opt-outs, traversal/symlink blocking, secret redaction
  - `tests/verify-page.test.ts` (7) — real headless Chromium + `axe-core` clean/broken page audits, desktop + mobile screenshots, `169.254.169.254` SSRF & `302` redirect blocking
  - `tests/llm.test.ts` (12) — dense & MoE VRAM/KV-cache hardware-fit math, live mock OpenAI-compatible probe + eval, SSRF guards
  - `tests/bg-polish.test.ts` (7) — placeholder/HTML/URL/code preservation verification, dropped-token detection, unconfigured guidance, mock BgGPT call
  - `tests/router.test.ts` (5) — EN/BG playbook routing, workspace stack detection, token savings
  - `tests/search.test.ts` (6) — Unicode/Cyrillic BM25 search & language projection
  - `tests/mcp-stdio.test.ts` (3) — real stdio JSON-RPC handshakes (default 11 tools + live `plinta_verify_page` + Playbook 13 routing, strict `--modules=verify` 3-tool mode, and `BGGPT_BASE_URL` auto-enable)

### 10-Case Tool-Selection Eval (Measured on Local `Qwen 4 35B-A3B`)

Run via `evals/run_eval.py` against local `llama-server` (`http://127.0.0.1:8081/v1`, AMD RX 7700 XT 12 GB Vulkan, 64K context). Full report saved in [`evals/qwen4-eval-report.json`](evals/qwen4-eval-report.json).

- **Score:** **10 / 10 (100.0%)** across English & Bulgarian Cyrillic prompts.
- **Latency:** `1.53 s` min · **`3.83 s` average** · `6.52 s` max (avg `~726` prompt tokens, `~70` completion tokens).
- **Context savings:** full 13-playbook corpus = **`14,551` approx tokens** (synced from `tanev-design/plinta@8926e68`); routed subset = `1–3` playbooks (~75–92% reduction).

### Local `llama.cpp` Vulkan Hardware Tuning

Companion runs on **AMD RX 7700 XT (12 GB VRAM) + Ryzen 7 5700X3D + 32 GB RAM + Samsung 980 PRO NVMe** (`Qwen 4 35B-A3B Cloudroom`, 64K context) showed `--load-mode none --lazy-mode on` lifting prompt prefill throughput from **~378 tok/s to ~950 tok/s** while cutting `llama-server` host RAM from **~12.7 GB to ~4.8 GB**.

```bash
python evals/run_eval.py \
  --base-url http://127.0.0.1:8081/v1 \
  --model qwen4-35b-a3b \
  --out evals/latest-report.json
```

---

## License

MIT — Copyright (c) 2026 Stoyan Tanev (`tanev-design`). Source knowledge corpus synced from [tanev-design/plinta](https://github.com/tanev-design/plinta).
