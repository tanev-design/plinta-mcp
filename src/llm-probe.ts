import { z } from "zod";

const SAFE_ENV_VAR_NAME = /^[A-Z_][A-Z0-9_]*$/i;

const BLOCKED_METADATA_HOSTS = new Set([
  "metadata.google.internal",
  "metadata.goog",
  "metadata",
  "instance-data",
  "metadata.azure.internal",
  "metadata.aws.internal",
  "metadata.packet.net"
]);

/**
 * Parses numeric/dotted IPv4 literals (including decimal, hex, and octal forms) into 4 octets
 * so SSRF guards cannot be bypassed via alternative IPv4 encodings.
 */
function parseIpv4Octets(host: string): [number, number, number, number] | null {
  const parts = host.split(".");
  if (parts.length === 1) {
    // Single 32-bit integer (e.g., 2852039166 or 0xa9fea9fe)
    if (!/^(?:0x[0-9a-f]+|0[0-7]*|[1-9][0-9]*)$/i.test(host)) return null;
    const val = Number(host);
    if (!Number.isInteger(val) || val < 0 || val > 0xffffffff) return null;
    return [(val >>> 24) & 0xff, (val >>> 16) & 0xff, (val >>> 8) & 0xff, val & 0xff];
  }
  if (parts.length !== 4) return null;

  const octets: number[] = [];
  for (const part of parts) {
    if (!/^(?:0x[0-9a-f]+|0[0-7]*|[1-9][0-9]*)$/i.test(part)) return null;
    const num = part.startsWith("0x") || part.startsWith("0X")
      ? Number.parseInt(part, 16)
      : part.length > 1 && part.startsWith("0")
        ? Number.parseInt(part, 8)
        : Number.parseInt(part, 10);
    if (!Number.isInteger(num) || num < 0 || num > 255) return null;
    octets.push(num);
  }
  return [octets[0]!, octets[1]!, octets[2]!, octets[3]!];
}

function isBlockedIpv6(host: string): boolean {
  const lower = host.toLowerCase();
  // Unspecified address ::
  if (lower === "::" || lower === "0:0:0:0:0:0:0:0") return true;
  // Link-local IPv6 fe80::/10
  if (/^fe[89ab][0-9a-f]:/i.test(lower)) return true;
  // IPv4-mapped IPv6 (e.g. ::ffff:169.254.169.254 or ::ffff:a9fe:a9fe)
  if (lower.startsWith("::ffff:")) {
    const mapped = lower.slice("::ffff:".length);
    const v4 = parseIpv4Octets(mapped);
    if (v4 && isBlockedIpv4(v4)) return true;
    // Hex form: ::ffff:a9fe:a9fe
    if (/^a9fe:[0-9a-f]{1,4}$/i.test(mapped) || /^0+:0+$/i.test(mapped)) return true;
  }
  return false;
}

function isBlockedIpv4(octets: [number, number, number, number]): boolean {
  const [a, b] = octets;
  // 169.254.0.0/16 cloud metadata & link-local
  if (a === 169 && b === 254) return true;
  // 0.0.0.0/8 unspecified
  if (a === 0) return true;
  return false;
}

/**
 * Validates an OpenAI-compatible LLM endpoint URL against SSRF risks.
 * Allows http:/https:, 127.0.0.1/localhost/::1 (local llama-server/vLLM/Ollama), and regular hosts.
 * Blocks non-HTTP schemes, embedded URL credentials, 169.254.x.x link-local/cloud metadata, 0.0.0.0, and metadata hostnames.
 */
export function assertSafeLlmUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid URL: "${rawUrl}"`);
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`Blocked URL protocol "${parsed.protocol}": only http: and https: are allowed.`);
  }

  if (parsed.username || parsed.password) {
    throw new Error("Blocked URL containing embedded credentials; pass an environment variable name via apiKeyEnv instead.");
  }

  const rawHost = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!rawHost) {
    throw new Error(`URL is missing a hostname: "${rawUrl}"`);
  }

  if (BLOCKED_METADATA_HOSTS.has(rawHost) || rawHost.endsWith(".metadata.google.internal")) {
    throw new Error(`Blocked metadata hostname: "${rawHost}" (SSRF protection).`);
  }

  if (rawHost.includes(":")) {
    if (isBlockedIpv6(rawHost)) {
      throw new Error(`Blocked link-local or unspecified IPv6 address: "${rawHost}" (SSRF protection).`);
    }
  } else {
    const octets = parseIpv4Octets(rawHost);
    if (octets && isBlockedIpv4(octets)) {
      throw new Error(`Blocked link-local/metadata IP address: "${rawHost}" (SSRF protection).`);
    }
  }

  return parsed;
}

/**
 * Safely reads an API key from process.env using a validated env var name.
 * Rejects raw secret tokens passed directly as input and never exposes the secret value.
 */
export function resolveApiKeyFromEnv(
  apiKeyEnv?: string,
  env: NodeJS.ProcessEnv = process.env
): { apiKey?: string; envName?: string; present: boolean } {
  if (!apiKeyEnv) {
    return { present: false };
  }
  const trimmed = apiKeyEnv.trim();
  if (!SAFE_ENV_VAR_NAME.test(trimmed)) {
    throw new Error(
      `Invalid apiKeyEnv name "${trimmed.slice(0, 12)}...": pass an environment variable NAME (e.g. OPENAI_API_KEY), never a raw secret key.`
    );
  }
  const value = env[trimmed]?.trim();
  if (!value) {
    return { envName: trimmed, present: false };
  }
  return { apiKey: value, envName: trimmed, present: true };
}

export async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error(`Request timed out after ${timeoutMs}ms`)), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export function normalizeBaseUrl(rawUrl: string): { baseUrl: string; rootUrl: string } {
  const parsed = assertSafeLlmUrl(rawUrl);
  const baseUrl = parsed.toString().replace(/\/+$/, "");
  const rootUrl = baseUrl.endsWith("/v1") ? baseUrl.slice(0, -3) : parsed.origin;
  return { baseUrl, rootUrl };
}

export const llmProbeInputShape = {
  baseUrl: z
    .string()
    .min(1)
    .default("http://127.0.0.1:8081/v1")
    .describe("OpenAI-compatible base URL (default http://127.0.0.1:8081/v1)."),
  model: z
    .string()
    .min(1)
    .max(200)
    .optional()
    .describe("Optional model ID; if omitted, uses the first model reported by /models."),
  apiKeyEnv: z
    .string()
    .min(1)
    .max(100)
    .optional()
    .describe("Optional environment variable NAME holding the Bearer API key (never pass raw secrets)."),
  testToolCall: z
    .boolean()
    .default(true)
    .describe("Send a 1-tool OpenAI schema (get_status) to verify structured tool_calls support."),
  timeoutMs: z
    .number()
    .int()
    .min(500)
    .max(120000)
    .default(20000)
    .describe("Per-request timeout in milliseconds (default 20000).")
};

export const llmProbeInputSchema = z.object(llmProbeInputShape);

export type LlmProbeInput = z.input<typeof llmProbeInputSchema>;

export interface LlmProbeReport {
  ok: boolean;
  baseUrl: string;
  selectedModel: string;
  apiKeyEnv?: string;
  authHeaderSent: boolean;
  health: {
    checkedUrl: string;
    ok: boolean;
    statusCode: number | null;
    status?: string;
    error?: string;
  };
  models: {
    ok: boolean;
    statusCode: number | null;
    count: number;
    available: string[];
    error?: string;
  };
  chat: {
    ok: boolean;
    statusCode: number | null;
    streamed: boolean;
    ttftMs: number | null;
    totalMs: number | null;
    completionTokens: number | null;
    tokensPerSecond: number | null;
    sampleOutput: string;
    error?: string;
  };
  toolCall: {
    tested: boolean;
    ok: boolean;
    statusCode: number | null;
    toolName: string | null;
    matchedExpectedTool: boolean;
    argumentsValidJson: boolean;
    parsedArguments: Record<string, unknown> | null;
    latencyMs: number | null;
    error?: string;
  };
  warnings: string[];
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

const PROBE_TOOL_SCHEMA = [
  {
    type: "function",
    function: {
      name: "get_status",
      description: "Returns the health status of a named service.",
      parameters: {
        type: "object",
        properties: {
          service: { type: "string", description: "Service name to check." }
        },
        required: ["service"]
      }
    }
  }
];

interface OpenAiChatResponse {
  choices?: Array<{
    message?: {
      content?: string | null;
      reasoning_content?: string | null;
      tool_calls?: Array<{
        id?: string;
        type?: string;
        function?: {
          name?: string;
          arguments?: string | Record<string, unknown>;
        };
      }>;
    };
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
}

interface OpenAiStreamChunk {
  choices?: Array<{
    delta?: {
      content?: string | null;
      reasoning_content?: string | null;
    };
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
  };
}

/**
 * Probes an OpenAI-compatible local or remote LLM endpoint:
 * /health, /models, chat latency/TTFT/tokens-per-second, and OpenAI tool_calls JSON validity.
 */
export async function probeLlmEndpoint(
  rawInput: LlmProbeInput = {},
  env: NodeJS.ProcessEnv = process.env
): Promise<LlmProbeReport> {
  const input = llmProbeInputSchema.parse(rawInput);
  const { baseUrl, rootUrl } = normalizeBaseUrl(input.baseUrl);
  const keyInfo = resolveApiKeyFromEnv(input.apiKeyEnv, env);
  const warnings: string[] = [];

  if (keyInfo.envName && !keyInfo.present) {
    warnings.push(`Environment variable "${keyInfo.envName}" is not set; proceeding without Authorization header.`);
  }

  const baseHeaders: Record<string, string> = {
    Accept: "application/json"
  };
  if (keyInfo.apiKey) {
    baseHeaders.Authorization = `Bearer ${keyInfo.apiKey}`;
  }

  // 1. /health probe (optional — llama-server exposes it; some cloud APIs return 404)
  const healthUrl = `${rootUrl}/health`;
  const health: LlmProbeReport["health"] = {
    checkedUrl: healthUrl,
    ok: false,
    statusCode: null
  };
  try {
    const res = await fetchWithTimeout(healthUrl, { method: "GET", headers: baseHeaders }, Math.min(input.timeoutMs, 5000));
    health.statusCode = res.status;
    health.ok = res.ok;
    const text = await res.text();
    try {
      const parsed = JSON.parse(text) as { status?: string };
      if (typeof parsed.status === "string") {
        health.status = parsed.status;
      }
    } catch {
      if (text.trim()) {
        health.status = text.trim().slice(0, 80);
      }
    }
  } catch (err) {
    health.error = err instanceof Error ? err.message : String(err);
  }

  // 2. /models probe
  const models: LlmProbeReport["models"] = {
    ok: false,
    statusCode: null,
    count: 0,
    available: []
  };
  try {
    const res = await fetchWithTimeout(`${baseUrl}/models`, { method: "GET", headers: baseHeaders }, input.timeoutMs);
    models.statusCode = res.status;
    if (res.ok) {
      const body = (await res.json()) as { data?: Array<{ id?: string }> } | Array<{ id?: string }>;
      const list = Array.isArray(body) ? body : Array.isArray(body.data) ? body.data : [];
      const ids = list
        .map((m) => (typeof m?.id === "string" ? m.id : ""))
        .filter(Boolean);
      models.available = ids.slice(0, 25);
      models.count = ids.length;
      models.ok = true;
    } else {
      models.error = `HTTP ${res.status}`;
    }
  } catch (err) {
    models.error = err instanceof Error ? err.message : String(err);
  }

  const selectedModel = input.model ?? models.available[0] ?? "local-model";

  // 3. Chat completion latency / TTFT / tok/s probe (prefers SSE streaming; falls back cleanly to JSON)
  const chat: LlmProbeReport["chat"] = {
    ok: false,
    statusCode: null,
    streamed: false,
    ttftMs: null,
    totalMs: null,
    completionTokens: null,
    tokensPerSecond: null,
    sampleOutput: ""
  };

  {
    const chatController = new AbortController();
    const chatTimer = setTimeout(
      () => chatController.abort(new Error(`Chat probe timed out after ${input.timeoutMs}ms`)),
      input.timeoutMs
    );
    try {
      const t0 = performance.now();
      const res = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          ...baseHeaders,
          "Content-Type": "application/json"
        },
        signal: chatController.signal,
        body: JSON.stringify({
          model: selectedModel,
          temperature: 0,
          max_tokens: 24,
          stream: true,
          messages: [{ role: "user", content: "Reply with exactly: OK" }]
        })
      });
      chat.statusCode = res.status;

      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        chat.totalMs = round1(performance.now() - t0);
        chat.error = `HTTP ${res.status}${errText ? `: ${errText.slice(0, 160)}` : ""}`;
      } else {
        const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
        if (contentType.includes("text/event-stream") && res.body) {
          chat.streamed = true;
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";
          let contentOut = "";
          let reasoningOut = "";
          let chunkTokenCount = 0;
          let reportedCompletionTokens: number | null = null;
          let firstTokenMs: number | null = null;

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });

            const lines = buffer.split(/\r?\n/);
            buffer = lines.pop() ?? "";

            for (const rawLine of lines) {
              const line = rawLine.trim();
              if (!line.startsWith("data:")) continue;
              const payload = line.slice(5).trim();
              if (!payload || payload === "[DONE]") continue;

              try {
                const parsed = JSON.parse(payload) as OpenAiStreamChunk;
                const delta = parsed.choices?.[0]?.delta;
                const contentPiece = delta?.content ?? "";
                const reasoningPiece = delta?.reasoning_content ?? "";
                if (contentPiece || reasoningPiece) {
                  if (firstTokenMs === null) {
                    firstTokenMs = performance.now() - t0;
                  }
                  if (contentPiece) contentOut += contentPiece;
                  if (reasoningPiece) reasoningOut += reasoningPiece;
                  chunkTokenCount += 1;
                }
                if (typeof parsed.usage?.completion_tokens === "number") {
                  reportedCompletionTokens = parsed.usage.completion_tokens;
                }
              } catch {
                // Ignore non-JSON SSE comments/keepalives
              }
            }
          }

          const totalMs = performance.now() - t0;
          const textOut = (contentOut || reasoningOut).trim();
          const completionTokens =
            reportedCompletionTokens ??
            (chunkTokenCount > 0 ? chunkTokenCount : Math.max(1, Math.ceil(textOut.length / 4)));
          const ttft = firstTokenMs ?? totalMs;
          const genSeconds = totalMs > ttft + 1 ? (totalMs - ttft) / 1000 : totalMs / 1000;

          chat.ok = true;
          chat.ttftMs = round1(ttft);
          chat.totalMs = round1(totalMs);
          chat.completionTokens = completionTokens;
          chat.tokensPerSecond = genSeconds > 0 ? round1(completionTokens / genSeconds) : null;
          chat.sampleOutput = textOut.slice(0, 120);
        } else {
          // Non-streaming JSON response
          const body = (await res.json()) as OpenAiChatResponse;
          const totalMs = performance.now() - t0;
          const msg = body.choices?.[0]?.message;
          const textOut = ((msg?.content ?? "") || (msg?.reasoning_content ?? "")).trim();
          const completionTokens =
            typeof body.usage?.completion_tokens === "number"
              ? body.usage.completion_tokens
              : Math.max(1, Math.ceil(textOut.length / 4));

          chat.ok = true;
          chat.ttftMs = round1(totalMs);
          chat.totalMs = round1(totalMs);
          chat.completionTokens = completionTokens;
          chat.tokensPerSecond = totalMs > 0 ? round1(completionTokens / (totalMs / 1000)) : null;
          chat.sampleOutput = textOut.slice(0, 120);
        }
      }
    } catch (err) {
      chat.error = err instanceof Error ? err.message : String(err);
    } finally {
      clearTimeout(chatTimer);
    }
  }

  // 4. Optional OpenAI tool_calls probe
  const toolCall: LlmProbeReport["toolCall"] = {
    tested: input.testToolCall,
    ok: false,
    statusCode: null,
    toolName: null,
    matchedExpectedTool: false,
    argumentsValidJson: false,
    parsedArguments: null,
    latencyMs: null
  };

  if (input.testToolCall) {
    const t0 = performance.now();
    try {
      const res = await fetchWithTimeout(
        `${baseUrl}/chat/completions`,
        {
          method: "POST",
          headers: {
            ...baseHeaders,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            model: selectedModel,
            temperature: 0,
            max_tokens: 1024,
            stream: false,
            messages: [
              { role: "system", content: "You must call the get_status tool immediately to answer the user." },
              { role: "user", content: "Check the status of service 'api'." }
            ],
            tools: PROBE_TOOL_SCHEMA,
            tool_choice: "auto"
          })
        },
        input.timeoutMs
      );
      toolCall.statusCode = res.status;
      toolCall.latencyMs = round1(performance.now() - t0);

      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        toolCall.error = `HTTP ${res.status}${errText ? `: ${errText.slice(0, 160)}` : ""}`;
      } else {
        const body = (await res.json()) as OpenAiChatResponse;
        const calls = body.choices?.[0]?.message?.tool_calls ?? [];
        const first = calls[0];
        if (!first?.function) {
          toolCall.error = "Endpoint returned no OpenAI tool_calls array.";
        } else {
          toolCall.toolName = first.function.name ?? null;
          toolCall.matchedExpectedTool = toolCall.toolName === "get_status";
          const rawArgs = first.function.arguments ?? "{}";
          try {
            const parsedArgs: unknown = typeof rawArgs === "string" ? JSON.parse(rawArgs) : rawArgs;
            if (parsedArgs && typeof parsedArgs === "object" && !Array.isArray(parsedArgs)) {
              toolCall.argumentsValidJson = true;
              toolCall.parsedArguments = parsedArgs as Record<string, unknown>;
            } else {
              toolCall.error = "Tool arguments parsed as non-object JSON.";
            }
          } catch {
            toolCall.error = `Invalid JSON in tool_calls[0].function.arguments: ${String(rawArgs).slice(0, 100)}`;
          }
          toolCall.ok = toolCall.matchedExpectedTool && toolCall.argumentsValidJson;
          if (!toolCall.ok && !toolCall.error) {
            toolCall.error = `Expected tool "get_status", received "${toolCall.toolName ?? "none"}".`;
          }
        }
      }
    } catch (err) {
      toolCall.latencyMs = round1(performance.now() - t0);
      toolCall.error = err instanceof Error ? err.message : String(err);
    }
  }

  const ok = chat.ok && (!input.testToolCall || toolCall.ok);

  return {
    ok,
    baseUrl,
    selectedModel,
    ...(keyInfo.envName ? { apiKeyEnv: keyInfo.envName } : {}),
    authHeaderSent: Boolean(keyInfo.apiKey),
    health,
    models,
    chat,
    toolCall,
    warnings
  };
}
