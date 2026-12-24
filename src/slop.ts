import type { GateFinding } from "./gate.js";

export interface SlopRuleMeta {
  id: string;
  level: "WARN";
  appliesTo: readonly string[];
  description: string;
}

/**
 * Documented catalog of deterministic anti-slop heuristics.
 * Every rule emits WARN (never hard FAIL) and supports an explicit inline opt-out
 * comment (`plinta-allow: <rule-id>` or `plinta-allow: all`) for deliberate choices.
 */
export const SLOP_RULES: readonly SlopRuleMeta[] = [
  {
    id: "slop-ui-dash",
    level: "WARN",
    appliesTo: [".html"],
    description:
      "Flags em-dashes (—) and non-numeric en-dashes (–) inside visible UI headings (h1-h6), buttons, and nav elements."
  },
  {
    id: "slop-purple-neon-blob",
    level: "WARN",
    appliesTo: [".css", ".html"],
    description:
      "Flags unrequested purple/violet neon gradient or large blurred glow-blob CSS patterns commonly produced by generic AI templates."
  },
  {
    id: "slop-reduced-motion",
    level: "WARN",
    appliesTo: [".css"],
    description:
      "Flags CSS stylesheets defining @keyframes or active transition declarations without a matching @media (prefers-reduced-motion: reduce) guard."
  },
  {
    id: "slop-generic-card-grid",
    level: "WARN",
    appliesTo: [".html"],
    description:
      "Flags blatant generic 3-equal icon-card boilerplate sections combining 3-column card grid markers with repetitive AI cliché copy or decorative emoji icons."
  }
];

function findLineNumber(text: string, index: number): number {
  return text.slice(0, Math.max(0, index)).split("\n").length;
}

/**
 * Replaces matched spans with spaces while preserving newline positions
 * so line numbers computed from offsets stay exact.
 */
function maskPreservingNewlines(text: string, pattern: RegExp): string {
  return text.replace(pattern, (match) => match.replace(/[^\n]/g, " "));
}

function isRuleAllowed(content: string, ruleId: string): boolean {
  const escaped = ruleId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`plinta-allow\\s*:\\s*(?:all|[^\\n*]*\\b${escaped}\\b)`, "i").test(content);
}

// Common Tailwind / SaaS-template neon purple, violet, indigo, and fuchsia hexes
const PURPLE_NEON_HEX_RX =
  /#(?:6366f1|4f46e5|7c3aed|6d28d9|5b21b6|8b5cf6|a855f7|9333ea|7e22ce|c084fc|c026d3|d946ef|a21caf|818cf8|9945ff|7b2ff7|8a2be2|a855ff|b026ff)\b/i;

// Named / functional purple-violet neon hues (e.g. hsl(255..305, >=55%, 40..75%), rgb indigo/violet/purple/fuchsia)
const PURPLE_FUNC_RX =
  /\b(?:blueviolet|darkviolet|mediumpurple|mediumorchid)\b|hsla?\(\s*(?:2[5-9]\d|30\d)(?:deg)?\s*[,\s]\s*(?:[5-9]\d|100)%\s*[,\s]\s*(?:[4-7]\d)%|rgba?\(\s*(?:7[5-9]|[89]\d|1\d\d|2[01]\d)\s*[,\s]\s*(?:[3-9]\d|1[0-2]\d)\s*[,\s]\s*(?:2[1-5]\d)\b/i;

const GRADIENT_DECL_RX = /\b(?:linear|radial|conic)-gradient\s*\((?:[^();{}]|\([^()]*\))*\)/gi;
const LARGE_BLUR_RX = /filter\s*:\s*[^;{}]*blur\(\s*(?:[4-9]\d|\d{3,})(?:\.\d+)?px\s*\)/i;
const GLOW_SHADOW_RX = /box-shadow\s*:\s*[^;{}]*(?:0\s+0\s+(?:[2-9]\d|\d{3,})px)/i;

function hasPurpleNeonColor(snippet: string): boolean {
  return PURPLE_NEON_HEX_RX.test(snippet) || PURPLE_FUNC_RX.test(snippet);
}

function checkUiDashes(fileRel: string, content: string, findings: GateFinding[]): void {
  if (isRuleAllowed(content, "slop-ui-dash")) return;

  // Mask comments, script blocks, and style blocks without shifting line numbers
  let masked = maskPreservingNewlines(content, /<!--[\s\S]*?-->/g);
  masked = maskPreservingNewlines(masked, /<script\b[^>]*>[\s\S]*?<\/script>/gi);
  masked = maskPreservingNewlines(masked, /<style\b[^>]*>[\s\S]*?<\/style>/gi);

  const uiTagRx = /<(button|h[1-6]|nav)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  const reportedLines = new Set<number>();

  for (const match of masked.matchAll(uiTagRx)) {
    const tag = (match[1] ?? "").toLowerCase();
    const innerRaw = match[2] ?? "";
    const tagStart = match.index ?? 0;

    // Strip nested tags while keeping newlines so line numbers remain accurate
    const visibleText = maskPreservingNewlines(innerRaw, /<[^>]+>/g);

    // Match em-dash always, or en-dash when NOT part of a numeric range like 2024–2026 or 9:00–17:00
    const emDashRx = /(?:—|&mdash;|&#8212;|&#x2014;)/i;
    const enDashRx = /(?:–|&ndash;|&#8211;|&#x2013;)/gi;

    let dashOffset = -1;
    let dashKind = "em-dash";

    const emMatch = emDashRx.exec(visibleText);
    if (emMatch) {
      dashOffset = emMatch.index;
      dashKind = "em-dash (—)";
    } else {
      for (const enMatch of visibleText.matchAll(enDashRx)) {
        const idx = enMatch.index ?? 0;
        const before = visibleText.slice(Math.max(0, idx - 2), idx);
        const after = visibleText.slice(idx + enMatch[0].length, idx + enMatch[0].length + 2);
        const isNumericRange = /\d\s*$/.test(before) && /^\s*\d/.test(after);
        if (!isNumericRange) {
          dashOffset = idx;
          dashKind = "en-dash (–)";
          break;
        }
      }
    }

    if (dashOffset === -1) continue;

    // Compute exact line inside original content
    const openTagEnd = match[0].indexOf(">") + 1;
    const line = findLineNumber(content, tagStart + openTagEnd + dashOffset);
    if (reportedLines.has(line)) continue;
    reportedLines.add(line);

    findings.push({
      level: "WARN",
      file: fileRel,
      rule: "slop-ui-dash",
      line,
      message: `Avoid ${dashKind} inside visible <${tag}> UI copy; use plain punctuation or concise phrasing.`
    });
  }
}

function checkPurpleNeonBlobInCss(
  fileRel: string,
  cssSource: string,
  lineOffset: number,
  fullContent: string,
  findings: GateFinding[]
): void {
  if (isRuleAllowed(fullContent, "slop-purple-neon-blob")) return;

  const masked = maskPreservingNewlines(cssSource, /\/\*[\s\S]*?\*\//g);
  const reportedLines = new Set<number>();

  // 1. Purple/violet neon gradient declarations (linear/radial/conic)
  for (const grad of masked.matchAll(GRADIENT_DECL_RX)) {
    const snippet = grad[0];
    if (!hasPurpleNeonColor(snippet)) continue;
    const line = lineOffset + findLineNumber(cssSource, grad.index ?? 0) - 1;
    if (reportedLines.has(line)) continue;
    reportedLines.add(line);
    findings.push({
      level: "WARN",
      file: fileRel,
      rule: "slop-purple-neon-blob",
      line,
      message:
        "Unrequested purple/violet neon gradient detected; verify brand intent or opt out with /* plinta-allow: slop-purple-neon-blob */."
    });
  }

  // 2. Purple/violet blurred glow blobs inside a CSS rule block
  const blockRx = /\{([^{}]*)\}/g;
  for (const block of masked.matchAll(blockRx)) {
    const body = block[1] ?? "";
    if (!hasPurpleNeonColor(body)) continue;
    if (!LARGE_BLUR_RX.test(body) && !GLOW_SHADOW_RX.test(body)) continue;
    const line = lineOffset + findLineNumber(cssSource, block.index ?? 0) - 1;
    if (reportedLines.has(line)) continue;
    reportedLines.add(line);
    findings.push({
      level: "WARN",
      file: fileRel,
      rule: "slop-purple-neon-blob",
      line,
      message:
        "Purple/violet blurred neon blob or glow shadow detected; replace with intentional art direction or opt out with /* plinta-allow: slop-purple-neon-blob */."
    });
  }
}

function checkReducedMotion(fileRel: string, content: string, findings: GateFinding[]): void {
  if (isRuleAllowed(content, "slop-reduced-motion")) return;

  const masked = maskPreservingNewlines(content, /\/\*[\s\S]*?\*\//g);
  const hasReducedMotionMedia = /@media[^{]*prefers-reduced-motion\s*:\s*reduce\b/i.test(masked);
  if (hasReducedMotionMedia) return;

  // Detect @keyframes or active transition declarations (ignoring `transition: none`)
  const keyframesMatch = /@keyframes\s+[A-Za-z_-]/i.exec(masked);
  let activeTransitionIdx = -1;
  const transitionRx = /\btransition\s*:\s*([^;{}]+)/gi;
  for (const m of masked.matchAll(transitionRx)) {
    const val = (m[1] ?? "").trim().toLowerCase();
    if (val && val !== "none" && val !== "initial" && val !== "inherit" && val !== "unset") {
      activeTransitionIdx = m.index ?? 0;
      break;
    }
  }

  if (!keyframesMatch && activeTransitionIdx === -1) return;

  const firstIdx =
    keyframesMatch && activeTransitionIdx !== -1
      ? Math.min(keyframesMatch.index, activeTransitionIdx)
      : keyframesMatch
        ? keyframesMatch.index
        : activeTransitionIdx;

  findings.push({
    level: "WARN",
    file: fileRel,
    rule: "slop-reduced-motion",
    line: findLineNumber(content, firstIdx),
    message:
      "CSS defines @keyframes or transitions without an @media (prefers-reduced-motion: reduce) fallback."
  });
}

const SLOP_CLICHE_PATTERNS: readonly RegExp[] = [
  /\b(?:lightning|blazing)[- ]fast\b/i,
  /\bseamless(?:ly)?\s+integration\b/i,
  /\benterprise[- ]grade\b/i,
  /\bnext[- ]generation\b/i,
  /\bai[- ]powered\b/i,
  /\bsupercharge\s+your\b/i,
  /\belevate\s+your\b/i,
  /\bunlock\s+the\s+power\b/i,
  /\brevolutionize\s+your\b/i,
  /\bcutting[- ]edge\b/i,
  /\bbank[- ]grade\s+security\b/i
];

const SLOP_CARD_EMOJI_RX = /[🚀✨⚡🔒💡🎯🔥🤖]/gu;

function checkGenericCardGrid(fileRel: string, content: string, findings: GateFinding[]): void {
  if (isRuleAllowed(content, "slop-generic-card-grid")) return;

  let masked = maskPreservingNewlines(content, /<!--[\s\S]*?-->/g);
  masked = maskPreservingNewlines(masked, /<script\b[^>]*>[\s\S]*?<\/script>/gi);
  masked = maskPreservingNewlines(masked, /<style\b[^>]*>[\s\S]*?<\/style>/gi);

  // Signal A: explicit 3-column feature/card grid container or 3+ feature/icon cards
  const gridMarkerMatch =
    /\b(?:grid-cols-3|features?-grid|cards?-grid|benefits?-grid|services?-grid)\b|grid-template-columns\s*:\s*repeat\(\s*3\s*,\s*(?:1fr|minmax\()/i.exec(
      masked
    );
  const cardMatches = [...masked.matchAll(/class\s*=\s*["'][^"']*\b(?:feature|benefit|icon|service)-card\b[^"']*["']/gi)];

  if (!gridMarkerMatch && cardMatches.length < 3) return;

  // Signal B (blatant boilerplate confirmation): either >= 2 AI-slop cliché phrases
  // OR >= 3 icon wrappers / decorative AI-template emojis alongside >= 3 card elements
  const visibleText = masked.replace(/<[^>]+>/g, " ");
  let clicheHits = 0;
  for (const rx of SLOP_CLICHE_PATTERNS) {
    if (rx.test(visibleText)) clicheHits += 1;
  }

  const iconWrapperCount = (
    masked.match(/class\s*=\s*["'][^"']*\b(?:card-icon|feature-icon|icon-box|icon-circle|icon-wrapper)\b[^"']*["']/gi) ??
    []
  ).length;
  const emojiCount = (visibleText.match(SLOP_CARD_EMOJI_RX) ?? []).length;

  const isBlatant =
    clicheHits >= 2 ||
    (cardMatches.length >= 3 && (iconWrapperCount >= 3 || emojiCount >= 3)) ||
    (Boolean(gridMarkerMatch) && iconWrapperCount >= 3 && emojiCount >= 3);

  if (!isBlatant) return;

  const anchorIdx = gridMarkerMatch ? gridMarkerMatch.index : (cardMatches[0]?.index ?? 0);
  findings.push({
    level: "WARN",
    file: fileRel,
    rule: "slop-generic-card-grid",
    line: findLineNumber(content, anchorIdx),
    message:
      "Blatant generic 3-equal icon-card boilerplate detected (repetitive feature-card grid with cliché copy or decorative emojis)."
  });
}

/**
 * Pure deterministic anti-slop heuristic analyzer.
 * Accepts a workspace-relative path, file extension (with or without leading dot), and UTF-8 source text.
 */
export function analyzeSlop(fileRel: string, ext: string, content: string): GateFinding[] {
  const normExt = ext.toLowerCase().startsWith(".") ? ext.toLowerCase() : `.${ext.toLowerCase()}`;
  const findings: GateFinding[] = [];

  if (normExt === ".html" || normExt === ".htm") {
    checkUiDashes(fileRel, content, findings);
    checkGenericCardGrid(fileRel, content, findings);

    // Also inspect inline <style> blocks inside HTML for purple neon blobs
    const styleRx = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
    for (const styleMatch of content.matchAll(styleRx)) {
      const cssBody = styleMatch[1] ?? "";
      const openEnd = styleMatch[0].indexOf(">") + 1;
      const startLine = findLineNumber(content, (styleMatch.index ?? 0) + openEnd);
      checkPurpleNeonBlobInCss(fileRel, cssBody, startLine, content, findings);
    }
  } else if (normExt === ".css") {
    checkPurpleNeonBlobInCss(fileRel, content, 1, content, findings);
    checkReducedMotion(fileRel, content, findings);
  }

  return findings;
}
