import dns from "node:dns/promises";
import fs from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { resolveAllowedDir } from "./security.js";

export interface ViewportSpec {
  name: string;
  width: number;
  height: number;
}

export interface VerifyPageOptions {
  url: string;
  viewports?: ViewportSpec[];
  screenshotDir?: string;
  allowedRoots?: string[];
  runAxe?: boolean;
  timeoutMs?: number;
}

export interface FailedRequestInfo {
  url: string;
  status: number;
  resourceType: string;
}

export interface AxeViolationItem {
  id: string;
  impact: "critical" | "serious" | "moderate" | "minor" | "unknown";
  description: string;
  helpUrl: string;
  nodeCount: number;
  targets: string[];
}

export interface AxeViolationsSummary {
  available: boolean;
  critical: number;
  serious: number;
  moderate: number;
  minor: number;
  total: number;
  items: AxeViolationItem[];
  note?: string;
}

export interface ViewportVerification {
  name: string;
  width: number;
  height: number;
  passed: boolean;
  httpStatus: number | null;
  title: string;
  loadMs: number;
  consoleErrors: string[];
  pageErrors: string[];
  failedRequests: FailedRequestInfo[];
  horizontalOverflowPx: number;
  brokenImages: string[];
  h1Count: number;
  missingAltCount: number;
  cls: number;
  axeViolations: AxeViolationsSummary;
  screenshotPath?: string;
  failures: string[];
  warnings: string[];
}

export interface VerifyPageSummary {
  viewportsChecked: number;
  viewportsPassed: number;
  totalConsoleErrors: number;
  totalPageErrors: number;
  totalFailedRequests: number;
  maxHorizontalOverflowPx: number;
  totalBrokenImages: number;
  totalMissingAlt: number;
  maxCls: number;
  axeAvailable: boolean;
  axeCritical: number;
  axeSerious: number;
  axeModerate: number;
  axeMinor: number;
  failures: string[];
  warnings: string[];
}

export interface VerifyPageReport {
  url: string;
  passed: boolean;
  checkedAt: string;
  playwrightSource: string;
  axeSource: string | null;
  summary: VerifyPageSummary;
  viewports: ViewportVerification[];
}

export const DEFAULT_VIEWPORTS: readonly ViewportSpec[] = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "mobile", width: 390, height: 844 }
];

const BLOCKED_METADATA_HOSTS = new Set([
  "metadata.google.internal",
  "metadata.goog",
  "metadata.azure.internal",
  "instance-data"
]);

// Minimal structural types for dynamically loaded Playwright so `tsc` does not require
// Playwright to be installed in package.json dependencies.
interface PwConsoleMessage {
  type(): string;
  text(): string;
}

interface PwRequest {
  url(): string;
  resourceType(): string;
  isNavigationRequest(): boolean;
}

interface PwResponse {
  url(): string;
  status(): number;
  request(): PwRequest;
}

interface PwApiResponse {
  status(): number;
  headers(): Record<string, string>;
  dispose(): Promise<void>;
}

interface PwRoute {
  request(): PwRequest;
  abort(errorCode?: string): Promise<void>;
  continue(): Promise<void>;
  fetch(options?: { maxRedirects?: number; timeout?: number }): Promise<PwApiResponse>;
  fulfill(options: { response: PwApiResponse }): Promise<void>;
}

interface PwPage {
  addInitScript(script: string): Promise<void>;
  route(url: string, handler: (route: PwRoute) => Promise<void> | void): Promise<void>;
  on(event: "console", listener: (msg: PwConsoleMessage) => void): void;
  on(event: "pageerror", listener: (err: Error) => void): void;
  on(event: "response", listener: (res: PwResponse) => void): void;
  goto(
    url: string,
    options?: { waitUntil?: "load" | "domcontentloaded" | "networkidle"; timeout?: number }
  ): Promise<PwResponse | null>;
  waitForLoadState(state: "load" | "domcontentloaded" | "networkidle", options?: { timeout?: number }): Promise<void>;
  waitForTimeout(timeout: number): Promise<void>;
  title(): Promise<string>;
  evaluate<T>(fn: string | ((...args: never[]) => T | Promise<T>)): Promise<T>;
  addScriptTag(options: { content?: string; path?: string }): Promise<unknown>;
  screenshot(options: { path: string; fullPage?: boolean }): Promise<Buffer>;
}

interface PwContext {
  newPage(): Promise<PwPage>;
  close(): Promise<void>;
}

interface PwBrowser {
  newContext(options?: { viewport?: { width: number; height: number } }): Promise<PwContext>;
  close(): Promise<void>;
}

interface PlaywrightModule {
  chromium: {
    launch(options?: { headless?: boolean; args?: string[] }): Promise<PwBrowser>;
  };
}

function stripIpv6Brackets(hostname: string): string {
  return hostname.startsWith("[") && hostname.endsWith("]") ? hostname.slice(1, -1) : hostname;
}

function isBlockedIpv4(ip: string): boolean {
  const parts = ip.split(".").map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false;
  }
  const a = parts[0] ?? -1;
  const b = parts[1] ?? -1;
  // Block 0.0.0.0/8 ("this host" / unspecified) and 169.254.0.0/16 (link-local & cloud metadata)
  if (a === 0) return true;
  if (a === 169 && b === 254) return true;
  return false;
}

function parseIpv6Groups(raw: string): number[] | null {
  const ip = raw.split("%")[0]?.toLowerCase() ?? "";
  if (!ip || !net.isIPv6(ip)) return null;

  // Expand trailing dotted IPv4 if present (e.g. ::ffff:169.254.169.254)
  let normalized = ip;
  const lastColon = ip.lastIndexOf(":");
  const tail = lastColon >= 0 ? ip.slice(lastColon + 1) : "";
  if (tail.includes(".")) {
    const v4 = tail.split(".").map((n) => Number(n));
    if (v4.length !== 4 || v4.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
    const hi = ((v4[0] ?? 0) << 8) | (v4[1] ?? 0);
    const lo = ((v4[2] ?? 0) << 8) | (v4[3] ?? 0);
    normalized = `${ip.slice(0, lastColon)}:${hi.toString(16)}:${lo.toString(16)}`;
  }

  const halves = normalized.split("::");
  if (halves.length > 2) return null;

  const left = halves[0] ? halves[0].split(":").filter(Boolean) : [];
  const right = halves[1] ? halves[1].split(":").filter(Boolean) : [];
  const missing = 8 - (left.length + right.length);
  if (halves.length === 1 && missing !== 0) return null;
  if (halves.length === 2 && missing < 0) return null;

  const full = [...left, ...Array<string>(Math.max(0, missing)).fill("0"), ...right];
  if (full.length !== 8) return null;

  const groups: number[] = [];
  for (const part of full) {
    const val = Number.parseInt(part, 16);
    if (!Number.isInteger(val) || val < 0 || val > 0xffff) return null;
    groups.push(val);
  }
  return groups;
}

function isBlockedIpv6(ip: string): boolean {
  const groups = parseIpv6Groups(ip);
  if (!groups) return false;

  // Unspecified :: (all zeroes)
  if (groups.every((g) => g === 0)) return true;

  // Link-local fe80::/10 (0xfe80..0xfebf)
  const first = groups[0] ?? 0;
  if ((first & 0xffc0) === 0xfe80) return true;

  // IPv4-mapped IPv6 ::ffff:a.b.c.d
  const isV4Mapped =
    groups[0] === 0 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0xffff;
  if (isV4Mapped) {
    const hi = groups[6] ?? 0;
    const lo = groups[7] ?? 0;
    const mappedV4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
    return isBlockedIpv4(mappedV4);
  }

  return false;
}

function isBlockedIpAddress(ip: string): boolean {
  const clean = stripIpv6Brackets(ip.trim());
  if (net.isIPv4(clean)) return isBlockedIpv4(clean);
  if (net.isIPv6(clean)) return isBlockedIpv6(clean);
  return false;
}

/**
 * Validates that a target URL uses ONLY http: or https: and does not point to
 * blocked link-local, unspecified, or cloud metadata addresses.
 * Explicitly permits 127.0.0.1 / localhost / [::1] for local dev previews.
 */
export function validateVerifyUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid URL: "${rawUrl}"`);
  }

  const protocol = parsed.protocol.toLowerCase();
  if (protocol !== "http:" && protocol !== "https:") {
    throw new Error(
      `Blocked URL protocol "${protocol}": only http: and https: URLs are allowed (file:, javascript:, data: are rejected).`
    );
  }

  const host = stripIpv6Brackets(parsed.hostname.toLowerCase());
  if (!host) {
    throw new Error(`Invalid URL without hostname: "${rawUrl}"`);
  }

  if (BLOCKED_METADATA_HOSTS.has(host)) {
    throw new Error(`Blocked cloud metadata hostname: "${host}"`);
  }

  if (isBlockedIpAddress(host)) {
    throw new Error(
      `Blocked link-local or unspecified IP address "${host}" (SSRF guard blocks 169.254.0.0/16, 0.0.0.0/8, fe80::/10, and ::).`
    );
  }

  return parsed;
}

async function validateResolvedHost(parsed: URL): Promise<void> {
  const host = stripIpv6Brackets(parsed.hostname.toLowerCase());
  if (host === "localhost" || net.isIP(host) !== 0) return;

  try {
    const records = await dns.lookup(host, { all: true });
    for (const rec of records) {
      if (isBlockedIpAddress(rec.address)) {
        throw new Error(
          `Blocked DNS resolution for "${host}": resolved to forbidden link-local/metadata IP "${rec.address}".`
        );
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.startsWith("Blocked DNS resolution")) {
      throw err;
    }
    // Ignore transient/offline DNS lookup errors here; Chromium navigation will surface them cleanly
  }
}

function getModuleSearchDirs(): string[] {
  const dirs: string[] = [];

  const envPath = process.env.PLINTA_PLAYWRIGHT_PATH?.trim();
  if (envPath) {
    const resolved = path.resolve(envPath);
    dirs.push(resolved);
    if (path.basename(resolved).toLowerCase() !== "node_modules") {
      dirs.push(path.join(resolved, "node_modules"));
    }
  }

  const homeJuryCache = path.join(os.homedir(), ".cache", "jury", "node_modules");
  dirs.push(homeJuryCache);

  return dirs;
}

function tryResolveFromDir(dir: string, moduleId: string): string | null {
  const localReq = createRequire(import.meta.url);
  // First try resolving directly inside `dir` (handles `.../node_modules` or custom container dirs)
  try {
    return localReq.resolve(path.join(dir, moduleId));
  } catch {
    // Fall back to standard Node resolution anchored in `dir`
  }
  try {
    const anchor = path.join(dir, "__plinta_resolve__.cjs");
    const req = createRequire(anchor);
    return req.resolve(moduleId);
  } catch {
    return null;
  }
}

function loadPlaywright(): { playwright: PlaywrightModule; source: string } {
  const localReq = createRequire(import.meta.url);

  // 1. Local node_modules first
  try {
    const resolved = localReq.resolve("playwright");
    const mod = localReq(resolved) as PlaywrightModule;
    if (mod?.chromium) {
      return { playwright: mod, source: resolved };
    }
  } catch {
    // Fall through to configured / cached paths
  }

  // 2. PLINTA_PLAYWRIGHT_PATH and cached jury node_modules
  for (const dir of getModuleSearchDirs()) {
    if (!fs.existsSync(dir)) continue;

    // Direct playwright package directory support when PLINTA_PLAYWRIGHT_PATH points at .../playwright
    const directPkg = path.join(dir, "index.js");
    if (path.basename(dir).toLowerCase() === "playwright" && fs.existsSync(directPkg)) {
      try {
        const mod = localReq(directPkg) as PlaywrightModule;
        if (mod?.chromium) {
          return { playwright: mod, source: directPkg };
        }
      } catch {
        // continue
      }
    }

    const resolved = tryResolveFromDir(dir, "playwright");
    if (resolved) {
      try {
        const mod = localReq(resolved) as PlaywrightModule;
        if (mod?.chromium) {
          return { playwright: mod, source: resolved };
        }
      } catch {
        // continue
      }
    }
  }

  throw new Error(
    "Playwright could not be resolved from local node_modules, PLINTA_PLAYWRIGHT_PATH, or ~/.cache/jury/node_modules. " +
      "Install Playwright (`npm install -D playwright && npx playwright install chromium`) or set PLINTA_PLAYWRIGHT_PATH " +
      "to a directory containing node_modules/playwright."
  );
}

function loadAxeCoreSource(): { script: string; source: string } | null {
  const localReq = createRequire(import.meta.url);
  const candidates = ["axe-core/axe.min.js", "axe-core/axe.js"];

  for (const modId of candidates) {
    try {
      const resolved = localReq.resolve(modId);
      return { script: fs.readFileSync(resolved, "utf8"), source: resolved };
    } catch {
      // continue
    }
  }

  for (const dir of getModuleSearchDirs()) {
    if (!fs.existsSync(dir)) continue;
    for (const modId of candidates) {
      const resolved = tryResolveFromDir(dir, modId);
      if (resolved && fs.existsSync(resolved)) {
        return { script: fs.readFileSync(resolved, "utf8"), source: resolved };
      }
    }
  }

  return null;
}

function sanitizeFilenamePart(name: string): string {
  const clean = name.replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "");
  return clean || "viewport";
}

function derivePageSlug(targetUrl: URL): string {
  const rawPath = targetUrl.pathname.replace(/\/+$/, "");
  if (!rawPath || rawPath === "/") return "index";
  const withoutExt = rawPath.replace(/^\/+/, "").replace(/\.[a-z0-9]{1,6}$/i, "");
  const clean = sanitizeFilenamePart(withoutExt).slice(0, 48);
  return clean || "page";
}

function normalizeViewports(input?: ViewportSpec[]): ViewportSpec[] {
  const raw = input && input.length > 0 ? input : [...DEFAULT_VIEWPORTS];
  if (raw.length > 8) {
    throw new Error("At most 8 viewports may be verified in a single call.");
  }
  return raw.map((vp, idx) => {
    const width = Math.round(vp.width);
    const height = Math.round(vp.height);
    if (!Number.isFinite(width) || width < 200 || width > 3840) {
      throw new Error(`Invalid viewport width for "${vp.name || idx}": ${vp.width} (expected 200..3840).`);
    }
    if (!Number.isFinite(height) || height < 200 || height > 2160) {
      throw new Error(`Invalid viewport height for "${vp.name || idx}": ${vp.height} (expected 200..2160).`);
    }
    return {
      name: vp.name?.trim() || `vp-${idx + 1}`,
      width,
      height
    };
  });
}

const CLS_INIT_SCRIPT = `
(() => {
  window.__plintaCls = 0;
  try {
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (!entry.hadRecentInput && typeof entry.value === "number") {
          window.__plintaCls += entry.value;
        }
      }
    });
    observer.observe({ type: "layout-shift", buffered: true });
  } catch {
    // PerformanceObserver layout-shift unsupported
  }
})();
`;

interface DomMetricsResult {
  horizontalOverflowPx: number;
  brokenImages: string[];
  h1Count: number;
  missingAltCount: number;
  cls: number;
}

const DOM_METRICS_SCRIPT = `
(() => {
  const docEl = document.documentElement;
  const scrollWidth = docEl ? docEl.scrollWidth : 0;
  const horizontalOverflowPx = Math.max(0, Math.round(scrollWidth - window.innerWidth));

  const imgs = Array.from(document.querySelectorAll("img"));
  const brokenImages = [];
  let missingAltCount = 0;

  for (const img of imgs) {
    if (!img.hasAttribute("alt")) {
      missingAltCount += 1;
    }
    if (img.complete && img.naturalWidth === 0) {
      brokenImages.push(img.currentSrc || img.getAttribute("src") || "<img-no-src>");
    }
  }

  const h1Count = document.querySelectorAll("h1").length;
  const rawCls = typeof window.__plintaCls === "number" ? window.__plintaCls : 0;
  const cls = Math.round(rawCls * 10000) / 10000;

  return { horizontalOverflowPx, brokenImages, h1Count, missingAltCount, cls };
})()
`;

interface RawAxeResult {
  violations: Array<{
    id: string;
    impact?: string | null;
    description?: string;
    help?: string;
    helpUrl?: string;
    nodes?: Array<{ target?: unknown[] }>;
  }>;
}

const AXE_RUN_SCRIPT = `
(async () => {
  if (!window.axe || typeof window.axe.run !== "function") {
    return null;
  }
  return await window.axe.run(document);
})()
`;

const IMPACT_ORDER: Record<AxeViolationItem["impact"], number> = {
  critical: 0,
  serious: 1,
  moderate: 2,
  minor: 3,
  unknown: 4
};

function normalizeImpact(impact: string | null | undefined): AxeViolationItem["impact"] {
  if (impact === "critical" || impact === "serious" || impact === "moderate" || impact === "minor") {
    return impact;
  }
  return "unknown";
}

function summarizeAxeResult(raw: RawAxeResult | null, note?: string): AxeViolationsSummary {
  if (!raw) {
    return {
      available: false,
      critical: 0,
      serious: 0,
      moderate: 0,
      minor: 0,
      total: 0,
      items: [],
      note: note ?? "axe-core was not available in page context."
    };
  }

  let critical = 0;
  let serious = 0;
  let moderate = 0;
  let minor = 0;

  const items: AxeViolationItem[] = [];
  for (const v of raw.violations ?? []) {
    const impact = normalizeImpact(v.impact);
    if (impact === "critical") critical += 1;
    else if (impact === "serious") serious += 1;
    else if (impact === "moderate") moderate += 1;
    else if (impact === "minor") minor += 1;

    const nodes = v.nodes ?? [];
    const targets = nodes
      .slice(0, 5)
      .map((n) => (Array.isArray(n.target) ? n.target.map(String).join(" ") : ""))
      .filter(Boolean);

    items.push({
      id: v.id,
      impact,
      description: v.help || v.description || v.id,
      helpUrl: v.helpUrl || "",
      nodeCount: nodes.length,
      targets
    });
  }

  items.sort((a, b) => IMPACT_ORDER[a.impact] - IMPACT_ORDER[b.impact]);

  return {
    available: true,
    critical,
    serious,
    moderate,
    minor,
    total: items.length,
    items: items.slice(0, 25)
  };
}

function isAllowedSubresourceUrl(rawUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  const proto = parsed.protocol.toLowerCase();
  if (proto === "data:" || proto === "blob:") return true;
  if (proto !== "http:" && proto !== "https:") return false;
  const host = stripIpv6Brackets(parsed.hostname.toLowerCase());
  if (!host || BLOCKED_METADATA_HOSTS.has(host) || isBlockedIpAddress(host)) return false;
  return true;
}

/**
 * Live headless-Chromium page verifier powered by dynamically resolved Playwright + axe-core.
 * Enforces SSRF/protocol guards, sandboxed screenshot directories, and multi-viewport checks.
 */
export async function verifyPage(options: VerifyPageOptions): Promise<VerifyPageReport> {
  const targetUrl = validateVerifyUrl(options.url);
  await validateResolvedHost(targetUrl);

  const viewports = normalizeViewports(options.viewports);
  const runAxe = options.runAxe ?? true;
  const timeoutMs = Math.min(Math.max(Math.round(options.timeoutMs ?? 15000), 1000), 60000);

  let resolvedScreenshotDir: string | undefined;
  if (options.screenshotDir !== undefined) {
    resolvedScreenshotDir = resolveAllowedDir(options.screenshotDir, options.allowedRoots);
  }

  const { playwright, source: playwrightSource } = loadPlaywright();
  const axeLoaded = runAxe ? loadAxeCoreSource() : null;

  let browser: PwBrowser;
  try {
    browser = await playwright.chromium.launch({
      headless: true,
      args: ["--no-sandbox"]
    });
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(
      `Failed to launch Playwright Chromium (${detail}). Ensure Chromium is installed via \`npx playwright install chromium\`.`
    );
  }

  const viewportReports: ViewportVerification[] = [];

  try {
    for (const vp of viewports) {
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height }
      });

      try {
        const page = await context.newPage();
        await page.addInitScript(CLS_INIT_SCRIPT);

        const consoleErrors: string[] = [];
        const pageErrors: string[] = [];
        const failedRequests: FailedRequestInfo[] = [];
        let blockedNavigationError: Error | null = null;

        // Defense-in-depth SSRF interceptor validating initial URLs, HTTP 3xx redirect
        // targets (via maxRedirects: 0), and subresource URLs against blocked hosts/protocols.
        await page.route("**/*", async (route) => {
          const req = route.request();
          const reqUrl = req.url();
          if (req.isNavigationRequest()) {
            try {
              const navUrl = validateVerifyUrl(reqUrl);
              await validateResolvedHost(navUrl);
            } catch (err) {
              blockedNavigationError = err instanceof Error ? err : new Error(String(err));
              await route.abort("blockedbyclient");
              return;
            }

            let fetched: PwApiResponse;
            try {
              fetched = await route.fetch({ maxRedirects: 0, timeout: timeoutMs });
            } catch {
              await route.abort("failed");
              return;
            }

            const status = fetched.status();
            const location = fetched.headers()["location"];
            if (status >= 300 && status < 400 && location) {
              try {
                const nextUrl = new URL(location, reqUrl);
                validateVerifyUrl(nextUrl.toString());
                await validateResolvedHost(nextUrl);
              } catch (err) {
                const reason = err instanceof Error ? err.message : String(err);
                blockedNavigationError = new Error(`Blocked redirect to forbidden URL "${location}": ${reason}`);
                await fetched.dispose().catch(() => {});
                await route.abort("blockedbyclient");
                return;
              }
            }

            await route.fulfill({ response: fetched });
          } else if (isAllowedSubresourceUrl(reqUrl)) {
            await route.continue();
          } else {
            await route.abort("blockedbyclient");
          }
        });

        page.on("console", (msg) => {
          if (msg.type() === "error") {
            consoleErrors.push(msg.text());
          }
        });
        page.on("pageerror", (err) => {
          pageErrors.push(err instanceof Error ? err.message : String(err));
        });
        page.on("response", (res) => {
          if (res.status() >= 400) {
            failedRequests.push({
              url: res.url(),
              status: res.status(),
              resourceType: res.request().resourceType()
            });
          }
        });

        const startMs = Date.now();
        let response: PwResponse | null;
        try {
          response = await page.goto(targetUrl.toString(), {
            waitUntil: "load",
            timeout: timeoutMs
          });
        } catch (err) {
          if (blockedNavigationError) {
            throw blockedNavigationError;
          }
          throw err;
        }
        if (blockedNavigationError) {
          throw blockedNavigationError;
        }
        const loadMs = Date.now() - startMs;

        // Allow brief settling for fonts, images, and layout-shift observer entries
        await page.waitForLoadState("networkidle", { timeout: Math.min(2500, timeoutMs) }).catch(() => {});
        await page
          .evaluate("document.fonts ? document.fonts.ready.catch(() => {}) : undefined")
          .catch(() => {});
        await page.waitForTimeout(150);

        const httpStatus = response ? response.status() : null;
        const title = await page.title().catch(() => "");
        const domMetrics = await page.evaluate<DomMetricsResult>(DOM_METRICS_SCRIPT);

        let screenshotPath: string | undefined;
        if (resolvedScreenshotDir) {
          const pageSlug = derivePageSlug(targetUrl);
          const fileName = `${pageSlug}-${sanitizeFilenamePart(vp.name)}-${vp.width}x${vp.height}.png`;
          const outPath = path.join(resolvedScreenshotDir, fileName);
          if (path.dirname(outPath) !== resolvedScreenshotDir) {
            throw new Error(`Invalid screenshot output path derived for viewport "${vp.name}".`);
          }
          await page.screenshot({ path: outPath, fullPage: true });
          screenshotPath = outPath;
        }

        let axeViolations: AxeViolationsSummary;
        if (!runAxe) {
          axeViolations = summarizeAxeResult(null, "axe-core skipped (runAxe=false).");
        } else if (!axeLoaded) {
          axeViolations = summarizeAxeResult(
            null,
            "axe-core package not found in local node_modules, PLINTA_PLAYWRIGHT_PATH, or ~/.cache/jury/node_modules."
          );
        } else {
          try {
            await page.addScriptTag({ content: axeLoaded.script });
            const rawAxe = await page.evaluate<RawAxeResult | null>(AXE_RUN_SCRIPT);
            axeViolations = summarizeAxeResult(rawAxe);
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            axeViolations = summarizeAxeResult(null, `axe-core execution failed: ${msg}`);
          }
        }

        const failures: string[] = [];
        const warnings: string[] = [];

        if (httpStatus !== null && httpStatus >= 400) {
          failures.push(`HTTP status ${httpStatus}`);
        }
        if (consoleErrors.length > 0) {
          failures.push(`${consoleErrors.length} console error(s)`);
        }
        if (pageErrors.length > 0) {
          failures.push(`${pageErrors.length} uncaught page error(s)`);
        }
        if (failedRequests.length > 0) {
          failures.push(`${failedRequests.length} failed network request(s) (status >= 400)`);
        }
        if (domMetrics.horizontalOverflowPx > 0) {
          failures.push(`Horizontal overflow of ${domMetrics.horizontalOverflowPx}px`);
        }
        if (domMetrics.brokenImages.length > 0) {
          failures.push(`${domMetrics.brokenImages.length} broken image(s) (naturalWidth === 0)`);
        }
        if (domMetrics.missingAltCount > 0) {
          failures.push(`${domMetrics.missingAltCount} image(s) missing alt attribute`);
        }
        if (axeViolations.critical > 0 || axeViolations.serious > 0) {
          failures.push(
            `axe-core found ${axeViolations.critical} critical and ${axeViolations.serious} serious accessibility violation(s)`
          );
        }
        if (domMetrics.cls > 0.25) {
          failures.push(`Poor CLS score (${domMetrics.cls} > 0.25)`);
        } else if (domMetrics.cls > 0.1) {
          warnings.push(`CLS needs improvement (${domMetrics.cls} > 0.10)`);
        }
        if (domMetrics.h1Count !== 1) {
          warnings.push(`Expected 1 <h1>, found ${domMetrics.h1Count}`);
        }
        if (axeViolations.moderate > 0) {
          warnings.push(`axe-core found ${axeViolations.moderate} moderate accessibility violation(s)`);
        }

        const vpPassed = failures.length === 0;
        viewportReports.push({
          name: vp.name,
          width: vp.width,
          height: vp.height,
          passed: vpPassed,
          httpStatus,
          title,
          loadMs,
          consoleErrors,
          pageErrors,
          failedRequests,
          horizontalOverflowPx: domMetrics.horizontalOverflowPx,
          brokenImages: domMetrics.brokenImages,
          h1Count: domMetrics.h1Count,
          missingAltCount: domMetrics.missingAltCount,
          cls: domMetrics.cls,
          axeViolations,
          ...(screenshotPath ? { screenshotPath } : {}),
          failures,
          warnings
        });
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }

  const allFailures = viewportReports.flatMap((v) => v.failures.map((f) => `[${v.name}] ${f}`));
  const allWarnings = viewportReports.flatMap((v) => v.warnings.map((w) => `[${v.name}] ${w}`));

  const summary: VerifyPageSummary = {
    viewportsChecked: viewportReports.length,
    viewportsPassed: viewportReports.filter((v) => v.passed).length,
    totalConsoleErrors: viewportReports.reduce((acc, v) => acc + v.consoleErrors.length, 0),
    totalPageErrors: viewportReports.reduce((acc, v) => acc + v.pageErrors.length, 0),
    totalFailedRequests: viewportReports.reduce((acc, v) => acc + v.failedRequests.length, 0),
    maxHorizontalOverflowPx: viewportReports.reduce((acc, v) => Math.max(acc, v.horizontalOverflowPx), 0),
    totalBrokenImages: viewportReports.reduce((acc, v) => acc + v.brokenImages.length, 0),
    totalMissingAlt: viewportReports.reduce((acc, v) => acc + v.missingAltCount, 0),
    maxCls: viewportReports.reduce((acc, v) => Math.max(acc, v.cls), 0),
    axeAvailable: viewportReports.some((v) => v.axeViolations.available),
    axeCritical: viewportReports.reduce((acc, v) => acc + v.axeViolations.critical, 0),
    axeSerious: viewportReports.reduce((acc, v) => acc + v.axeViolations.serious, 0),
    axeModerate: viewportReports.reduce((acc, v) => acc + v.axeViolations.moderate, 0),
    axeMinor: viewportReports.reduce((acc, v) => acc + v.axeViolations.minor, 0),
    failures: allFailures,
    warnings: allWarnings
  };

  return {
    url: targetUrl.toString(),
    passed: viewportReports.every((v) => v.passed),
    checkedAt: new Date().toISOString(),
    playwrightSource,
    axeSource: axeLoaded ? axeLoaded.source : null,
    summary,
    viewports: viewportReports
  };
}
