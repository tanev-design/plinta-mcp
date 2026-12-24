import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runGate } from "../src/gate.js";
import { SLOP_RULES, analyzeSlop } from "../src/slop.js";

const tmpDirs: string[] = [];

function makeTmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "plinta-gate-"));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tmpDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("runGate", () => {
  it("passes cleanly on valid HTML/CSS/JS inside sandbox", () => {
    const dir = makeTmpDir();
    fs.writeFileSync(
      path.join(dir, "index.html"),
      '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">' +
        '<script>document.documentElement.dataset.theme="light"</script>' +
        '<link rel="stylesheet" href="style.css"></head><body><h1>Title</h1><img src="a.jpg" alt="Photo"></body></html>'
    );
    fs.writeFileSync(
      path.join(dir, "style.css"),
      "body { color: #111; transition: opacity 200ms ease; }\n" +
        "@media (prefers-reduced-motion: reduce) { body { transition: none; } }\n"
    );
    fs.writeFileSync(path.join(dir, "app.js"), "export const ok = (x) => x + 1;\n");

    const report = runGate(dir, { allowedRoots: [dir] });
    expect(report.passed).toBe(true);
    expect(report.failCount).toBe(0);
    expect(report.warnCount).toBe(0);
    expect(report.filesChecked).toBe(3);
  });

  it("catches FOUC theme boot, missing alt, unbalanced CSS, transition:all, JS syntax, and redacts secrets", () => {
    const dir = makeTmpDir();
    fs.writeFileSync(
      path.join(dir, "bad.html"),
      '<html><head><link rel="stylesheet" href="bad.css"><script>document.documentElement.setAttribute("data-theme","dark")</script></head>' +
        '<body><h1>One</h1><h1>Two</h1><img src="x.png"></body></html>'
    );
    fs.writeFileSync(path.join(dir, "bad.css"), "a { transition: all 0.2s; width: 100vw; ");
    // Built dynamically so source scanners never flag a synthetic test literal
    const fakeSecret = ["sk", "live", "ABCDEFGHIJKLMNOPQRSTUV1234"].join("_");
    fs.writeFileSync(path.join(dir, "broken.js"), `const secret = "${fakeSecret}"; function ( {`);

    const report = runGate(dir, { allowedRoots: [dir] });
    expect(report.passed).toBe(false);
    const rules = report.findings.map((f) => f.rule);
    expect(rules).toContain("html-viewport");
    expect(rules).toContain("html-theme-fouc");
    expect(rules).toContain("html-img-alt");
    expect(rules).toContain("html-single-h1");
    expect(rules).toContain("css-brace-balance");
    expect(rules).toContain("css-transition-all");
    expect(rules).toContain("css-100vw");
    expect(rules).toContain("slop-reduced-motion");
    expect(rules).toContain("js-syntax");
    expect(rules).toContain("secret-stripe-live");

    // Verify raw secret value is NEVER leaked in report output
    expect(JSON.stringify(report)).not.toContain(fakeSecret);
  });

  it("blocks path traversal outside allowedRoots", () => {
    const allowed = makeTmpDir();
    const secretOutside = makeTmpDir();

    expect(() => runGate(secretOutside, { allowedRoots: [allowed] })).toThrow(/Access denied/i);
    expect(() => runGate(path.join(allowed, ".."), { allowedRoots: [allowed] })).toThrow(/Access denied/i);
  });

  it("integrates slop-* rules into runGate as WARN findings while keeping passed=true when no FAILs exist", () => {
    const dir = makeTmpDir();
    fs.writeFileSync(
      path.join(dir, "index.html"),
      '<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head>' +
        "<body>" +
        '<nav><a href="#about">Studio – Work</a></nav>' +
        "<h1>Build faster — ship smarter</h1>" +
        '<section class="features-grid">' +
        '  <div class="feature-card"><span class="feature-icon">⚡</span><h2>Lightning Fast</h2></div>' +
        '  <div class="feature-card"><span class="feature-icon">🔒</span><h2>Enterprise-Grade Security</h2></div>' +
        '  <div class="feature-card"><span class="feature-icon">✨</span><h2>Seamless Integration</h2></div>' +
        "</section>" +
        "</body></html>"
    );
    fs.writeFileSync(
      path.join(dir, "styles.css"),
      ".hero-glow {\n" +
        "  background: linear-gradient(135deg, #6366f1, #a855f7, #ec4899);\n" +
        "  filter: blur(80px);\n" +
        "  animation: pulse 3s infinite;\n" +
        "}\n" +
        "@keyframes pulse { from { opacity: 0.6; } to { opacity: 1; } }\n"
    );

    const report = runGate(dir, { allowedRoots: [dir] });
    expect(report.passed).toBe(true);
    expect(report.failCount).toBe(0);
    expect(report.warnCount).toBeGreaterThanOrEqual(4);

    const rules = report.findings.map((f) => f.rule);
    expect(rules).toContain("slop-ui-dash");
    expect(rules).toContain("slop-generic-card-grid");
    expect(rules).toContain("slop-purple-neon-blob");
    expect(rules).toContain("slop-reduced-motion");
    expect(report.findings.every((f) => f.level === "WARN")).toBe(true);
  });

  it("allows disabling slop heuristics via includeSlop: false", () => {
    const dir = makeTmpDir();
    fs.writeFileSync(
      path.join(dir, "index.html"),
      '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head>' +
        "<body><h1>Build — Faster</h1></body></html>"
    );

    const report = runGate(dir, { allowedRoots: [dir], includeSlop: false });
    expect(report.findings.filter((f) => f.rule.startsWith("slop-"))).toHaveLength(0);
  });
});

describe("analyzeSlop heuristics & false-positive guardrails", () => {
  it("documents all slop-* rules", () => {
    expect(SLOP_RULES.map((r) => r.id)).toEqual([
      "slop-ui-dash",
      "slop-purple-neon-blob",
      "slop-reduced-motion",
      "slop-generic-card-grid"
    ]);
  });

  it("flags em/en dashes in buttons/headings/nav but ignores numeric ranges, paragraphs, comments, and scripts", () => {
    const cleanHtml = `
      <!doctype html>
      <html>
        <body>
          <!-- Ignore em-dash — inside comment -->
          <script>const label = "Not visible — JS string";</script>
          <h1>2024–2026 Architecture Archive</h1>
          <p>Editorial prose may naturally contain an em-dash — without triggering UI warnings.</p>
          <button>Start trial</button>
        </body>
      </html>
    `;
    expect(analyzeSlop("clean.html", ".html", cleanHtml)).toEqual([]);

    const sloppyHtml = `
      <nav><a href="/work">Work</a></nav>
      <button>Explore — Free</button>
      <h2>Design &ndash; Engineering</h2>
    `;
    const findings = analyzeSlop("sloppy.html", "html", sloppyHtml);
    expect(findings.filter((f) => f.rule === "slop-ui-dash")).toHaveLength(2);
    expect(findings[0]?.line).toBe(3);
    expect(findings[1]?.line).toBe(4);
  });

  it("flags unrequested purple/violet neon gradients and blurred blobs without false-positiving on plain colors or opt-out", () => {
    const plainCss = `
      a:visited { color: #551a8b; }
      body { background: linear-gradient(180deg, #faf8f5, #eee9df); }
    `;
    expect(analyzeSlop("plain.css", ".css", plainCss)).toEqual([]);

    const optedOutCss = `
      /* plinta-allow: slop-purple-neon-blob */
      .brand { background: radial-gradient(circle, #7c3aed, #a855f7); filter: blur(90px); }
    `;
    expect(analyzeSlop("brand.css", ".css", optedOutCss)).toEqual([]);

    const slopCss = `
      .orb {
        background: radial-gradient(circle, rgba(139, 92, 246, 0.5), transparent 70%);
        filter: blur(96px);
      }
    `;
    const findings = analyzeSlop("slop.css", ".css", slopCss);
    expect(findings.some((f) => f.rule === "slop-purple-neon-blob")).toBe(true);
  });

  it("flags missing prefers-reduced-motion when @keyframes or active transition is present, but ignores transition: none", () => {
    const noMotion = `.btn { color: #111; transition: none; }`;
    expect(analyzeSlop("static.css", ".css", noMotion)).toEqual([]);

    const safeMotion = `
      .btn { transition: transform 160ms ease; }
      @media (prefers-reduced-motion: reduce) { .btn { transition: none; } }
    `;
    expect(analyzeSlop("safe.css", ".css", safeMotion)).toEqual([]);

    const unsafeMotion = `
      .card { transition: transform 200ms ease; }
    `;
    const findings = analyzeSlop("unsafe.css", ".css", unsafeMotion);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.rule).toBe("slop-reduced-motion");
    expect(findings[0]?.level).toBe("WARN");
  });

  it("only flags blatant generic 3-equal icon-card boilerplate and ignores genuine 3-column editorial grids", () => {
    const genuineGrid = `
      <section class="grid-cols-3">
        <article><h2>Bucharest Concrete Survey</h2><p>Field photography from 1974.</p></article>
        <article><h2>Sofia Type Foundry</h2><p>Cyrillic wood-type specimens.</p></article>
        <article><h2>Plovdiv Courtyard Study</h2><p>Measured elevations and notes.</p></article>
      </section>
    `;
    expect(analyzeSlop("editorial.html", ".html", genuineGrid)).toEqual([]);

    const blatantBoilerplate = `
      <div class="grid-cols-3">
        <div class="feature-card"><div class="card-icon">🚀</div><h3>Blazing Fast</h3></div>
        <div class="feature-card"><div class="card-icon">🔒</div><h3>Enterprise-Grade</h3></div>
        <div class="feature-card"><div class="card-icon">✨</div><h3>AI-Powered</h3></div>
      </div>
    `;
    const findings = analyzeSlop("saas.html", ".html", blatantBoilerplate);
    expect(findings.some((f) => f.rule === "slop-generic-card-grid")).toBe(true);
  });
});
