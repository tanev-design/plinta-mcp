# 02. Design Systems and Zero-FOUC UI

Define every color, type step, radius, and spacing value once in `:root` custom properties. Never scatter raw hex values or ad-hoc pixel numbers across stylesheets.

## 1. OKLCH 60-30-10 Token Cascade
1. **60% Ground (`--bg`):** Light `oklch(0.985 0.005 H)` to `0.995`; dark `oklch(0.14 0.010 H)` to `0.17`. Keep chroma `<= 0.015` so backgrounds stay neutral and readable.
2. **30% Surface (`--surface`, `--surface-2`):** Step lightness by `0.03-0.05` from `--bg` plus `1px solid var(--border)` (`0.12-0.18` alpha) for clear elevation without heavy drop shadows.
3. **10% Accent (`--accent`, `--accent-fg`):** Commit to 1 chromatic accent (`chroma 0.12-0.20`) reserved for primary CTAs, active indicators, and focus rings; ban competing secondary accents.
4. **Semantic Override Layer:** Define `--text`, `--text-muted`, `--border`, `--accent`, `--accent-fg`, `--success`, `--warning`, and `--danger` in `:root`; override ONLY token values inside `[data-theme="dark"]`.

## 2. Geometry, Concentric Radii, and Spacing
1. **Concentric Radius Formula:** Compute inner radii strictly as `R_inner = max(0px, R_outer - padding)`. Example: `16px` card + `12px` padding requires `4px` inner button/image radius.
2. **One Radius Family:** Pick one corner discipline site-wide (`0-2px` architectural, `6-8px` utilitarian, or `999px` pill controls) and never mix contradictory radii on sibling actions.
3. **4px / 8px Spacing Scale:** Restrict margins/paddings to `4, 8, 12, 16, 24, 32, 48, 64, 96px`. Keep intra-group spacing smaller than inter-group spacing.
4. **Zero Nested Cards:** Never wrap cards inside bordered cards; use spacing, typography weight, or `1px` rules to subdivide content.

## 3. Fluid Typography Scale (`clamp()`)
1. **Body Baseline:** Minimum `16px` (`1rem`), `line-height: 1.55`, reading measure `55-65ch` (`max-width: 65ch`).
2. **Fluid Headings:** Scale display type smoothly, e.g. `h1 { font-size: clamp(2.25rem, 1.4rem + 3.2vw, 4.5rem); line-height: 1.08; letter-spacing: -0.025em; }`.
3. **Font Discipline:** Max `2` font families (1 primary sans/display + 1 mono/serif), max `4` weights, and `font-variant-numeric: tabular-nums` on numbers, timers, prices, and tables.

## 4. Zero-FOUC `<head>` Theme Boot + bfcache + Multi-Tab Sync
Place this synchronous inline `<script>` inside `<head>` BEFORE every `<link rel="stylesheet">`:
```html
<script>
(function () {
  var apply = function () {
    var saved = null;
    try { saved = localStorage.getItem("theme"); } catch (e) {}
    var dark = saved ? saved === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
    var t = dark ? "dark" : "light";
    document.documentElement.dataset.theme = t;
    document.documentElement.style.colorScheme = t;
  };
  apply();
  addEventListener("pageshow", function (e) { if (e.persisted) apply(); });
  addEventListener("storage", function (e) { if (e.key === "theme") apply(); });
})();
</script>
```

## 5. WCAG 2.2 AA Contrast and Mobile Ergonomics
1. **Contrast Minimums:** Enforce `>= 4.5:1` for normal text (`< 24px`) and `>= 3:1` for large text (`>= 24px` or `18.67px` bold), icons, and focus borders in both light and dark modes.
2. **Keyboard Accessibility:** Exactly 1 `<h1>`, logical heading levels (`h1 -> h2 -> h3`), skip-to-main link, and visible `:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }`.
3. **Touch Targets (`44x44px`):** Every interactive control on mobile must provide at least `44x44px` hit area with `>= 8px` separation between neighboring targets.
4. **Overflow Lock:** Set `html, body { overflow-x: clip; }` (never `width: 100vw`, never `overflow-x: hidden` on sticky ancestors). Confirm `scrollWidth <= innerWidth` at `1440px`, `1024px`, `768px`, `390px`, and `320px`.
