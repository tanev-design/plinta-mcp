# 04. Modern Frontend Frameworks (Next.js, Tailwind v4, Astro, Radix)

Respect the workspace's existing framework and ship minimal client JavaScript. Never migrate stacks or install unrequested libraries.

## 1. Next.js App Router Discipline
1. **RSC by Default:** Keep layouts, pages, and DB/API reads inside React Server Components. Push `'use client'` strictly to small interactive leaf components.
2. **Hard Server Boundary:** Add `import "server-only";` to database, crypto, and secret helper files so accidental client imports fail at build time.
3. **Explicit Caching and PPR:** Opt cacheable reads into `'use cache'` with `cacheLife("minutes" | "hours")` and `cacheTag("key")`; invalidate cleanly via `revalidateTag("key")` after mutations. Wrap per-user dynamic holes in `<Suspense fallback={...}>` for Partial Prerendering (PPR).
4. **Native Next.js Primitives:**
   - `next/image`: always provide `width`/`height` (or `fill` + accurate `sizes`) and `priority` on the single above-the-fold LCP hero.
   - `next/font`: self-host Google/local fonts via CSS variables (`--font-sans`) with zero layout shift.
   - `Metadata` / `generateMetadata()`: export per-route `title`, `description`, `alternates.canonical`, and `openGraph`.
5. **Typed Mutations:** Validate every Server Action and Route Handler input with Zod and return structured `{ ok, data, error }` results rather than leaking raw thrown exceptions.

## 2. Tailwind CSS v4 (CSS-First Tokens)
1. **CSS-First Setup:** Configure design tokens directly in CSS with `@import "tailwindcss";` and `@theme` (avoid legacy `tailwind.config.js` unless maintaining an older plugin):
```css
@import "tailwindcss";
@theme inline {
  --color-bg: var(--bg);
  --color-surface: var(--surface);
  --color-accent: var(--accent);
  --font-sans: var(--font-sans);
}
```
2. **Theme Coupling:** Put light/dark token values in `:root` and `[data-theme="dark"]` so Tailwind utilities (`bg-bg`, `text-accent`) switch automatically without duplicating `dark:` classes on every node.
3. **Layer Hygiene:** Keep resets in `@layer base` and reusable primitives in `@layer components`; ban `!important` utility overrides and unreadable nested arbitrary selectors.

## 3. Astro Islands
1. **Zero-JS Default:** Output pure HTML/CSS for static/content routes (`0KB` client JS).
2. **Scoped Hydration:** Prefer `client:visible` (below fold), `client:idle` (secondary widgets), or `client:media`; reserve `client:load` strictly for immediate above-the-fold interactive controls.
3. **Content Collections:** Validate all Markdown/MDX frontmatter via Zod schemas in `src/content.config.ts` so broken dates or missing descriptions fail builds immediately.

## 4. Radix / shadcn Accessible Primitives
1. **Headless Behavior:** Use Radix / shadcn for Dialog, Sheet, Popover, Tabs, Select, DropdownMenu, and Tooltip to guarantee focus trap, roving `tabindex`, `Escape` dismissal, and ARIA relationships.
2. **Full Retokenization:** Replace default starter radii, shadows, and slate grays with project `:root` tokens immediately after adding any primitive.
3. **Native HTML First:** Prefer `<button>`, `<a href>`, `<details>`, and `<label for>` whenever native semantics suffice.

## 5. SSR Hydration Safety
1. **Pure Initial Render:** Never branch SSR markup on `window`, `localStorage`, `Date.now()`, `Math.random()`, or `navigator.language`.
2. **Safe Client Reads:** Read browser APIs in `useEffect` or `useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)` with a deterministic server snapshot.
3. **Valid DOM Nesting:** Never nest `<button>` inside `<a>`, `<div>` inside `<p>`, or omit `<tbody>` inside `<table>`; browser auto-repair causes hydration errors.
4. **Scoped Warning Exception:** Never sprinkle `suppressHydrationWarning` to hide bugs; allow it ONLY on `<html>` for pre-paint theme attributes.
