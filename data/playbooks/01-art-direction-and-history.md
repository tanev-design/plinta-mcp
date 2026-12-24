# 01. Art Direction and Design History

Choose one grounded aesthetic from real design and architectural history before picking colors, fonts, or grids. Never start from generic SaaS templates.

## 1. Historical Territories (Commit to 1)
1. **Bauhaus (1919-1933):** Primary triad (red, blue, yellow) anchored on warm plaster or matte black; geometric sans; rigid orthogonal subdivisions; zero decoration without functional role.
2. **Swiss International Style:** Asymmetric 12-column grid, flush-left ragged-right neo-grotesque typography, mathematical scale steps, `1px` hairline rules, objective documentary photography.
3. **Japanese Ma and Wabi-Sabi:** Reserve `35-55%` of each viewport as active negative space; mineral earth palette (limestone, sumi ink, unbleached linen); tactile paper grain; quiet asymmetric balance.
4. **Architectural Brutalism:** Exposed `1-2px` structural borders, sharp `0px` corners, stark monochrome ground with 1 industrial signal accent, utilitarian monospace metadata paired with heavy grotesk display headers.
5. **Art Deco:** Stepped geometric symmetry, high-contrast display serif or geometric all-caps (`+0.08em` tracking), deep obsidian or forest ground paired with restrained brass/champagne highlights (`<= 10%` area).
6. **Scandinavian / Dieter Rams Functionalism:** Honest neutral matte surfaces, tactile control clarity (distinct active/inactive geometry), quiet utility typography, and 1 functional signal color (muted orange, green, or red).
7. **Editorial Print:** High-contrast serif headlines (`-0.025em` tracking) paired with clean neutral sans body (`55-65ch` columns), fine horizontal dividers, disciplined caption/byline ratios, outer desktop margins `>= 48px`.

## 2. Composition and Spatial Rules
1. **Rule of Thirds:** Anchor primary focal subjects and display headlines near `33%` / `66%` horizontal or vertical grid intersections instead of defaulting to centered stacks.
2. **Golden Ratio (`1:1.618`):** Divide asymmetric two-column layouts near `62% / 38%` (`grid-template-columns: 1.618fr 1fr`) so primary and supporting content establish effortless hierarchy.
3. **Figure-Ground Separation:** Enforce `>= 3:1` luminance separation between foreground subjects/surfaces and the canvas behind them; eliminate muddy mid-tone overlays over busy images.
4. **Chiaroscuro Lighting:** Direct light from one consistent top-left or side key angle with realistic shadow falloff and subtle highlights; ban flat ambient wash and multi-colored neon edge glows.
5. **Section Rhythm:** Alternate dense structured information bands with open visual breathing bands; never stack three identical 3-column card rows back to back.
6. **Edge Alignment:** Lock header nav, main content, and footer to identical left/right container edges (`max-width: 1200-1440px`, symmetric inline padding `20-64px`).

## 3. Photography and Visual Art Guardrails
1. **Authentic Materiality:** Use real architectural spaces, physical materials (concrete, timber, brushed aluminum, cotton paper, optical glass), actual product photography, or crisp technical schematics.
2. **Zero Unrequested Faces or People:** Never add human faces, portraits, or smiling office teams to abstract artwork, hero textures, or technical visuals unless the brief explicitly calls for people.
3. **Zero AI Visual Slop:** Hard-ban purple/violet gradient blobs, glowing floating orbs, dark neon cyan/magenta meshes, generic isometric SaaS vectors, and glossy plastic 3D icons.
4. **Unified Visual Treatment:** Maintain one consistent color temperature, lens feel, aspect ratio family (`16/9`, `4/3`, `3/4`), and grain level across the page; never mix flat illustrations with photos in one grid.
5. **Clean Image Framing:** Let photography stand cleanly inside crisp aspect ratios without glued explanatory caption bars or pill badges stamped over every corner.

## 4. Pre-Build Concept Gate (Pass All 5 Before Coding)
1. **Named Territory:** State the exact historical movement and 1 physical material metaphor (e.g. "Swiss archival print on warm cotton stock").
2. **Logo-Swap Test:** Remove the logo mentally; if the layout could belong to any random SaaS template, rework the focal proportion and typography scale.
3. **One Signature Moment:** Plan exactly 1 distinctive visual or structural centerpiece; keep all surrounding chrome restrained and utilitarian.
4. **Palette Discipline:** Limit the page to 1 neutral family + 1 functional accent (`<= 10%` surface coverage).
5. **Authentic Content Only:** Never invent client logos, press badges, star ratings, testimonials, or vanity metrics; cut any section that lacks real source facts.

## 5. Historical Pairing Quick Reference
| Territory | Ground + Surface | Type Pairing | Corner / Border |
| :--- | :--- | :--- | :--- |
| Swiss International | Warm white + `#f2f2f0` | Neo-grotesk + Mono | `0-2px` / `1px` hairline |
| Japanese Ma | Unbleached linen + stone | Humanist sans + Serif | `2-4px` / subtle tonal delta |
| Brutalism | Stark white/black + concrete | Heavy grotesk + Mono | `0px` / exposed `1-2px` grid |
| Rams Functionalism | Matte cool grey + off-white | Clean geometric sans | `4-6px` / recessed control cues |
| Editorial Print | Cotton paper + ink black | High-contrast serif + Sans | `0px` / horizontal column rules |

## 6. Less Design = Better Design (Ruthless Subtraction Protocol)
1. **Subtraction First:** Before adding any badge, gradient, glow, border, shadow, or subtitle, ask what breaks if it is deleted. If nothing breaks, delete it.
2. **Fewer Decisions, Zero Accidents:** Restrict every page to 1 neutral ramp + 1 accent (`<= 10%`), maximum 2 font families, 1 border-radius rule, and 1 focal point per viewport.
3. **Hero CTA Ceiling:** Maximum 2 actions in the hero (1 high-contrast primary action + 1 quiet secondary action). Never place 3-4 competing buttons side by side.
4. **Macro vs. Micro Negative Space:** Protect generous macro margins (`64-112px` between major sections) while keeping tightly related items close (Proximity Principle).
5. **Grayscale Hierarchy Test:** Desaturate the page mentally (or via CSS filter); headlines, focal elements, and CTAs must remain immediately scannable purely through scale, weight, and luminance contrast.
6. **Show, Never Preach:** Cut multi-sentence filler paragraphs repeating what a heading already states; let live interactive workspaces and crisp visual examples carry the explanation.


