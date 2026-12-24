# 07. SEO, AIO, GEO, and Structured Data

Render clean semantic HTML, verified facts, and a single connected entity graph so traditional search crawlers and AI answer engines index and cite every page accurately.

## 1. Per-Route Metadata and Social Cards
1. **Unique `<title>` (`50-60 chars`):** Target ~55 chars per URL with primary topic first and brand last (`Primary Topic | Brand`). Never duplicate one title across routes.
2. **Unique `<meta name="description">` (`135-155 chars`):** Target ~150 chars with concrete scope, measurable value, and clear action; keep unique per page.
3. **Canonical Normalization:** Emit `<link rel="canonical" href="https://example.com/path">` using absolute HTTPS URLs with consistent trailing-slash casing.
4. **Open Graph and Twitter Cards:** Include `og:title`, `og:description`, `og:type`, `og:url`, `og:image` (`1200x630px` PNG/JPG, `< 300KB`, plus `og:image:width`, `og:image:height`, `og:image:alt`), and `<meta name="twitter:card" content="summary_large_image">`.

## 2. Single Connected Schema.org JSON-LD `@graph`
1. **One Unified Script Block:** Output ONE `<script type="application/ld+json">` per page connecting `@id` nodes cleanly (zero disconnected orphan blocks):
```json
{
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "Organization", "@id": "https://example.com/#org", "name": "Brand", "url": "https://example.com" },
    { "@type": "WebSite", "@id": "https://example.com/#site", "url": "https://example.com", "publisher": { "@id": "https://example.com/#org" } },
    { "@type": "WebPage", "@id": "https://example.com/page#webpage", "url": "https://example.com/page", "isPartOf": { "@id": "https://example.com/#site" } }
  ]
}
```
2. **Entity Extensions:** Attach `#article`, `#product`, `#localbusiness`, `#breadcrumb`, or `#faq` inside the same `@graph`, linking via `{ "@id": "..." }`.
3. **Strict Truth Parity:** Every JSON-LD value (address, hours, price, author, FAQ) must match visible page text verbatim; never fabricate ratings or reviews.

## 3. Answer-First Content for AIO and GEO
1. **40-60 Word H2 Summaries:** Place a self-contained `40-60 word` direct factual answer immediately below every major `<h2>` before elaborating, using crisp Subject-Verb-Object sentences and verifiable numbers.
2. **Semantic HTML Tables:** Render specs, pricing tiers, and feature comparisons inside native `<table>` (`<caption>`, `<thead>`, `<th scope="col">`, `<tbody>`), never image screenshots or fake `<div>` grids.
3. **Document Outline and Media Semantics:** Enforce 1 `<h1>` per page, sequential `<h2>` -> `<h3>` headings, descriptive link anchors (ban "click here"), factual `alt` text, author attribution, and `<time datetime="YYYY-MM-DD">` dates.

## 4. Crawlers, Sitemaps, and `/llms.txt`
1. **`/robots.txt` Directives:** Explicitly allow `Googlebot`, `Bingbot`, `OAI-SearchBot`, `PerplexityBot`, and `ClaudeBot` on public routes; block only private paths (`/api/`, `/admin/`, `/account/`):
```text
User-agent: Googlebot
Allow: /
User-agent: OAI-SearchBot
Allow: /
User-agent: PerplexityBot
Allow: /
User-agent: *
Disallow: /api/
Disallow: /admin/
Sitemap: https://example.com/sitemap.xml
```
2. **`/sitemap.xml` Hygiene:** Include ONLY canonical `200 OK` indexable URLs with accurate `<lastmod>` (`YYYY-MM-DD`); exclude `noindex`, `3xx`, `4xx`, and query-param duplicates (`<= 50,000` URLs / `<= 50MB` per file).
3. **Machine-Readable Discovery (`/llms.txt`, `/llms-full.txt`, `/openapi.json`):** Serve `/llms.txt` (`text/plain; charset=utf-8`) as a concise directory map (`# Site Name`, `> factual summary`, grouped links), optionally pair with `/llms-full.txt` for full canonical Markdown reference, and publish read-only `/openapi.json` when exposing public JSON endpoints.
4. **Raw HTML Check:** Confirm `<title>`, canonical, H1/H2 summaries, and JSON-LD exist in `curl -s https://example.com/path` without client hydration.
