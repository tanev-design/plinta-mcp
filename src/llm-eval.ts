import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { fetchWithTimeout, normalizeBaseUrl, resolveApiKeyFromEnv } from "./llm-probe.js";
import { isSafeChildFile, resolveAllowedDir } from "./security.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface OpenAiToolSchema {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export const CORE_EVAL_TOOL_SCHEMAS: OpenAiToolSchema[] = [
  {
    type: "function",
    function: {
      name: "plinta_route",
      description: "Route a task prompt (EN or BG) to only the 1-3 relevant Plinta playbooks.",
      parameters: {
        type: "object",
        properties: {
          prompt: { type: "string" },
          workspaceDir: { type: "string" },
          maxPlaybooks: { type: "integer" }
        },
        required: ["prompt"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "plinta_get_playbook",
      description: "Fetch the full Markdown content of one Plinta playbook by two-digit ID ('01'..'13').",
      parameters: {
        type: "object",
        properties: { id: { type: "string" } },
        required: ["id"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "plinta_search_terms",
      description: "Search the 660 bilingual EN/BG craft, UI/UX, backend, DevOps, AI, and SEO lexicon.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string" },
          category: { type: "string" },
          lang: { type: "string", enum: ["en", "bg", "both"] },
          limit: { type: "integer" }
        },
        required: ["query"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "plinta_get_prompt",
      description: "Fetch a curated Plinta AI prompt blueprint by ID (e.g. 'p03') or keyword query.",
      parameters: {
        type: "object",
        properties: { id: { type: "string" }, query: { type: "string" } }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "plinta_gate",
      description: "Run the sandboxed static craft, syntax, anti-FOUC, and secret-leak gate on a directory.",
      parameters: {
        type: "object",
        properties: { targetDir: { type: "string" } },
        required: ["targetDir"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "plinta_budget_report",
      description: "Compare token cost of loading all playbooks vs routing a specific prompt.",
      parameters: {
        type: "object",
        properties: { prompt: { type: "string" } },
        required: ["prompt"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "plinta_doctor",
      description: "Check Plinta MCP server health, corpus counts, and active sandbox roots.",
      parameters: { type: "object", properties: {} }
    }
  }
];

export const EXTENDED_EVAL_TOOL_SCHEMAS: OpenAiToolSchema[] = [
  {
    type: "function",
    function: {
      name: "plinta_verify_page",
      description: "Verify a live web page in headless Chromium for console errors, overflow, broken images, CLS, and axe accessibility.",
      parameters: {
        type: "object",
        properties: { url: { type: "string" } },
        required: ["url"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "plinta_hardware_fit",
      description: "Calculate local LLM VRAM, RAM, KV-cache, and llama-server offload flags for a GPU/RAM configuration.",
      parameters: {
        type: "object",
        properties: {
          vramGb: { type: "number" },
          ramGb: { type: "number" },
          preset: { type: "string" }
        },
        required: ["vramGb", "ramGb"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "plinta_llm_probe",
      description: "Probe an OpenAI-compatible LLM endpoint for health, models, TTFT, tok/s, and tool calling.",
      parameters: {
        type: "object",
        properties: { baseUrl: { type: "string" }, model: { type: "string" } }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "plinta_llm_eval",
      description: "Run tool-selection eval cases against an OpenAI-compatible LLM endpoint.",
      parameters: {
        type: "object",
        properties: { baseUrl: { type: "string" }, model: { type: "string" }, dryRun: { type: "boolean" } }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "plinta_bg_polish",
      description: "Polish Bulgarian UI or editorial copy using BgGPT while preserving placeholders, HTML tags, and URLs.",
      parameters: {
        type: "object",
        properties: {
          text: { type: "string" },
          tone: { type: "string", enum: ["ui", "editorial", "business", "casual"] },
          register: { type: "string", enum: ["Вие", "ти"] }
        },
        required: ["text"]
      }
    }
  }
];

const evalCaseSchema = z.object({
  id: z.string().min(1),
  prompt: z.string().min(1),
  expect_tool: z.string().min(1),
  expect_arg_keys: z.array(z.string()).default([]),
  expect_arg_values: z.record(z.union([z.string(), z.number(), z.boolean()])).optional()
});

export type EvalCase = z.infer<typeof evalCaseSchema>;

export const llmEvalInputShape = {
  baseUrl: z
    .string()
    .min(1)
    .default("http://127.0.0.1:8081/v1")
    .describe("OpenAI-compatible base URL (default http://127.0.0.1:8081/v1)."),
  model: z
    .string()
    .min(1)
    .max(200)
    .default("qwen4-35b-a3b")
    .describe("Target model ID exposed by the endpoint."),
  casesPath: z
    .string()
    .min(1)
    .optional()
    .describe("Optional path to a custom JSON eval cases file inside PLINTA_ALLOWED_DIRS (defaults to bundled evals/cases.json)."),
  dryRun: z
    .boolean()
    .default(false)
    .describe("Validate eval case schemas and tool definitions without making network calls."),
  apiKeyEnv: z
    .string()
    .min(1)
    .max(100)
    .optional()
    .describe("Optional environment variable NAME holding the Bearer API key (never pass raw secrets)."),
  timeoutMs: z
    .number()
    .int()
    .min(500)
    .max(180000)
    .default(60000)
    .describe("Per-case request timeout in milliseconds (default 60000).")
};

export const llmEvalInputSchema = z.object(llmEvalInputShape);

export type LlmEvalInput = z.input<typeof llmEvalInputSchema>;

export interface EvalCaseResult {
  id: string;
  passed: boolean;
  expectTool: string;
  actualTool: string | null;
  validJsonArgs: boolean;
  missingKeys: string[];
  valueMismatches: Array<{ key: string; expected: string; actual: string | null }>;
  reason: string;
  latencyMs: number;
  promptTokens: number | null;
  completionTokens: number | null;
}

export interface EvalReport {
  dryRun: boolean;
  baseUrl: string;
  model: string;
  casesPath: string;
  passed: number;
  failed: number;
  total: number;
  accuracyPct: number;
  avgLatencyMs: number;
  totalPromptTokens: number;
  totalCompletionTokens: number;
  results: EvalCaseResult[];
}

export interface RunLlmEvalOptions {
  allowedRoots?: string[];
  env?: NodeJS.ProcessEnv;
}

const EVAL_SYSTEM_PROMPT =
  "You are an engineering agent with access to the plinta-mcp tools. Pick the single best tool call for the user request.";

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function resolveDefaultCasesPath(): string {
  const candidates = [
    path.resolve(__dirname, "..", "evals", "cases.json"),
    path.resolve(process.cwd(), "evals", "cases.json")
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error(`Could not locate bundled evals/cases.json (checked: ${candidates.join(", ")})`);
}

function resolveCasesFile(customPath: string | undefined, allowedRoots?: string[]): string {
  if (!customPath) {
    return resolveDefaultCasesPath();
  }
  const absPath = path.resolve(customPath);
  const parentDir = path.dirname(absPath);
  const safeDir = resolveAllowedDir(parentDir, allowedRoots);
  if (!fs.existsSync(absPath)) {
    throw new Error(`Eval cases file does not exist: ${customPath}`);
  }
  if (!isSafeChildFile(absPath, safeDir)) {
    throw new Error(`Access denied: eval cases file "${customPath}" escapes allowed sandbox root.`);
  }
  const stat = fs.statSync(absPath);
  if (!stat.isFile()) {
    throw new Error(`Eval cases path is not a file: ${customPath}`);
  }
  return fs.realpathSync(absPath);
}

interface RawToolCall {
  function?: {
    name?: string;
    arguments?: string | Record<string, unknown>;
  };
}

export function scoreEvalCase(
  evalCase: EvalCase,
  toolCalls: RawToolCall[]
): Omit<EvalCaseResult, "id" | "latencyMs" | "promptTokens" | "completionTokens"> {
  const first = toolCalls[0];
  if (!first?.function) {
    return {
      passed: false,
      expectTool: evalCase.expect_tool,
      actualTool: null,
      validJsonArgs: false,
      missingKeys: evalCase.expect_arg_keys,
      valueMismatches: [],
      reason: "no tool call returned"
    };
  }

  const actualTool = first.function.name ?? null;
  if (actualTool !== evalCase.expect_tool) {
    return {
      passed: false,
      expectTool: evalCase.expect_tool,
      actualTool,
      validJsonArgs: false,
      missingKeys: [],
      valueMismatches: [],
      reason: `expected ${evalCase.expect_tool}, got ${actualTool ?? "none"}`
    };
  }

  const rawArgs = first.function.arguments ?? "{}";
  let parsedArgs: Record<string, unknown>;
  try {
    const parsed: unknown = typeof rawArgs === "string" ? JSON.parse(rawArgs) : rawArgs;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {
        passed: false,
        expectTool: evalCase.expect_tool,
        actualTool,
        validJsonArgs: false,
        missingKeys: evalCase.expect_arg_keys,
        valueMismatches: [],
        reason: "tool arguments must be a JSON object"
      };
    }
    parsedArgs = parsed as Record<string, unknown>;
  } catch {
    return {
      passed: false,
      expectTool: evalCase.expect_tool,
      actualTool,
      validJsonArgs: false,
      missingKeys: evalCase.expect_arg_keys,
      valueMismatches: [],
      reason: `invalid JSON args: ${String(rawArgs).slice(0, 120)}`
    };
  }

  const missingKeys: string[] = [];
  for (const key of evalCase.expect_arg_keys) {
    const val = parsedArgs[key];
    if (val === undefined || val === null || val === "") {
      missingKeys.push(key);
    }
  }
  if (missingKeys.length > 0) {
    return {
      passed: false,
      expectTool: evalCase.expect_tool,
      actualTool,
      validJsonArgs: true,
      missingKeys,
      valueMismatches: [],
      reason: `missing required arg(s): ${missingKeys.join(", ")}`
    };
  }

  const valueMismatches: Array<{ key: string; expected: string; actual: string | null }> = [];
  if (evalCase.expect_arg_values) {
    for (const [key, expectedVal] of Object.entries(evalCase.expect_arg_values)) {
      const actualVal = parsedArgs[key];
      if (String(actualVal) !== String(expectedVal)) {
        valueMismatches.push({
          key,
          expected: String(expectedVal),
          actual: actualVal === undefined || actualVal === null ? null : String(actualVal)
        });
      }
    }
  }
  if (valueMismatches.length > 0) {
    const firstMismatch = valueMismatches[0]!;
    return {
      passed: false,
      expectTool: evalCase.expect_tool,
      actualTool,
      validJsonArgs: true,
      missingKeys: [],
      valueMismatches,
      reason: `arg '${firstMismatch.key}' expected '${firstMismatch.expected}', got '${firstMismatch.actual ?? "undefined"}'`
    };
  }

  return {
    passed: true,
    expectTool: evalCase.expect_tool,
    actualTool,
    validJsonArgs: true,
    missingKeys: [],
    valueMismatches: [],
    reason: `ok (${actualTool})`
  };
}

/**
 * Runs tool-selection eval cases against an OpenAI-compatible LLM endpoint (or validates them in dryRun mode).
 */
export async function runLlmEval(
  rawInput: LlmEvalInput = {},
  options: RunLlmEvalOptions = {}
): Promise<EvalReport> {
  const input = llmEvalInputSchema.parse(rawInput);
  const { baseUrl } = normalizeBaseUrl(input.baseUrl);
  const resolvedCasesPath = resolveCasesFile(input.casesPath, options.allowedRoots);

  const rawJson: unknown = JSON.parse(fs.readFileSync(resolvedCasesPath, "utf8"));
  const cases = z.array(evalCaseSchema).min(1).parse(rawJson);

  // Build active tool schema list: keep core 7 lean unless a custom suite targets extended tools
  const allSchemas = [...CORE_EVAL_TOOL_SCHEMAS, ...EXTENDED_EVAL_TOOL_SCHEMAS];
  const allSchemaMap = new Map(allSchemas.map((s) => [s.function.name, s]));
  const coreNames = new Set(CORE_EVAL_TOOL_SCHEMAS.map((s) => s.function.name));

  const seenIds = new Set<string>();
  const activeSchemas: OpenAiToolSchema[] = [...CORE_EVAL_TOOL_SCHEMAS];
  const includedNames = new Set(coreNames);

  for (const c of cases) {
    if (seenIds.has(c.id)) {
      throw new Error(`Duplicate eval case id "${c.id}" in ${resolvedCasesPath}`);
    }
    seenIds.add(c.id);

    const schema = allSchemaMap.get(c.expect_tool);
    if (!schema) {
      throw new Error(`Unknown expected tool "${c.expect_tool}" in eval case "${c.id}".`);
    }
    if (!includedNames.has(c.expect_tool)) {
      activeSchemas.push(schema);
      includedNames.add(c.expect_tool);
    }
  }

  if (input.dryRun) {
    const results: EvalCaseResult[] = cases.map((c) => ({
      id: c.id,
      passed: true,
      expectTool: c.expect_tool,
      actualTool: null,
      validJsonArgs: true,
      missingKeys: [],
      valueMismatches: [],
      reason: `dry-run validated (${c.expect_tool})`,
      latencyMs: 0,
      promptTokens: null,
      completionTokens: null
    }));
    return {
      dryRun: true,
      baseUrl,
      model: input.model,
      casesPath: resolvedCasesPath,
      passed: cases.length,
      failed: 0,
      total: cases.length,
      accuracyPct: 100,
      avgLatencyMs: 0,
      totalPromptTokens: 0,
      totalCompletionTokens: 0,
      results
    };
  }

  const keyInfo = resolveApiKeyFromEnv(input.apiKeyEnv, options.env ?? process.env);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json"
  };
  if (keyInfo.apiKey) {
    headers.Authorization = `Bearer ${keyInfo.apiKey}`;
  }

  const results: EvalCaseResult[] = [];
  let passed = 0;
  let totalLatencyMs = 0;
  let totalPromptTokens = 0;
  let totalCompletionTokens = 0;

  for (const evalCase of cases) {
    const t0 = performance.now();
    try {
      const res = await fetchWithTimeout(
        `${baseUrl}/chat/completions`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({
            model: input.model,
            temperature: 0,
            messages: [
              { role: "system", content: EVAL_SYSTEM_PROMPT },
              { role: "user", content: evalCase.prompt }
            ],
            tools: activeSchemas,
            tool_choice: "auto"
          })
        },
        input.timeoutMs
      );
      const latencyMs = round1(performance.now() - t0);
      totalLatencyMs += latencyMs;

      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        results.push({
          id: evalCase.id,
          passed: false,
          expectTool: evalCase.expect_tool,
          actualTool: null,
          validJsonArgs: false,
          missingKeys: evalCase.expect_arg_keys,
          valueMismatches: [],
          reason: `HTTP ${res.status}${errText ? `: ${errText.slice(0, 140)}` : ""}`,
          latencyMs,
          promptTokens: null,
          completionTokens: null
        });
        continue;
      }

      const body = (await res.json()) as {
        choices?: Array<{ message?: { tool_calls?: RawToolCall[] } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      const toolCalls = body.choices?.[0]?.message?.tool_calls ?? [];
      const scored = scoreEvalCase(evalCase, toolCalls);
      const promptTokens = typeof body.usage?.prompt_tokens === "number" ? body.usage.prompt_tokens : null;
      const completionTokens = typeof body.usage?.completion_tokens === "number" ? body.usage.completion_tokens : null;

      if (promptTokens !== null) totalPromptTokens += promptTokens;
      if (completionTokens !== null) totalCompletionTokens += completionTokens;
      if (scored.passed) passed += 1;

      results.push({
        id: evalCase.id,
        ...scored,
        latencyMs,
        promptTokens,
        completionTokens
      });
    } catch (err) {
      const latencyMs = round1(performance.now() - t0);
      totalLatencyMs += latencyMs;
      results.push({
        id: evalCase.id,
        passed: false,
        expectTool: evalCase.expect_tool,
        actualTool: null,
        validJsonArgs: false,
        missingKeys: evalCase.expect_arg_keys,
        valueMismatches: [],
        reason: `request error: ${err instanceof Error ? err.message : String(err)}`,
        latencyMs,
        promptTokens: null,
        completionTokens: null
      });
    }
  }

  const total = cases.length;
  return {
    dryRun: false,
    baseUrl,
    model: input.model,
    casesPath: resolvedCasesPath,
    passed,
    failed: total - passed,
    total,
    accuracyPct: total > 0 ? round1((passed / total) * 100) : 0,
    avgLatencyMs: total > 0 ? round1(totalLatencyMs / total) : 0,
    totalPromptTokens,
    totalCompletionTokens,
    results
  };
}
