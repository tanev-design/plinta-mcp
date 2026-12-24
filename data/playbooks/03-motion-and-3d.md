# 03. 60fps Motion, GSAP, and 3D WebGL

Drive all motion from a single frame clock using GPU compositor properties only. Every animation must clarify state or spatial origin and clean up completely on unmount.

## 1. GPU Compositor Rules
1. **Allowed Properties Only:** Animate strictly `transform`, `opacity`, `clip-path`, and WebGL shader uniforms.
2. **Hard Bans:** Ban `transition: all` everywhere. Never animate layout properties (`width`, `height`, `top`, `left`, `right`, `bottom`, `margin`, `padding`, `border-width`, `font-size`).
3. **Sparse `will-change`:** Apply `will-change: transform` only immediately prior to active animation and reset to `auto` on completion to avoid GPU texture exhaustion on mobile.
4. **Budget Restraint:** Deliver 1 deliberate signature motion moment per page plus tight interactive feedback; never blanket fade-up every section on scroll.

## 2. Timing and Easing Contracts
1. **Micro-Interactions (`< 240ms`):** Hover, active press, focus, toggle, and tooltip transitions run `120-200ms` (strictly under `240ms`) with ease-out `cubic-bezier(0.22, 1, 0.36, 1)`.
2. **Panels and Overlays:** Enter modals/drawers in `200-300ms` (ease-out, `6-12px` offset or `0.97 -> 1` scale); exit in `140-180ms` (ease-in).
3. **Stagger Limit:** Cap item staggers at `30-50ms` each and `<= 300ms` total so users never wait on motion before clicking.
4. **Interruptible Motion:** Prefer CSS transitions or velocity-preserving springs over uninterruptible keyframes so rapid pointer reversal stays fluid.

## 3. GSAP (ScrollTrigger, SplitText, Flip) and Lenis Single-Clock Cleanup
```js
const lenis = new Lenis({ autoRaf: false });
lenis.on("scroll", ScrollTrigger.update);
const tick = (time) => lenis.raf(time * 1000);
gsap.ticker.add(tick);
gsap.ticker.lagSmoothing(0);
const ctx = gsap.context(() => { /* ScrollTrigger / SplitText / Flip */ }, scopeEl);
// Unmount cleanup (mandatory):
ctx.revert();
gsap.ticker.remove(tick);
lenis.destroy();
```
1. **Context Scoping:** Register every `ScrollTrigger`, timeline, and `SplitText` inside `gsap.context()` so `ctx.revert()` restores inline styles and kills triggers atomically.
2. **SplitText and Flip Hygiene:** Call `split.revert()` before re-splitting on font load or breakpoint change; use `Flip.getState(els)` -> DOM change -> `Flip.from(state, { duration: 0.35, ease: "power3.out" })` for smooth shared-element layout shifts.

## 4. Three.js / R3F Compression and Memory Disposal
1. **Mesh and Texture Budgets:** Compress `.glb` assets with Draco (`<= 3MB`, target `<= 50k` triangles) and textures with KTX2/Basis (`<= 2048px` max edge).
2. **DPR Cap and Visibility Pause:** Clamp `renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))` (`dpr={[1, 2]}` in R3F). Stop rendering when `document.hidden` is true or canvas leaves viewport via `IntersectionObserver`.
3. **Mandatory GPU Dispose:** On unmount traverse the scene and call `.dispose()` on every `geometry`, `material` (handle arrays), `texture`, `RenderTarget`, and `renderer.dispose()` to prevent WebGL memory leaks.
4. **Instant Fallback Poster:** Paint a crisp static architectural poster or CSS frame immediately before WebGL mounts and whenever context creation fails.

## 5. Strict `prefers-reduced-motion` Fallback
1. **CSS Override:** Under `@media (prefers-reduced-motion: reduce)`, collapse transitions/animations to `0.01ms !important` and disable `scroll-behavior: smooth`.
2. **JS MatchMedia Gate:** Check `matchMedia("(prefers-reduced-motion: reduce)").matches` before booting Lenis, parallax scrubs, `SplitText` reveals, or auto-rotating 3D cameras.
3. **Zero Hidden Traps:** Under reduced motion, every section and headline must render immediately at `opacity: 1` and `transform: none`.
