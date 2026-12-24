# 08. Root-Cause Debugging and Core Web Vitals

Never guess or tape over symptoms. Isolate the failing invariant deterministically, then enforce strict Core Web Vitals budgets on every build.

## 1. The 5-Step Binary-Search Debugging Loop
1. **Step 1 - Reproduce:** Capture exact URL, viewport, payload, environment, and commit SHA. Shrink to the smallest deterministic trigger that reproduces 100% of the time.
2. **Step 2 - Read Signal:** Inspect complete raw telemetry before changing a single line: top stack frame, exact line number, HTTP status + headers, browser console error, and server/SQL logs.
3. **Step 3 - Halve Space:** Bisect the failure boundary each round (client vs server, CSS vs JS, SQL vs serializer, `git bisect`, disable half of middleware/state) until the fault lives in `< 20` lines.
4. **Step 4 - Root Cause Fix:** Repair the broken invariant directly. Hard-ban symptom patches: zero arbitrary `setTimeout`, zero `!important` cascades, zero empty `catch {}`, zero blanket `suppressHydrationWarning`.
5. **Step 5 - Guard Check:** Add a targeted regression test or assertion, re-run the exact reproduction path, and pass `node scripts/gate.mjs` plus `tsc --noEmit` / `node --check`.

## 2. LCP Optimization (`<= 1.8s` Target, Google Good `<= 2.5s`)
1. **Non-Lazy Priority Hero:** Never set `loading="lazy"` on the above-the-fold LCP image. Always set explicit dimensions, `fetchpriority="high"`, and responsive sizing:
```html
<img src="/hero.avif" width="1280" height="720" fetchpriority="high" decoding="async" alt="...">
```
2. **`<head>` Preloads:** Preload CSS-background or JS-referenced hero images (`<link rel="preload" as="image" href="/hero.avif" fetchpriority="high">`) and critical subsetted WOFF2 fonts (`crossorigin`).
3. **Payload and Server Budgets:** Keep hero image `< 180KB` (AVIF/WebP), render-blocking CSS `< 30KB` gzipped, and TTFB `<= 600ms` via CDN/edge caching or static prerendering.
4. **Zero Render-Blocking JS:** Mark non-essential `<script>` tags `defer` or `type="module"`; never hide hero headlines behind `opacity: 0` mount animations or client fetch waterfalls.

## 3. INP Optimization (`<= 200ms` Target, Stretch `<= 100ms`)
1. **Yield Long Tasks (`> 50ms`):** Split heavy click/input work with `await scheduler.yield()` (fallback `await new Promise((r) => setTimeout(r, 0))`) so visual state paints before heavy computation.
2. **Eliminate Layout Thrashing:** Group all DOM reads (`getBoundingClientRect`, `offsetHeight`, `scrollWidth`) BEFORE DOM writes; never alternate reads and writes inside a loop.
3. **DOM and Third-Party Caps:** Keep rendered DOM `<= 1,500` nodes (virtualize lists `> 100` rows), mark touch/wheel/scroll handlers `{ passive: true }`, and defer third-party widgets until `idle` or interaction.

## 4. CLS Elimination (`= 0.00` Target, Google Good `<= 0.10`)
1. **Intrinsic Box Dimensions:** Specify `width` and `height` (or CSS `aspect-ratio`) on every `<img>`, `<video>`, `<iframe>`, map, chart, and embed wrapper.
2. **Preloaded WOFF2 + Metric-Matched Fallbacks:** Self-host subsetted `.woff2` files with `font-display: swap` (or `optional`) and define a matched fallback `@font-face` using `size-adjust`, `ascent-override`, `descent-override`, and `line-gap-override`:
```css
@font-face {
  font-family: "BrandFallback";
  src: local("Arial");
  size-adjust: 104%;
  ascent-override: 92%;
  descent-override: 24%;
  line-gap-override: 0%;
}
```
3. **Zero Post-Paint Injection:** Reserve fixed height for async banners/bars or mount notifications with `position: fixed`; never push content downward after first paint.
4. **Anti-FOUC Verification:** Confirm `<head>` inline theme boot precedes stylesheets (`node scripts/gate.mjs`) so paint 1 renders with final palette and zero flicker.

## 5. Performance Verification Gate
1. **Measure Production Builds Only:** Audit `npm run build && npm run start` (never dev mode) under throttled Mobile (`4x` CPU, Slow 4G) in Lighthouse / Chrome DevTools Performance panel.
2. **Enforce Regression Ceilings:** Track initial JS bundle (`<= 150KB` gzipped for content/marketing sites), LCP (`<= 1.8s`), INP (`<= 200ms`), and CLS (`0.00`) in CI before shipping.
