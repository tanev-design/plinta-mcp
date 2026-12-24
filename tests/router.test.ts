import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadCorpus } from "../src/data.js";
import { routePrompt } from "../src/router.js";

const tmpDirs: string[] = [];

function makeTmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "plinta-router-"));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tmpDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("routePrompt", () => {
  const corpus = loadCorpus();

  it("routes a multi-domain English prompt to the top 3 matching playbooks and saves tokens", () => {
    const res = routePrompt(
      corpus,
      "Build a Next.js SaaS with Supabase RLS, Stripe webhooks, and JSON-LD SEO"
    );
    const ids = res.playbooksToLoad.map((p) => p.id);
    expect(ids.length).toBeGreaterThanOrEqual(1);
    expect(ids.length).toBeLessThanOrEqual(3);
    expect(ids).toContain("05"); // backend & Stripe
    expect(ids).toContain("06"); // Supabase RLS & security
    expect(ids).toContain("07"); // SEO / JSON-LD
    expect(res.budget.savingsPercent).toBeGreaterThanOrEqual(65);
    expect(res.budget.tokensSavedApprox).toBeGreaterThan(5000);
  });

  it("routes Bulgarian Cyrillic prompts accurately", () => {
    const res = routePrompt(corpus, "Направи одит за сигурност, вход с парола и кеширане");
    const ids = res.playbooksToLoad.map((p) => p.id);
    expect(ids).toContain("06");
    expect(ids).toContain("05");
  });

  it("detects workspace stack only inside allowedRoots", () => {
    const dir = makeTmpDir();
    fs.writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({
        dependencies: { next: "15.0.0", react: "19.0.0", "@supabase/supabase-js": "2.0.0" },
        devDependencies: { vitest: "3.0.0" }
      })
    );

    const ok = routePrompt(corpus, "Audit this project", {
      workspaceDir: dir,
      allowedRoots: [dir]
    });
    expect(ok.detectedStack).toEqual(expect.arrayContaining(["Next.js", "React", "Supabase", "Vitest"]));

    const otherDir = makeTmpDir();
    expect(() =>
      routePrompt(corpus, "Audit", {
        workspaceDir: dir,
        allowedRoots: [otherDir]
      })
    ).toThrow(/Access denied/i);
  });

  it("falls back to safe default pair when intent is vague", () => {
    const res = routePrompt(corpus, "help me improve everything");
    expect(res.playbooksToLoad.map((p) => p.id)).toEqual(["02", "08"]);
    expect(res.playbooksToLoad[0]?.matched).toEqual(["default"]);
  });

  it("includes full Markdown content only when explicitly requested", () => {
    const light = routePrompt(corpus, "SEO schema json-ld", { includeContent: false, maxPlaybooks: 1 });
    expect(light.playbooksToLoad[0]?.content).toBeUndefined();

    const heavy = routePrompt(corpus, "SEO schema json-ld", { includeContent: true, maxPlaybooks: 1 });
    expect(heavy.playbooksToLoad[0]?.content).toContain("#");
  });
});
