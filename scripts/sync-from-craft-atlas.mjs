#!/usr/bin/env node
/**
 * Extracts compact, normalized JSON + Markdown snapshots from a local Plinta (Craft Atlas) checkout.
 * Runs inside an isolated Node vm context (no browser globals, no filesystem access inside evaluated JS).
 *
 * Usage: node scripts/sync-from-craft-atlas.mjs [path-to-plinta]
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const srcRoot = path.resolve(process.argv[2] || "D:\\Plinta");
const dataDir = path.join(repoRoot, "data");
const playbooksOut = path.join(dataDir, "playbooks");

const termsBundlePath = path.join(srcRoot, "js", "plinta-terms.js");
const promptsPath = path.join(srcRoot, "js", "data-prompts.js");
const playbooksSrc = path.join(srcRoot, "skills", "plinta", "references");

for (const p of [termsBundlePath, promptsPath, playbooksSrc]) {
  if (!fs.existsSync(p)) {
    throw new Error(`Required Craft Atlas source path not found: ${p}`);
  }
}

fs.mkdirSync(playbooksOut, { recursive: true });

const ctx = { window: {} };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(termsBundlePath, "utf8"), ctx, { timeout: 5000 });
vm.runInContext(fs.readFileSync(promptsPath, "utf8"), ctx, { timeout: 5000 });

const TERM_ARRAYS = [
  "CRAFT_TERMS",
  "CRAFT_AI_TERMS",
  "CRAFT_EXPANDED_TERMS",
  "CRAFT_DEEP_TERMS",
  "CRAFT_2026_TERMS",
  "CRAFT_STACK_TERMS",
  "CRAFT_BACKEND_TERMS",
  "CRAFT_DEVOPS_TERMS",
  "CRAFT_AIENG_TERMS",
  "CRAFT_ART_ARCH_TERMS"
];

const seen = new Set();
const terms = [];

for (const key of TERM_ARRAYS) {
  const arr = ctx.window[key];
  if (!Array.isArray(arr)) continue;
  for (const raw of arr) {
    if (!raw || typeof raw !== "object" || !raw.id) continue;
    const id = String(raw.id);
    if (seen.has(id)) continue;
    seen.add(id);
    terms.push({
      id,
      source: key,
      cat: String(raw.cat || "general"),
      catLabelEn: String(raw.catLabelEn || raw.cat || ""),
      catLabelBg: String(raw.catLabelBg || raw.cat || ""),
      level: raw.level ? String(raw.level) : null,
      en: String(raw.en || ""),
      bg: String(raw.bg || ""),
      defEn: String(raw.defEn || ""),
      defBg: String(raw.defBg || ""),
      tipEn: String(raw.tipEn || ""),
      tipBg: String(raw.tipBg || ""),
      eli5En: raw.eli5En ? String(raw.eli5En) : null,
      eli5Bg: raw.eli5Bg ? String(raw.eli5Bg) : null
    });
  }
}

const promptsRaw = Array.isArray(ctx.window.CRAFT_PROMPTS) ? ctx.window.CRAFT_PROMPTS : [];
const prompts = promptsRaw.map((p) => ({
  id: String(p.id || ""),
  cat: String(p.cat || "general"),
  catLabelEn: String(p.catLabelEn || ""),
  catLabelBg: String(p.catLabelBg || ""),
  titleEn: String(p.titleEn || ""),
  titleBg: String(p.titleBg || ""),
  whyEn: String(p.whyEn || ""),
  whyBg: String(p.whyBg || ""),
  prompt: String(p.prompt || "")
}));

// Copy playbooks cleanly
const playbookFiles = fs
  .readdirSync(playbooksSrc)
  .filter((f) => /^\d{2}-.+\.md$/.test(f))
  .sort();

const playbooks = [];
for (const file of playbookFiles) {
  const src = path.join(playbooksSrc, file);
  const dst = path.join(playbooksOut, file);
  const content = fs.readFileSync(src, "utf8").replace(/\r\n/g, "\n");
  fs.writeFileSync(dst, content, "utf8");
  playbooks.push({
    id: file.slice(0, 2),
    file,
    bytes: Buffer.byteLength(content, "utf8"),
    approxTokens: Math.ceil(content.length / 4)
  });
}

let sourceCommit = "unknown";
try {
  sourceCommit = execFileSync("git", ["-C", srcRoot, "rev-parse", "--short", "HEAD"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"]
  }).trim();
} catch {}

const termsJson = JSON.stringify(terms, null, 2) + "\n";
const promptsJson = JSON.stringify(prompts, null, 2) + "\n";
fs.writeFileSync(path.join(dataDir, "terms.json"), termsJson, "utf8");
fs.writeFileSync(path.join(dataDir, "prompts.json"), promptsJson, "utf8");

const manifest = {
  sourceRepo: "https://github.com/tanev-design/plinta",
  sourceCommit,
  syncedAt: new Date().toISOString(),
  termCount: terms.length,
  promptCount: prompts.length,
  playbookCount: playbooks.length,
  totalPlaybookTokensApprox: playbooks.reduce((sum, p) => sum + p.approxTokens, 0),
  sha256: {
    terms: crypto.createHash("sha256").update(termsJson).digest("hex"),
    prompts: crypto.createHash("sha256").update(promptsJson).digest("hex")
  },
  playbooks
};
fs.writeFileSync(path.join(dataDir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");

console.log(
  `Synced ${terms.length} terms, ${prompts.length} prompts, ${playbooks.length} playbooks (source commit: ${sourceCommit}).`
);
