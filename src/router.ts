import fs from "node:fs";
import path from "node:path";
import type { PlintaCorpus } from "./data.js";
import { resolveAllowedDir } from "./security.js";

export interface PlaybookRule {
  id: string;
  file: string;
  name: string;
  pattern: string;
}

/**
 * Deterministic routing rules for all 13 Plinta playbooks.
 * Supports both English and common Bulgarian intent keywords without spending LLM tokens on routing.
 */
export const PLAYBOOK_RULES: PlaybookRule[] = [
  {
    id: "01",
    file: "01-art-direction-and-history.md",
    name: "Art Direction & Design History",
    pattern:
      "art|history|bauhaus|swiss|brutalis|wabi|deco|nouveau|memphis|renaissance|vitruv|rams|sketch|perspective|chiaroscuro|composition|architect|editorial|aesthetic|style|brand|visual identity|gallery|арт|история|баухаус|швейцарск|композиция|стил|бранд|естетик"
  },
  {
    id: "02",
    file: "02-design-systems-and-ui.md",
    name: "Design Systems & Zero-FOUC UI",
    pattern:
      "website|landing|hero|ui|ux|design|color|palette|oklch|font|typo|dark mode|light mode|theme|fouc|mobile|390|wcag|contrast|a11y|accessible|radius|card|layout|grid|navbar|footer|redesign|portfolio|dashboard|сайт|дизайн|цвят|палитра|шрифт|тъмна тема|светла тема|достъпност|мобил"
  },
  {
    id: "03",
    file: "03-motion-and-3d.md",
    name: "60fps Motion, GSAP & 3D",
    pattern:
      "animat|motion|scroll|gsap|lenis|framer|3d|three|r3f|webgl|shader|glb|blender|hover|micro-?inter|transition|splittext|flip|spring|easing|parallax|анимац|скрол|паралакс|преход|шейдър"
  },
  {
    id: "04",
    file: "04-frontend-frameworks.md",
    name: "Next.js, React, Astro & Tailwind v4",
    pattern:
      "next\\.?js|react|tailwind|astro|shadcn|radix|ssr|rsc|hydration|app router|component|vue|svelte|vite|typescript|компонент|тайпскрипт"
  },
  {
    id: "05",
    file: "05-backend-and-databases.md",
    name: "Backend APIs, Postgres, Cache & Payments",
    pattern:
      "backend|api|rest|graphql|database|db|postgres|sql|prisma|drizzle|redis|cache|queue|worker|stripe|payment|checkout|subscription|webhook|email|resend|zod|n\\+1|pagination|scale|бекенд|база данни|кеш|плащан|опашк|абонамент"
  },
  {
    id: "06",
    file: "06-security-and-auth.md",
    name: "Auth, RLS, OWASP & Security Headers",
    pattern:
      "auth|login|signup|oauth|jwt|session|supabase|rls|security|cors|csp|hsts|header|owasp|xss|sqli|csrf|idor|rate limit|secret|env|encrypt|crypto|permission|role|сигурност|вход|парол|автентикац|крипт|права"
  },
  {
    id: "07",
    file: "07-seo-aio-geo.md",
    name: "SEO, AIO, GEO & JSON-LD",
    pattern:
      "seo|aio|geo|google|rank|chatgpt|perplexity|schema|json-ld|sitemap|robots|llms\\.txt|open graph|meta|canonical|citation|search|sxo|сео|класиране|гугъл|търсачк|структурирани данни"
  },
  {
    id: "08",
    file: "08-debugging-and-perf.md",
    name: "Root Debugging & Core Web Vitals",
    pattern:
      "bug|fix|error|crash|debug|slow|speed|lcp|inp|cls|vitals|flash|flicker|memory leak|broken|overflow|stack trace|profil|perf|бъг|грешка|бавен|скорост|примигв|краш|деклар"
  },
  {
    id: "09",
    file: "09-testing-and-launch.md",
    name: "Playwright, CI/CD & Zero-Downtime Deploy",
    pattern:
      "test|playwright|vitest|jest|ci|cd|github action|docker|deploy|vercel|cloudflare|dns|ssl|domain|launch|ship|production|monitor|rollback|health|тест|докер|деплой|домейн|пускане"
  },
  {
    id: "10",
    file: "10-local-first-web-tools.md",
    name: "Local-First Browser Tools & Offline PWA",
    pattern:
      "local-?first|offline|pwa|service worker|indexeddb|canvas|web crypto|web audio|mediarecorder|pdf|image compress|tool|generator|calculator|converter|client-side|wasm|dropzone|офлайн|калкулатор|конвертор|инструмент"
  },
  {
    id: "11",
    file: "11-copywriting-and-i18n.md",
    name: "Copywriting, Anti-Slop Prose & i18n",
    pattern:
      "copy|copywrit|headline|microcopy|i18n|translat|language|locale|rtl|slop|tone|voice|readme|docs|текст|заглавие|превод|език|копирайтинг"
  },
  {
    id: "12",
    file: "12-routing-and-modes.md",
    name: "Steering Modes (Build/Audit/Polish/Teach)",
    pattern:
      "\\/?audit|\\/?polish|\\/?bolder|\\/?quieter|\\/?harden|\\/?optimize|\\/?teach|\\/?ship|critique|review|explain|eli5|newbie|beginner|tutorial|одит|ревю|обясни|урок|полиране"
  },
  {
    id: "13",
    file: "13-motion-editorial-anti-slop.md",
    name: "Motion-First Editorial & Anti-Slop Web Craft",
    pattern:
      "motionsites|motion-?first|kinetic|anti-?slop|ai slop|editorial motion|choreograph|scrollytelling|awwwards|single-?clock|prefers-reduced-motion|reduced-?motion|hero motion|kinetic typography|anti-generic|кинетич|анти-?слоп|хореограф"
  }
];

export function detectWorkspaceStack(workspaceDir?: string, allowedRoots?: string[]): string[] {
  if (!workspaceDir) return [];
  const safeDir = resolveAllowedDir(workspaceDir, allowedRoots);
  const stack: string[] = [];
  const has = (f: string) => fs.existsSync(path.join(safeDir, f));

  if (has("package.json")) {
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(safeDir, "package.json"), "utf8")) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
      if (deps.next) stack.push("Next.js");
      if (deps.react) stack.push("React");
      if (deps.svelte || deps["@sveltejs/kit"]) stack.push("Svelte");
      if (deps.astro) stack.push("Astro");
      if (deps.tailwindcss) stack.push("Tailwind CSS");
      if (deps.gsap) stack.push("GSAP");
      if (deps.three) stack.push("Three.js");
      if (deps["@supabase/supabase-js"]) stack.push("Supabase");
      if (deps.stripe) stack.push("Stripe");
      if (deps["@playwright/test"]) stack.push("Playwright");
      if (deps.vitest) stack.push("Vitest");
      if (deps["@modelcontextprotocol/sdk"]) stack.push("MCP SDK");
    } catch {
      // Ignore malformed package.json
    }
  }
  if (has("index.html") && stack.length === 0) stack.push("Static HTML/CSS/JS");
  if (has("manifest.webmanifest") || has("sw.js")) stack.push("Offline PWA");
  if (has("Dockerfile")) stack.push("Docker");
  if (has("pyproject.toml") || has("requirements.txt")) stack.push("Python");
  return stack;
}

export interface RoutedPlaybook {
  id: string;
  name: string;
  file: string;
  approxTokens: number;
  matched: string[];
  content?: string;
}

export interface RouteResult {
  prompt: string;
  detectedStack: string[];
  playbooksToLoad: RoutedPlaybook[];
  budget: {
    selectedTokensApprox: number;
    fullCorpusTokensApprox: number;
    tokensSavedApprox: number;
    savingsPercent: number;
  };
}

export function routePrompt(
  corpus: PlintaCorpus,
  prompt: string,
  options: {
    workspaceDir?: string;
    maxPlaybooks?: number;
    includeContent?: boolean;
    allowedRoots?: string[];
  } = {}
): RouteResult {
  const maxPlaybooks = Math.min(Math.max(options.maxPlaybooks ?? 3, 1), 5);
  const detectedStack = detectWorkspaceStack(options.workspaceDir, options.allowedRoots);

  const scored = PLAYBOOK_RULES.map((rule) => {
    const rx = new RegExp(`(?:^|[^\\p{L}\\p{N}])(${rule.pattern})`, "giu");
    const hits: string[] = [];
    let match: RegExpExecArray | null;
    while ((match = rx.exec(prompt)) !== null) {
      if (match[1]) hits.push(match[1].toLowerCase());
    }
    return { rule, score: hits.length, matched: [...new Set(hits)] };
  })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.rule.id.localeCompare(b.rule.id));

  let chosen = scored.slice(0, maxPlaybooks);
  if (chosen.length === 0) {
    // Safe default pair when intent is broad: UI Design Systems + Debugging/Perf
    const defaultRules = [PLAYBOOK_RULES[1]!, PLAYBOOK_RULES[7]!];
    chosen = defaultRules.slice(0, maxPlaybooks).map((rule) => ({
      rule,
      score: 1,
      matched: ["default"]
    }));
  }

  const playbooksToLoad: RoutedPlaybook[] = chosen.map(({ rule, matched }) => {
    const entry = corpus.playbooks.get(rule.id);
    const tokens = entry?.meta.approxTokens ?? 0;
    const item: RoutedPlaybook = {
      id: rule.id,
      name: rule.name,
      file: rule.file,
      approxTokens: tokens,
      matched
    };
    if (options.includeContent && entry) {
      item.content = entry.content;
    }
    return item;
  });

  const fullCorpusTokensApprox = corpus.manifest.totalPlaybookTokensApprox;
  const selectedTokensApprox = playbooksToLoad.reduce((sum, p) => sum + p.approxTokens, 0);
  const tokensSavedApprox = Math.max(0, fullCorpusTokensApprox - selectedTokensApprox);
  const savingsPercent =
    fullCorpusTokensApprox > 0 ? Math.round((tokensSavedApprox / fullCorpusTokensApprox) * 100) : 0;

  return {
    prompt,
    detectedStack,
    playbooksToLoad,
    budget: {
      selectedTokensApprox,
      fullCorpusTokensApprox,
      tokensSavedApprox,
      savingsPercent
    }
  };
}
