import type { PromptBlueprint, TermEntry } from "./data.js";

/**
 * Unicode-aware tokenizer so both English and Bulgarian Cyrillic terms (e.g. "кърнинг",
 * "сигурност", "достъпност", "кеширане") index cleanly without ASCII \w stripping.
 */
export function tokenize(text: string): string[] {
  const matches = text.toLowerCase().match(/[\p{L}\p{N}]+/gu);
  return matches ?? [];
}

interface IndexedDoc {
  term: TermEntry;
  tf: Map<string, number>;
  length: number;
}

export interface SearchHit {
  score: number;
  id: string;
  cat: string;
  level: string | null;
  en?: string;
  bg?: string;
  defEn?: string;
  defBg?: string;
  tipEn?: string;
  tipBg?: string;
  eli5En?: string | null;
  eli5Bg?: string | null;
}

export interface SearchOptions {
  query: string;
  category?: string;
  lang?: "en" | "bg" | "both";
  limit?: number;
}

const K1 = 1.5;
const B = 0.75;

/**
 * Zero-dependency BM25 index over the bilingual Craft Atlas / Plinta lexicon.
 */
export class TermSearchIndex {
  private readonly docs: IndexedDoc[] = [];
  private readonly df = new Map<string, number>();
  private readonly avgDocLen: number;

  constructor(terms: TermEntry[]) {
    let totalLen = 0;

    for (const term of terms) {
      const tf = new Map<string, number>();
      const addField = (text: string | null, weight: number) => {
        if (!text) return;
        for (const tok of tokenize(text)) {
          tf.set(tok, (tf.get(tok) ?? 0) + weight);
        }
      };

      // Weighted fields: titles carry 4x weight, category labels 2x, definitions 1.5x, tips/ELI5 1x
      addField(term.en, 4.0);
      addField(term.bg, 4.0);
      addField(term.id.replace(/[-_]/g, " "), 2.5);
      addField(term.cat, 2.0);
      addField(term.catLabelEn, 1.5);
      addField(term.catLabelBg, 1.5);
      addField(term.defEn, 1.5);
      addField(term.defBg, 1.5);
      addField(term.tipEn, 1.0);
      addField(term.tipBg, 1.0);
      addField(term.eli5En, 1.0);
      addField(term.eli5Bg, 1.0);

      let docLen = 0;
      for (const [tok, count] of tf) {
        docLen += count;
        this.df.set(tok, (this.df.get(tok) ?? 0) + 1);
      }

      totalLen += docLen;
      this.docs.push({ term, tf, length: Math.max(docLen, 1) });
    }

    this.avgDocLen = this.docs.length > 0 ? totalLen / this.docs.length : 1;
  }

  search(options: SearchOptions): SearchHit[] {
    const queryTokens = [...new Set(tokenize(options.query))];
    const lang = options.lang ?? "both";
    const limit = Math.min(Math.max(options.limit ?? 5, 1), 20);
    const catFilter = options.category?.trim().toLowerCase();
    const totalDocs = this.docs.length;

    if (queryTokens.length === 0) return [];

    const scored: Array<{ score: number; term: TermEntry }> = [];
    const normalizedQuery = options.query.trim().toLowerCase();

    for (const doc of this.docs) {
      if (catFilter && doc.term.cat.toLowerCase() !== catFilter) continue;

      let score = 0;
      for (const q of queryTokens) {
        const freq = doc.tf.get(q);
        if (freq !== undefined) {
          const docFreq = this.df.get(q) ?? 0;
          const idf = Math.log(1 + (totalDocs - docFreq + 0.5) / (docFreq + 0.5));
          const tfNorm = (freq * (K1 + 1)) / (freq + K1 * (1 - B + B * (doc.length / this.avgDocLen)));
          score += idf * tfNorm;
        } else if (q.length >= 3) {
          // Light prefix boost for inflected Bulgarian words & abbreviations
          for (const [tok, f] of doc.tf) {
            if (tok.startsWith(q)) {
              const docFreq = this.df.get(tok) ?? 0;
              const idf = Math.log(1 + (totalDocs - docFreq + 0.5) / (docFreq + 0.5));
              score += 0.35 * idf * Math.min(f, 2);
              break;
            }
          }
        }
      }

      if (score <= 0) continue;

      // Title specificity bonuses so exact canonical terms outrank longer related entries
      const enTitle = doc.term.en.toLowerCase();
      const bgTitle = doc.term.bg.toLowerCase();
      if (enTitle === normalizedQuery || bgTitle === normalizedQuery) {
        score *= 2.0;
      } else if (enTitle.startsWith(normalizedQuery) || bgTitle.startsWith(normalizedQuery)) {
        score *= 1.5;
      } else if (enTitle.includes(normalizedQuery) || bgTitle.includes(normalizedQuery)) {
        score *= 1.25;
      }

      scored.push({ score, term: doc.term });
    }

    scored.sort((a, b) => b.score - a.score);

    return scored.slice(0, limit).map(({ score, term }) => {
      const hit: SearchHit = {
        score: Number(score.toFixed(3)),
        id: term.id,
        cat: term.cat,
        level: term.level
      };
      if (lang === "en" || lang === "both") {
        hit.en = term.en;
        hit.defEn = term.defEn;
        hit.tipEn = term.tipEn;
        if (term.eli5En) hit.eli5En = term.eli5En;
      }
      if (lang === "bg" || lang === "both") {
        hit.bg = term.bg;
        hit.defBg = term.defBg;
        hit.tipBg = term.tipBg;
        if (term.eli5Bg) hit.eli5Bg = term.eli5Bg;
      }
      return hit;
    });
  }
}

export function searchPrompts(
  prompts: PromptBlueprint[],
  query: string,
  category?: string,
  limit = 5
): PromptBlueprint[] {
  const qTokens = [...new Set(tokenize(query))];
  const catFilter = category?.trim().toLowerCase();
  const cappedLimit = Math.min(Math.max(limit, 1), 30);

  return prompts
    .filter((p) => !catFilter || p.cat.toLowerCase() === catFilter)
    .map((p) => {
      const haystack = [p.id, p.cat, p.titleEn, p.titleBg, p.whyEn, p.whyBg, p.prompt]
        .join(" ")
        .toLowerCase();
      const score =
        qTokens.length === 0
          ? 1
          : qTokens.reduce((acc, tok) => acc + (haystack.includes(tok) ? 1 : 0), 0);
      return { p, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, cappedLimit)
    .map((x) => x.p);
}
