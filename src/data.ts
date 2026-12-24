import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Resolves the bundled data/ directory reliably from both src/ (vitest) and dist/ (compiled JS).
 */
export function resolveDataDir(): string {
  const candidates = [
    path.resolve(__dirname, "..", "data"),
    path.resolve(process.cwd(), "data")
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, "manifest.json"))) {
      return dir;
    }
  }
  throw new Error(`Could not locate plinta-mcp data directory (checked: ${candidates.join(", ")})`);
}

export interface TermEntry {
  id: string;
  source: string;
  cat: string;
  catLabelEn: string;
  catLabelBg: string;
  level: string | null;
  en: string;
  bg: string;
  defEn: string;
  defBg: string;
  tipEn: string;
  tipBg: string;
  eli5En: string | null;
  eli5Bg: string | null;
}

export interface PromptBlueprint {
  id: string;
  cat: string;
  catLabelEn: string;
  catLabelBg: string;
  titleEn: string;
  titleBg: string;
  whyEn: string;
  whyBg: string;
  prompt: string;
}

export interface PlaybookMeta {
  id: string;
  file: string;
  bytes: number;
  approxTokens: number;
}

export interface DataManifest {
  sourceRepo: string;
  sourceCommit: string;
  syncedAt: string;
  termCount: number;
  promptCount: number;
  playbookCount: number;
  totalPlaybookTokensApprox: number;
  sha256: {
    terms: string;
    prompts: string;
  };
  playbooks: PlaybookMeta[];
}

export interface PlintaCorpus {
  dataDir: string;
  manifest: DataManifest;
  terms: TermEntry[];
  prompts: PromptBlueprint[];
  playbooks: Map<string, { meta: PlaybookMeta; content: string }>;
  categories: Array<{ cat: string; labelEn: string; labelBg: string; count: number }>;
}

let cachedCorpus: PlintaCorpus | null = null;

export function approxTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export function loadCorpus(forceReload = false): PlintaCorpus {
  if (cachedCorpus && !forceReload) return cachedCorpus;

  const dataDir = resolveDataDir();
  const manifest = JSON.parse(
    fs.readFileSync(path.join(dataDir, "manifest.json"), "utf8")
  ) as DataManifest;
  const terms = JSON.parse(
    fs.readFileSync(path.join(dataDir, "terms.json"), "utf8")
  ) as TermEntry[];
  const prompts = JSON.parse(
    fs.readFileSync(path.join(dataDir, "prompts.json"), "utf8")
  ) as PromptBlueprint[];

  const playbooks = new Map<string, { meta: PlaybookMeta; content: string }>();
  for (const meta of manifest.playbooks) {
    const filePath = path.join(dataDir, "playbooks", meta.file);
    const content = fs.readFileSync(filePath, "utf8");
    playbooks.set(meta.id, { meta, content });
  }

  const catMap = new Map<string, { cat: string; labelEn: string; labelBg: string; count: number }>();
  for (const term of terms) {
    const existing = catMap.get(term.cat);
    if (existing) {
      existing.count += 1;
    } else {
      catMap.set(term.cat, {
        cat: term.cat,
        labelEn: term.catLabelEn,
        labelBg: term.catLabelBg,
        count: 1
      });
    }
  }

  const categories = [...catMap.values()].sort((a, b) => b.count - a.count);

  cachedCorpus = {
    dataDir,
    manifest,
    terms,
    prompts,
    playbooks,
    categories
  };
  return cachedCorpus;
}
