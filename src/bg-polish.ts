import { z } from "zod";
import { fetchWithTimeout, normalizeBaseUrl } from "./llm-probe.js";

export const DEFAULT_BGGPT_BASE_URL = "https://api.bggpt.ai/v1";
export const DEFAULT_BGGPT_MODEL = "BgGPT-4";

export const BG_TONES = ["ui", "editorial", "business", "casual"] as const;
export type BgTone = (typeof BG_TONES)[number];

export const BG_REGISTERS = ["Вие", "ти"] as const;
export type BgRegister = (typeof BG_REGISTERS)[number];

export const bgPolishInputShape = {
  text: z.string().min(1).max(8000).describe("Bulgarian text to polish while preserving placeholders, HTML, code, and URLs."),
  tone: z
    .enum(BG_TONES)
    .default("ui")
    .describe("Target stylistic tone: ui, editorial, business, or casual."),
  register: z
    .enum(BG_REGISTERS)
    .default("Вие")
    .describe("Bulgarian address register: formal 'Вие' or informal 'ти'."),
  context: z
    .string()
    .max(300)
    .optional()
    .describe("Optional UI or editorial context (e.g. 'checkout button', 'hero subheading')."),
  timeoutMs: z
    .number()
    .int()
    .min(1000)
    .max(120000)
    .default(25000)
    .describe("Request timeout in milliseconds (default 25000).")
};

export const bgPolishInputSchema = z.object(bgPolishInputShape);

export type BgPolishInput = z.input<typeof bgPolishInputSchema>;

export interface BgPolishResult {
  ok: boolean;
  configured: boolean;
  originalText: string;
  polishedText: string | null;
  tone: BgTone;
  register: BgRegister;
  model: string | null;
  baseUrl: string | null;
  protectedTokens: string[];
  preservedTokensOk: boolean;
  missingTokens: string[];
  latencyMs: number | null;
  warning?: string;
  error?: string;
  setupInstructions?: string;
}

export interface BgPolishEnvConfig {
  configured: boolean;
  apiKey?: string;
  baseUrl?: string;
  model: string;
}

const SETUP_INSTRUCTIONS = [
  "Configure BgGPT 4 in your environment or .env file (never commit secrets):",
  "",
  "# Option A: Hosted INSAIT BgGPT 4 API",
  "BGGPT_API_KEY=your_bggpt_api_key",
  `BGGPT_BASE_URL=${DEFAULT_BGGPT_BASE_URL}`,
  `BGGPT_MODEL=${DEFAULT_BGGPT_MODEL}`,
  "",
  "# Option B: Local OpenAI-compatible llama-server running BgGPT 4 GGUF (no key needed)",
  "BGGPT_BASE_URL=http://127.0.0.1:8082/v1",
  "BGGPT_MODEL=bggpt-4-27b",
  "",
  "# Optional: explicitly enable the bg module if using PLINTA_MODULES",
  "PLINTA_MODULES=verify,llm,craft,bg"
].join("\n");

/**
 * Reads BgGPT configuration strictly from process.env (or injected env map for testing).
 */
export function getBgPolishConfig(env: NodeJS.ProcessEnv = process.env): BgPolishEnvConfig {
  const apiKey = env.BGGPT_API_KEY?.trim() || undefined;
  const rawBaseUrl = env.BGGPT_BASE_URL?.trim() || undefined;
  const model = env.BGGPT_MODEL?.trim() || DEFAULT_BGGPT_MODEL;

  if (!apiKey && !rawBaseUrl) {
    return { configured: false, model };
  }

  return {
    configured: true,
    apiKey,
    baseUrl: rawBaseUrl ?? DEFAULT_BGGPT_BASE_URL,
    model
  };
}

/**
 * Returns true when either BGGPT_API_KEY or BGGPT_BASE_URL is configured in the environment.
 */
export function isBgPolishConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return getBgPolishConfig(env).configured;
}

// Single-pass ordered regex so outer tokens (inline code, HTML tags, mustache) are captured before inner pieces.
// Groups:
// 1. Inline code: `...`
// 2. HTML tags: <tag ...> or </tag>
// 3. Mustache placeholders: {{...}}
// 4. Single-brace placeholders: {name} / {0} / {count, plural, ...}
// 5. Printf format specifiers: %s, %d, %1$s, %.2f (avoids matching "50% от")
// 6. URLs (bare or inside markdown links): https://... or http://...
const PROTECTED_TOKEN_PATTERN =
  /`[^`\n]+`|<\/?[a-zA-Z][a-zA-Z0-9:-]*(?:\s+[^<>]*)?\/?>|\{\{[^{}\n]+\}\}|\{[a-zA-Z0-9_.$-][^{}\n]{0,80}\}|%(?:\d+\$)?[-+#0 ]*(?:\d+|\*)?(?:\.(?:\d+|\*))?[sdifuxXoegGcp]|https?:\/\/[^\s<>()[\]"'`]+/g;

function trimTrailingSentencePunctuation(token: string): string {
  if (!token.startsWith("http://") && !token.startsWith("https://")) {
    return token;
  }
  return token.replace(/[.,;:!?]+$/, "");
}

/**
 * Extracts all protected tokens in order (preserving duplicates for multiplicity checks).
 */
export function extractProtectedTokens(text: string): string[] {
  const tokens: string[] = [];
  for (const match of text.matchAll(PROTECTED_TOKEN_PATTERN)) {
    const cleaned = trimTrailingSentencePunctuation(match[0]);
    if (cleaned) {
      tokens.push(cleaned);
    }
  }
  return tokens;
}

/**
 * Programmatically verifies that every protected token extracted from `original`
 * survived intact (including multiplicity) in `polished`.
 */
export function verifyProtectedTokens(
  original: string,
  polished: string
): {
  protectedTokens: string[];
  preservedTokensOk: boolean;
  missingTokens: string[];
} {
  const expectedTokens = extractProtectedTokens(original);
  const actualTokens = extractProtectedTokens(polished);

  const expectedCounts = new Map<string, number>();
  const uniqueTokens: string[] = [];
  for (const token of expectedTokens) {
    const prev = expectedCounts.get(token) ?? 0;
    if (prev === 0) uniqueTokens.push(token);
    expectedCounts.set(token, prev + 1);
  }

  const actualCounts = new Map<string, number>();
  for (const token of actualTokens) {
    actualCounts.set(token, (actualCounts.get(token) ?? 0) + 1);
  }

  const missingTokens: string[] = [];
  for (const token of uniqueTokens) {
    const required = expectedCounts.get(token) ?? 1;
    const actual = actualCounts.get(token) ?? 0;
    if (actual < required) {
      missingTokens.push(token);
    }
  }

  return {
    protectedTokens: uniqueTokens,
    preservedTokensOk: missingTokens.length === 0,
    missingTokens
  };
}

const TONE_DESCRIPTIONS: Record<BgTone, string> = {
  ui: "кратък, ясен, съвременен език за потребителски интерфейс без излишен канцеларизъм",
  editorial: "изчистен, жив и естествен редакторски български стил",
  business: "професионален, уверен и учтив бизнес български стил",
  casual: "непринуден, разговорен и дружелюбен български стил"
};

function buildSystemPrompt(tone: BgTone, register: BgRegister, protectedTokens: string[], context?: string): string {
  const lines = [
    "Ти си опитен български редактор и UX копирайтър.",
    `Полирай подадения български текст със стил: ${TONE_DESCRIPTIONS[tone]}.`,
    `Използвай обръщение на "${register}" последователно.`,
    "Запази точния смисъл, числа и факти без да измисляш нова информация.",
    "КРИТИЧНО ПРАВИЛО: НЕ променяй, НЕ превеждай и НЕ изтривай нито един защитен токен (плейсхолдъри като {name}, {{var}}, %s, HTML тагове, URL адреси и инлайн код в backticks).",
    "Върни САМО полирания текст без обяснения, без кавички около целия отговор и без markdown ограждения."
  ];
  if (context) {
    lines.push(`Контекст: ${context}`);
  }
  if (protectedTokens.length > 0) {
    lines.push(`Защитени токени, които трябва да останат 100% непроменени: ${protectedTokens.join(" , ")}`);
  }
  return lines.join("\n");
}

/**
 * Polishes Bulgarian copy via INSAIT BgGPT 4 (or local OpenAI-compatible llama-server)
 * while verifying programmatically that all placeholders, HTML tags, URLs, and inline code survive intact.
 */
export async function polishBulgarian(
  rawInput: BgPolishInput,
  env: NodeJS.ProcessEnv = process.env
): Promise<BgPolishResult> {
  const input = bgPolishInputSchema.parse(rawInput);
  const protectedTokens = [...new Set(extractProtectedTokens(input.text))];
  const config = getBgPolishConfig(env);

  if (!config.configured || !config.baseUrl) {
    return {
      ok: false,
      configured: false,
      originalText: input.text,
      polishedText: null,
      tone: input.tone,
      register: input.register,
      model: null,
      baseUrl: null,
      protectedTokens,
      preservedTokensOk: false,
      missingTokens: [],
      latencyMs: null,
      error:
        "BgGPT Bulgarian polish is not configured: neither BGGPT_API_KEY nor BGGPT_BASE_URL is set in the environment.",
      setupInstructions: SETUP_INSTRUCTIONS
    };
  }

  const { baseUrl } = normalizeBaseUrl(config.baseUrl);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json"
  };
  if (config.apiKey) {
    headers.Authorization = `Bearer ${config.apiKey}`;
  }

  const t0 = performance.now();
  try {
    const res = await fetchWithTimeout(
      `${baseUrl}/chat/completions`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          model: config.model,
          temperature: 0.2,
          messages: [
            { role: "system", content: buildSystemPrompt(input.tone, input.register, protectedTokens, input.context) },
            { role: "user", content: input.text }
          ]
        })
      },
      input.timeoutMs
    );
    const latencyMs = Math.round((performance.now() - t0) * 10) / 10;

    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      return {
        ok: false,
        configured: true,
        originalText: input.text,
        polishedText: null,
        tone: input.tone,
        register: input.register,
        model: config.model,
        baseUrl,
        protectedTokens,
        preservedTokensOk: false,
        missingTokens: [],
        latencyMs,
        error: `BgGPT endpoint returned HTTP ${res.status}${errBody ? `: ${errBody.slice(0, 160)}` : ""}`
      };
    }

    const body = (await res.json()) as {
      choices?: Array<{ message?: { content?: string | null } }>;
    };
    const polishedText = (body.choices?.[0]?.message?.content ?? "").trim();
    if (!polishedText) {
      return {
        ok: false,
        configured: true,
        originalText: input.text,
        polishedText: null,
        tone: input.tone,
        register: input.register,
        model: config.model,
        baseUrl,
        protectedTokens,
        preservedTokensOk: false,
        missingTokens: protectedTokens,
        latencyMs,
        error: "BgGPT endpoint returned an empty response."
      };
    }

    const verification = verifyProtectedTokens(input.text, polishedText);
    return {
      ok: true,
      configured: true,
      originalText: input.text,
      polishedText,
      tone: input.tone,
      register: input.register,
      model: config.model,
      baseUrl,
      protectedTokens: verification.protectedTokens,
      preservedTokensOk: verification.preservedTokensOk,
      missingTokens: verification.missingTokens,
      latencyMs,
      ...(verification.preservedTokensOk
        ? {}
        : {
            warning: `Model altered or dropped ${verification.missingTokens.length} protected token(s): ${verification.missingTokens.join(", ")}. Do not auto-apply without restoring them.`
          })
    };
  } catch (err) {
    const latencyMs = Math.round((performance.now() - t0) * 10) / 10;
    return {
      ok: false,
      configured: true,
      originalText: input.text,
      polishedText: null,
      tone: input.tone,
      register: input.register,
      model: config.model,
      baseUrl,
      protectedTokens,
      preservedTokensOk: false,
      missingTokens: [],
      latencyMs,
      error: `BgGPT request failed: ${err instanceof Error ? err.message : String(err)}`
    };
  }
}
