import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { bgPolishInputShape, isBgPolishConfigured, polishBulgarian } from "./bg-polish.js";
import { loadCorpus, type PlintaCorpus } from "./data.js";
import { runGate } from "./gate.js";
import { calculateHardwareFit, hardwareFitInputShape } from "./hardware-fit.js";
import { llmEvalInputShape, runLlmEval } from "./llm-eval.js";
import { llmProbeInputShape, probeLlmEndpoint } from "./llm-probe.js";
import { routePrompt } from "./router.js";
import { TermSearchIndex, searchPrompts } from "./search.js";
import { getAllowedRoots } from "./security.js";
import { verifyPage } from "./verify-page.js";

function asJsonText(payload: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(payload, null, 2) }]
  };
}

function asErrorText(err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  return {
    isError: true,
    content: [{ type: "text" as const, text: `Error: ${message}` }]
  };
}

export type PlintaModule = "verify" | "llm" | "craft" | "bg";
export const ALL_PLINTA_MODULES: readonly PlintaModule[] = ["verify", "llm", "craft", "bg"];
export const DEFAULT_PLINTA_MODULES: readonly PlintaModule[] = ["verify", "llm", "craft"];

export function parseModulesValue(raw: string): PlintaModule[] {
  const parts = raw
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  if (parts.length === 0) return [];

  const out: PlintaModule[] = [];
  for (const part of parts) {
    if (part === "all") {
      for (const m of ALL_PLINTA_MODULES) {
        if (!out.includes(m)) out.push(m);
      }
      continue;
    }
    if ((ALL_PLINTA_MODULES as readonly string[]).includes(part)) {
      const mod = part as PlintaModule;
      if (!out.includes(mod)) out.push(mod);
      continue;
    }
    throw new Error(
      `Unknown plinta-mcp module "${part}". Valid modules: ${ALL_PLINTA_MODULES.join(", ")}, all.`
    );
  }
  return out;
}

export function parseModulesFromArgv(argv: readonly string[]): PlintaModule[] | undefined {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg.startsWith("--modules=")) {
      return parseModulesValue(arg.slice("--modules=".length));
    }
    if (arg === "--modules" && i + 1 < argv.length) {
      return parseModulesValue(argv[i + 1]!);
    }
  }
  return undefined;
}

export function resolveActiveModules(
  explicit?: readonly PlintaModule[],
  envValue = process.env.PLINTA_MODULES,
  bgConfigured = false
): PlintaModule[] {
  if (explicit && explicit.length > 0) {
    return [...new Set(explicit)];
  }
  const fromEnv = envValue ? parseModulesValue(envValue) : [];
  if (fromEnv.length > 0) {
    return fromEnv;
  }
  const defaults: PlintaModule[] = [...DEFAULT_PLINTA_MODULES];
  if (bgConfigured) {
    defaults.push("bg");
  }
  return defaults;
}

export interface ServerOptions {
  corpus?: PlintaCorpus;
  allowedRoots?: string[];
  modules?: PlintaModule[];
}

/**
 * Factory creating a fully wired Plinta MCP Server (tools + resources).
 * Kept side-effect-free so unit and integration tests can spin up fresh instances easily.
 */
export function createPlintaServer(options: ServerOptions = {}): McpServer {
  const corpus = options.corpus ?? loadCorpus();
  const searchIndex = new TermSearchIndex(corpus.terms);
  const bgConfigured = isBgPolishConfigured();
  const activeModules = resolveActiveModules(options.modules, process.env.PLINTA_MODULES, bgConfigured);
  const hasModule = (mod: PlintaModule) => activeModules.includes(mod);

  const server = new McpServer({
    name: "plinta-mcp",
    version: "1.1.0"
  });

  // ── Craft module: routing, playbooks, bilingual BM25 search, prompts, budget ─
  if (hasModule("craft")) {
    server.tool(
      "plinta_route",
      "Deterministically routes a task prompt (EN or BG) to only the 1-3 relevant Plinta engineering/design playbooks, detects workspace stack (within PLINTA_ALLOWED_DIRS), and reports measured context-token savings.",
      {
        prompt: z.string().min(2).max(2000).describe("User task or engineering request in English or Bulgarian."),
        workspaceDir: z.string().optional().describe("Optional workspace directory inside PLINTA_ALLOWED_DIRS to detect stack."),
        maxPlaybooks: z.number().int().min(1).max(5).default(3).describe("Maximum playbooks to select."),
        includeContent: z.boolean().default(false).describe("Include full Markdown playbook text in response.")
      },
      async ({ prompt, workspaceDir, maxPlaybooks, includeContent }) => {
        try {
          const result = routePrompt(corpus, prompt, {
            workspaceDir,
            maxPlaybooks,
            includeContent,
            allowedRoots: options.allowedRoots
          });
          return asJsonText(result);
        } catch (err) {
          return asErrorText(err);
        }
      }
    );

    server.tool(
      "plinta_get_playbook",
      "Returns the full Markdown content (or metadata) of one Plinta playbook (IDs '01' through '13'). Use after plinta_route to keep context small.",
      {
        id: z.string().regex(/^(0[1-9]|1[0-3])$/).describe("Two-digit playbook ID: '01' to '13'."),
        maxChars: z.number().int().min(500).max(20000).default(12000).describe("Optional truncation cap for small context windows.")
      },
      async ({ id, maxChars }) => {
        const entry = corpus.playbooks.get(id);
        if (!entry) {
          return asErrorText(`Playbook '${id}' not found. Valid IDs: 01 to 13.`);
        }
        const truncated = entry.content.length > maxChars;
        const content = truncated ? `${entry.content.slice(0, maxChars)}\n\n[...truncated]` : entry.content;
        return asJsonText({
          id: entry.meta.id,
          file: entry.meta.file,
          approxTokens: entry.meta.approxTokens,
          truncated,
          content
        });
      }
    );

    server.tool(
      "plinta_search_terms",
      "Searches all 660 bilingual (English + Bulgarian) design, UI/UX, web, backend, DevOps, AI engineering, security, and SEO/GEO terms using a local Unicode/Cyrillic-aware BM25 index.",
      {
        query: z.string().min(1).max(200).describe("Search query in English or Bulgarian (e.g. 'RAG', 'RLHF', 'кърнинг', 'OWASP', 'CLS')."),
        category: z.string().optional().describe("Optional category slug filter (e.g. 'aieng', 'backend', 'devops', 'seo', 'uiux')."),
        lang: z.enum(["en", "bg", "both"]).default("both").describe("Output language projection to save tokens."),
        limit: z.number().int().min(1).max(20).default(5).describe("Maximum number of results to return.")
      },
      async ({ query, category, lang, limit }) => {
        const hits = searchIndex.search({ query, category, lang, limit });
        return asJsonText({
          query,
          lang,
          count: hits.length,
          availableCategories: hits.length === 0 ? corpus.categories.map((c) => c.cat) : undefined,
          results: hits
        });
      }
    );

    server.tool(
      "plinta_get_prompt",
      "Fetches one of the 30 curated Plinta engineering/design AI prompt blueprints by exact ID (e.g. 'p01') or keyword search.",
      {
        id: z.string().optional().describe("Exact blueprint ID such as 'p01'."),
        query: z.string().optional().describe("Keyword query to search blueprints in EN or BG."),
        category: z.string().optional().describe("Optional category filter (e.g. 'build', 'craft')."),
        limit: z.number().int().min(1).max(10).default(3)
      },
      async ({ id, query, category, limit }) => {
        if (id) {
          const found = corpus.prompts.find((p) => p.id.toLowerCase() === id.trim().toLowerCase());
          if (!found) return asErrorText(`Prompt blueprint '${id}' not found.`);
          return asJsonText(found);
        }
        const hits = searchPrompts(corpus.prompts, query ?? "", category, limit);
        return asJsonText({
          count: hits.length,
          results: hits.map((p) => ({
            id: p.id,
            cat: p.cat,
            titleEn: p.titleEn,
            titleBg: p.titleBg,
            whyEn: p.whyEn,
            prompt: p.prompt
          }))
        });
      }
    );

    server.tool(
      "plinta_budget_report",
      "Compares the approximate token cost of injecting all Plinta playbooks blindly versus routing a specific prompt with plinta_route.",
      {
        prompt: z.string().min(2).max(2000).describe("Task prompt to evaluate token budget for."),
        maxPlaybooks: z.number().int().min(1).max(5).default(3)
      },
      async ({ prompt, maxPlaybooks }) => {
        const routed = routePrompt(corpus, prompt, { maxPlaybooks, includeContent: false });
        return asJsonText({
          strategy: "progressive-disclosure",
          selectedIds: routed.playbooksToLoad.map((p) => p.id),
          selectedPlaybooks: routed.playbooksToLoad.map((p) => ({ id: p.id, name: p.name, approxTokens: p.approxTokens })),
          ...routed.budget,
          note: "Estimated using chars/4 heuristic; exact counts vary slightly by tokenizer."
        });
      }
    );
  }

  // ── Verify module: static craft/anti-slop/security gate + live browser QA ───
  if (hasModule("verify")) {
    server.tool(
      "plinta_gate",
      "Runs a fast, sandboxed static production, anti-slop, and security gate (HTML semantics/viewport/anti-FOUC/alt, CSS brace balance/transition:all/100vw/reduced-motion, anti-slop heuristics, JS syntax via shell:false, and secret-key leak detection with redacted output) on a directory inside PLINTA_ALLOWED_DIRS.",
      {
        targetDir: z.string().min(1).describe("Directory path inside PLINTA_ALLOWED_DIRS to scan."),
        maxFiles: z.number().int().min(1).max(1000).default(300),
        includeSlop: z.boolean().default(true).describe("Include deterministic anti-slop heuristic checks (WARN).")
      },
      async ({ targetDir, maxFiles, includeSlop }) => {
        try {
          const report = runGate(targetDir, { maxFiles, includeSlop, allowedRoots: options.allowedRoots });
          return asJsonText(report);
        } catch (err) {
          return asErrorText(err);
        }
      }
    );

    server.tool(
      "plinta_verify_page",
      "Renders a live HTTP/HTTPS page in headless Chromium (Playwright + axe-core) across desktop and mobile viewports, measuring console/page errors, failed requests, horizontal overflow, broken images, missing alt, CLS, accessibility violations, and optional screenshots (SSRF-guarded; screenshotDir sandboxed to PLINTA_ALLOWED_DIRS).",
      {
        url: z.string().url().describe("HTTP or HTTPS URL to verify (localhost/127.0.0.1 permitted for local previews)."),
        viewports: z
          .array(
            z.object({
              name: z.string().min(1).max(40),
              width: z.number().int().min(200).max(3840),
              height: z.number().int().min(200).max(2160)
            })
          )
          .min(1)
          .max(8)
          .optional()
          .describe("Optional viewports (defaults to desktop 1440x900 and mobile 390x844)."),
        screenshotDir: z
          .string()
          .min(1)
          .optional()
          .describe("Optional directory inside PLINTA_ALLOWED_DIRS to save full-page PNG screenshots."),
        runAxe: z.boolean().default(true).describe("Run axe-core accessibility audit when available."),
        timeoutMs: z.number().int().min(1000).max(60000).default(15000).describe("Navigation timeout per viewport in ms.")
      },
      async ({ url, viewports, screenshotDir, runAxe, timeoutMs }) => {
        try {
          const report = await verifyPage({
            url,
            viewports,
            screenshotDir,
            runAxe,
            timeoutMs,
            allowedRoots: options.allowedRoots
          });
          return asJsonText(report);
        } catch (err) {
          return asErrorText(err);
        }
      }
    );
  }

  // ── Local LLM module: hardware fit, live endpoint probe, tool-call eval ─────
  if (hasModule("llm")) {
    server.tool(
      "plinta_hardware_fit",
      "Calculates GPU VRAM, system RAM, KV-cache memory, fit mode (full VRAM vs hybrid offload vs --lazy-mode on), qualitative speed tier, and ready-to-paste llama-server flags for local dense or MoE GGUF models (built-in presets + custom specs).",
      hardwareFitInputShape,
      async (args) => {
        try {
          return asJsonText(calculateHardwareFit(args));
        } catch (err) {
          return asErrorText(err);
        }
      }
    );

    server.tool(
      "plinta_llm_probe",
      "Probes an OpenAI-compatible local or remote LLM endpoint (/health, /models, chat latency/TTFT/tokens-per-second, and tool-calling JSON schema reliability). SSRF-guarded; reads API keys strictly by env var name.",
      llmProbeInputShape,
      async (args) => {
        try {
          return asJsonText(await probeLlmEndpoint(args));
        } catch (err) {
          return asErrorText(err);
        }
      }
    );

    server.tool(
      "plinta_llm_eval",
      "Runs the Plinta tool-selection evaluation suite (or a sandboxed custom cases JSON inside PLINTA_ALLOWED_DIRS) against an OpenAI-compatible LLM endpoint, or validates case schemas offline with dryRun: true.",
      llmEvalInputShape,
      async (args) => {
        try {
          return asJsonText(await runLlmEval(args, { allowedRoots: options.allowedRoots }));
        } catch (err) {
          return asErrorText(err);
        }
      }
    );
  }

  // ── Optional BgGPT 4 Bulgarian copy polish module ───────────────────────────
  if (hasModule("bg")) {
    server.tool(
      "plinta_bg_polish",
      "Polishes Bulgarian UI, editorial, business, or casual copy via INSAIT BgGPT 4 (hosted API or local llama-server) while programmatically verifying that placeholders, HTML tags, URLs, and inline code survive intact.",
      bgPolishInputShape,
      async (args) => {
        try {
          const result = await polishBulgarian(args);
          return {
            isError: !result.ok,
            content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }]
          };
        } catch (err) {
          return asErrorText(err);
        }
      }
    );
  }

  // ── Always-on: Corpus, modules & sandbox health doctor ──────────────────────
  server.tool(
    "plinta_doctor",
    "Reports Plinta MCP server health, active modules, BgGPT status, loaded corpus counts, SHA-256 snapshot metadata, Node runtime version, and active sandbox roots.",
    {},
    async () => {
      const roots = options.allowedRoots ?? getAllowedRoots();
      return asJsonText({
        status: "ok",
        node: process.version,
        activeModules,
        bgPolishConfigured: bgConfigured,
        sourceRepo: corpus.manifest.sourceRepo,
        sourceCommit: corpus.manifest.sourceCommit,
        syncedAt: corpus.manifest.syncedAt,
        counts: {
          terms: corpus.terms.length,
          prompts: corpus.prompts.length,
          playbooks: corpus.playbooks.size,
          categories: corpus.categories.length
        },
        totalPlaybookTokensApprox: corpus.manifest.totalPlaybookTokensApprox,
        allowedRoots: roots
      });
    }
  );

  // ── MCP Resources ───────────────────────────────────────────────────────────
  server.resource("plinta-stats", "plinta://stats", async (uri) => ({
    contents: [
      {
        uri: uri.href,
        mimeType: "application/json",
        text: JSON.stringify(
          {
            sourceRepo: corpus.manifest.sourceRepo,
            sourceCommit: corpus.manifest.sourceCommit,
            termCount: corpus.terms.length,
            promptCount: corpus.prompts.length,
            playbookCount: corpus.playbooks.size,
            totalPlaybookTokensApprox: corpus.manifest.totalPlaybookTokensApprox,
            categories: corpus.categories
          },
          null,
          2
        )
      }
    ]
  }));

  server.resource("plinta-playbooks-index", "plinta://playbooks", async (uri) => ({
    contents: [
      {
        uri: uri.href,
        mimeType: "application/json",
        text: JSON.stringify(corpus.manifest.playbooks, null, 2)
      }
    ]
  }));

  server.resource(
    "plinta-playbook",
    new ResourceTemplate("plinta://playbooks/{id}", { list: undefined }),
    async (uri, { id }) => {
      const key = Array.isArray(id) ? id[0] : id;
      const entry = key ? corpus.playbooks.get(key) : undefined;
      if (!entry) {
        throw new Error(`Playbook '${String(key)}' not found.`);
      }
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "text/markdown",
            text: entry.content
          }
        ]
      };
    }
  );

  return server;
}
