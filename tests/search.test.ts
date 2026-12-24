import { describe, expect, it } from "vitest";
import { loadCorpus } from "../src/data.js";
import { TermSearchIndex, searchPrompts, tokenize } from "../src/search.js";

describe("TermSearchIndex (Unicode/Cyrillic BM25)", () => {
  const corpus = loadCorpus();
  const index = new TermSearchIndex(corpus.terms);

  it("preserves Bulgarian Cyrillic tokens during tokenization", () => {
    expect(tokenize("Кърнинг и достъпност за Web 2026!")).toEqual([
      "кърнинг",
      "и",
      "достъпност",
      "за",
      "web",
      "2026"
    ]);
  });

  it("ranks exact Bulgarian graphic design query 'кърнинг' first", () => {
    const hits = index.search({ query: "кърнинг", lang: "bg", limit: 3 });
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]?.id).toBe("g-kerning");
    expect(hits[0]?.bg).toContain("Кърнинг");
    expect(hits[0]?.en).toBeUndefined(); // lang projection respected
  });

  it("finds English security/AI terms accurately and respects limit cap", () => {
    const hits = index.search({ query: "kerning", lang: "en", limit: 2 });
    expect(hits.length).toBe(2);
    expect(hits[0]?.id).toBe("g-kerning");
    expect(hits[0]?.bg).toBeUndefined();
  });

  it("supports category filtering", () => {
    const hits = index.search({ query: "cache", category: "backend", limit: 5 });
    for (const hit of hits) {
      expect(hit.cat).toBe("backend");
    }
  });

  it("returns empty array for blank query", () => {
    expect(index.search({ query: "   !!!  " })).toEqual([]);
  });

  it("searches curated prompt blueprints", () => {
    const hits = searchPrompts(corpus.prompts, "dark theme fouc", undefined, 3);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]?.id).toBe("p03");
  });
});
