# 13. Motion-First Editorial Craft and Anti-Slop Guardrails

Build motion-led editorial websites with architectural restraint, single-clock GPU physics, and live browser verification. Every kinetic choice must serve reading hierarchy, spatial continuity, or interactive feedback.

## 1. Single-Clock GPU Motion Architecture
1. **One Frame Clock Only:** Drive smooth scroll and scroll-linked animations from a single ticker (`Lenis` with `autoRaf: false` attached to `gsap.ticker`, or native CSS `animation-timeline: view()`/`scroll()`). Never run competing `requestAnimationFrame` loops.
2. **Compositor-Only Properties:** Animate strictly `transform`, `opacity`, `clip-path`, and shader uniforms. Ban `transition: all` and ban animating layout geometry (`width`, `height`, `top`, `left`, `margin`, `padding`, `font-size`).
3. **Sparse `will-change`:** Apply `will-change: transform` only immediately before active transitions and reset to `auto` on settle so mobile GPUs do not thrash VRAM.
4. **Deterministic Teardown:** Scope every timeline, trigger, and text split inside `gsap.context(fn, rootEl)`. Always call `ctx.revert()`, `gsap.ticker.remove(tick)`, and `lenis.destroy()` on route change or unmount.

```js
const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
if (!reduced) {
  const lenis = new Lenis({ autoRaf: false });
  lenis.on("scroll", ScrollTrigger.update);
  const tick = (time) => lenis.raf(time * 1000);
  gsap.ticker.add(tick);
  gsap.ticker.lagSmoothing(0);
  const ctx = gsap.context(() => {
    gsap.from(".hero-line-inner", {
      yPercent: 105,
      duration: 0.72,
      stagger: 0.045,
      ease: "power3.out",
      clearProps: "transform"
    });
  }, rootEl);
  // Cleanup on unmount: ctx.revert(); gsap.ticker.remove(tick); lenis.destroy();
}
```

## 2. Kinetic Hero Typography and Editorial Framing
1. **Masked Line Reveals:** Wrap each hero display line in an `overflow: clip` mask and translate the inner span from `translateY(105%)` to `0` (`500-750ms`, ease-out `cubic-bezier(0.22, 1, 0.36, 1)`). Avoid slow letter-by-letter reveals that delay reading.
2. **Editorial Type Discipline:** Use fluid `clamp()` sizing, tight display tracking (`-0.025em` to `-0.04em`), `line-height: 0.96-1.08` on large headlines, `text-wrap: balance`, and `55-68ch` max body measure.
3. **Font and Resize Safety:** Wait for `document.fonts.ready` before measuring split lines, and call `split.revert()` cleanly before re-splitting across breakpoints.
4. **First-Frame Visibility:** Never leave the hero LCP headline stuck at `opacity: 0` if JS fails or loads late; reveal progressively or paint immediately at readable contrast.

## 3. Scroll Choreography and Pacing
1. **One Signature Moment Per Page:** Reserve complex scroll choreography (a pinned media sequence, scale-to-bleed frame, or split editorial reveal) for one focal band. Do not blanket fade-up every paragraph and card on scroll.
2. **Micro-Interaction Speed:** Keep hover, press, tab, and drawer transitions strictly under `240ms` (`120-200ms` ease-out). Cap list staggers to `30-50ms` per item and `<= 300ms` total.
3. **Scroll Indicators Without Reflow:** Render reading progress bars with `transform: scaleX(progress)` and `transform-origin: left center` instead of animating `width`.
4. **Off-Screen Pause:** Gate canvas, video, and WebGL loops with `IntersectionObserver` and `document.hidden` so off-screen motion costs zero CPU/GPU cycles.

## 4. Anti-Slop Structural and Copy Guardrails
Reject generic AI template tropes before writing markup:
1. **No Purple-Blob Centered Heroes:** Avoid default centered headlines floating over purple/indigo radial mesh blobs. Use intentional grid alignment (Swiss left-anchored, editorial split, or full-bleed architectural framing).
2. **No 3-Equal Icon Card Clutter:** Replace repetitive 3-column icon-in-a-circle feature boxes with asymmetric editorial grids, live interactive artifacts, concise specification tables, or uncropped photography.
3. **No Nested Card Inception:** Never place bordered cards inside bordered cards inside bordered containers. Separate content with clean whitespace, typography scale, and `1px` architectural hairlines (`--hair`).
4. **No Layout Footguns:** Never use `width: 100vw` (causes horizontal scrollbars on Windows); use `width: 100%` and `overflow-x: clip`.
5. **Plain Human Prose:** Strip AI filler adjectives ("elevate", "unleash", "delve", "revolutionary", "seamless") and avoid em/en dashes in UI labels and headlines. State concrete facts, numbers, and verbs.

## 5. Strict `prefers-reduced-motion` Parity
1. **CSS Hard Reset:** Under `@media (prefers-reduced-motion: reduce)`, collapse animation and transition durations to `0.01ms !important` and set `html { scroll-behavior: auto; }`.
2. **JS Feature Gate:** Check `matchMedia("(prefers-reduced-motion: reduce)").matches` before initializing Lenis, parallax scrubs, split-line masks, or auto-playing loops.
3. **Zero Hidden Elements:** With reduced motion active, every heading, media block, and interactive panel must render immediately at `opacity: 1` and `transform: none`.

## 6. Live Browser Verification Loop (Ground Truth via `plinta-mcp`)
Never claim a page "looks great" from source code alone. Close every build with deterministic verification:
1. **Static Gate (`plinta_gate` / `node skills/plinta/scripts/gate.mjs <dir>`):** Confirm `0 FAIL` (valid JS syntax, balanced CSS braces, `<head>` anti-FOUC order before stylesheets, viewport meta, image `alt`, no `transition: all`, no `100vw`, no leaked secrets).
2. **Live Rendered Check (`plinta_verify_page` via `plinta-mcp`):** Verify the running URL at desktop (`1440x900`) and mobile (`390x844`):
   - `document.documentElement.scrollWidth <= window.innerWidth` (zero horizontal overflow)
   - Zero console errors, zero uncaught page errors, zero broken `404` assets or `naturalWidth === 0` images
   - Zero critical/serious `axe-core` accessibility or WCAG 2.2 AA contrast violations
   - Anti-slop heuristics pass (no unclipped overflow, no giant stacked generic slop patterns)
   - Inspect captured desktop and mobile screenshots directly before reporting completion.
