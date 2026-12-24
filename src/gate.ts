import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { isSafeChildFile, resolveAllowedDir } from "./security.js";
import { analyzeSlop } from "./slop.js";

export interface GateFinding {
  level: "FAIL" | "WARN";
  file: string;
  rule: string;
  message: string;
  line?: number;
}

export interface GateOptions {
  maxFiles?: number;
  maxFileBytes?: number;
  allowedRoots?: string[];
  includeSlop?: boolean;
}

export interface GateReport {
  targetDir: string;
  filesChecked: number;
  truncated: boolean;
  failCount: number;
  warnCount: number;
  passed: boolean;
  findings: GateFinding[];
}

const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  ".next",
  "dist",
  "build",
  "coverage",
  ".venv",
  "__pycache__"
]);

const SECRET_PATTERNS: Array<{ rule: string; label: string; rx: RegExp }> = [
  { rule: "secret-stripe-live", label: "Stripe live secret key", rx: /\bsk_live_[A-Za-z0-9]{16,}/ },
  { rule: "secret-github-pat", label: "GitHub classic PAT", rx: /\bghp_[A-Za-z0-9]{30,}/ },
  { rule: "secret-google-api", label: "Google API key", rx: /\bAIzaSy[A-Za-z0-9_-]{30,}/ },
  { rule: "secret-openai-proj", label: "OpenAI-style secret key", rx: /\bsk-(?:proj-)?[A-Za-z0-9_-]{28,}/ },
  { rule: "secret-private-key", label: "PEM private key header", rx: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ }
];

function findLineNumber(text: string, index: number): number {
  return text.slice(0, Math.max(0, index)).split("\n").length;
}

function collectFiles(rootDir: string, maxFiles: number): { files: string[]; truncated: boolean } {
  const files: string[] = [];
  let truncated = false;

  const walk = (dir: string) => {
    if (files.length >= maxFiles) {
      truncated = true;
      return;
    }
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (files.length >= maxFiles) {
        truncated = true;
        return;
      }
      if (SKIP_DIRS.has(ent.name)) continue;
      const full = path.join(dir, ent.name);
      if (ent.isSymbolicLink()) continue;
      if (ent.isDirectory()) {
        walk(full);
      } else if (ent.isFile() && isSafeChildFile(full, rootDir)) {
        files.push(full);
      }
    }
  };

  walk(rootDir);
  return { files, truncated };
}

/**
 * Sandboxed deterministic production gate checking HTML semantics/anti-FOUC/a11y,
 * CSS brace balance/GPU animation hygiene, JS syntax (shell: false), secret leakage,
 * and deterministic anti-slop heuristics (`slop-*`).
 * Matched secret strings are NEVER echoed back in findings.
 */
export function runGate(inputDir: string, options: GateOptions = {}): GateReport {
  const targetDir = resolveAllowedDir(inputDir, options.allowedRoots);
  const maxFiles = Math.min(Math.max(options.maxFiles ?? 300, 1), 1000);
  const maxFileBytes = options.maxFileBytes ?? 512 * 1024;
  const includeSlop = options.includeSlop ?? true;

  const { files, truncated } = collectFiles(targetDir, maxFiles);
  const findings: GateFinding[] = [];
  let filesChecked = 0;

  for (const file of files) {
    const ext = path.extname(file).toLowerCase();
    if (![".html", ".css", ".js", ".mjs", ".cjs", ".ts", ".json", ".env"].includes(ext)) {
      continue;
    }

    let stat: fs.Stats;
    try {
      stat = fs.statSync(file);
    } catch {
      continue;
    }
    if (stat.size > maxFileBytes) continue;

    const rel = path.relative(targetDir, file).replace(/\\/g, "/");
    const src = fs.readFileSync(file, "utf8");
    filesChecked += 1;

    // 1. Secret leak scan (never echo matched secret!)
    if (ext !== ".env") {
      for (const sp of SECRET_PATTERNS) {
        const m = sp.rx.exec(src);
        if (m) {
          findings.push({
            level: "FAIL",
            file: rel,
            rule: sp.rule,
            line: findLineNumber(src, m.index),
            message: `Possible hardcoded ${sp.label} detected (redacted).`
          });
        }
      }
    }

    // 2. HTML checks
    if (ext === ".html") {
      const h1Count = (src.match(/<h1\b/gi) ?? []).length;
      if (h1Count !== 1) {
        findings.push({
          level: "WARN",
          file: rel,
          rule: "html-single-h1",
          message: `Expected exactly 1 <h1>, found ${h1Count}.`
        });
      }
      if (!/<meta\s+[^>]*name=["']viewport["']/i.test(src)) {
        findings.push({
          level: "FAIL",
          file: rel,
          rule: "html-viewport",
          message: "Missing <meta name=\"viewport\"> tag."
        });
      }
      if (src.includes("data-theme")) {
        const bootIdx = src.indexOf("data-theme");
        const cssIdx = src.indexOf('rel="stylesheet"');
        if (cssIdx !== -1 && bootIdx > cssIdx) {
          findings.push({
            level: "FAIL",
            file: rel,
            rule: "html-theme-fouc",
            message: "Theme boot script appears after stylesheet link (causes FOUC flash)."
          });
        }
      }
      const imgs = src.matchAll(/<img\b[^>]*>/gi);
      for (const m of imgs) {
        if (!/\balt\s*=/i.test(m[0])) {
          findings.push({
            level: "FAIL",
            file: rel,
            rule: "html-img-alt",
            line: findLineNumber(src, m.index ?? 0),
            message: "Image tag is missing an alt attribute."
          });
        }
      }
    }

    // 3. CSS checks
    if (ext === ".css") {
      const open = (src.match(/\{/g) ?? []).length;
      const close = (src.match(/\}/g) ?? []).length;
      if (open !== close) {
        findings.push({
          level: "FAIL",
          file: rel,
          rule: "css-brace-balance",
          message: `Unbalanced CSS braces ({=${open}, }=${close}).`
        });
      }
      const transAll = /transition\s*:\s*all\b/i.exec(src);
      if (transAll) {
        findings.push({
          level: "WARN",
          file: rel,
          rule: "css-transition-all",
          line: findLineNumber(src, transAll.index),
          message: "Avoid 'transition: all'; animate explicit GPU properties (transform, opacity)."
        });
      }
      const vw100 = /width\s*:\s*100vw\b/i.exec(src);
      if (vw100) {
        findings.push({
          level: "WARN",
          file: rel,
          rule: "css-100vw",
          line: findLineNumber(src, vw100.index),
          message: "Avoid 'width: 100vw' (causes horizontal overflow with classic scrollbars)."
        });
      }
    }

    // 4. JS syntax check (shell: false, bounded timeout)
    if (ext === ".js" || ext === ".mjs" || ext === ".cjs") {
      try {
        execFileSync(process.execPath, ["--check", file], {
          shell: false,
          timeout: 4000,
          stdio: "pipe"
        });
      } catch (err) {
        const stderr =
          err && typeof err === "object" && "stderr" in err && err.stderr
            ? String(err.stderr).trim().split("\n")[0]
            : "Syntax check failed";
        findings.push({
          level: "FAIL",
          file: rel,
          rule: "js-syntax",
          message: `JS syntax error: ${stderr}`
        });
      }
    }

    // 5. Deterministic anti-slop heuristics (WARN)
    if (includeSlop) {
      const slopFindings = analyzeSlop(rel, ext, src);
      for (const sf of slopFindings) {
        findings.push(sf);
      }
    }
  }

  const failCount = findings.filter((f) => f.level === "FAIL").length;
  const warnCount = findings.filter((f) => f.level === "WARN").length;

  return {
    targetDir,
    filesChecked,
    truncated,
    failCount,
    warnCount,
    passed: failCount === 0,
    findings
  };
}
