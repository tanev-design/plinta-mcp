# 11. UX Copywriting, Anti-Slop Prose, and i18n

Write direct, human interface copy with zero AI filler, clear error recovery, verified multi-language parity, and logical CSS that survives RTL mirroring and 35% text expansion.

## 1. Plain Human Writing (Zero AI Tells)
1. **Hard-Banned AI Words:** Never write `delve`, `elevate`, `unleash`, `seamless`, `seamlessly`, `tapestry`, `realm`, `unlock`, `empower`, `game-changer`, `cutting-edge`, `testament`, `robust`, `vibrant`, `dive into`, `next-level`, or `in today's fast-paced world`.
2. **Zero Em or En Dashes:** Ban em dashes (U+2014) and en dashes (U+2013) in all visible UI copy, headings, tooltips, and docs. Use periods, commas, colons, parentheses, or short separate sentences instead.
3. **Ban Synthetic Framing:** Delete "It is not just X, it is Y" formulas, empty hype adverbs (`effortlessly`, `instantly`, `revolutionize`), and three-buzzword stacks. Lead with concrete facts and exact numbers (`Compress PNGs in 40ms`, not `Effortlessly optimize your creative workflow`).
4. **Tight Rhythm:** Keep hero headlines `<= 8` words, hero subcopy `<= 18` words, UI body paragraphs `<= 3` lines, and navigation labels `1-2` words.

## 2. Concise Microcopy and Actionable Errors
1. **Verb + Object Buttons:** Label actions explicitly (`Save invoice`, `Export PNG`, `Delete workspace`). Hard-ban vague `OK`, `Submit`, `Yes`, `Continue`, or `Click here`.
2. **Persistent Visible Labels:** Place `<label>` (`1-3` words) above every field; never replace labels with `placeholder` text (placeholders vanish on typing and fail contrast checks).
3. **3-Part Error Formula:** Every error states (a) what failed, (b) concrete reason, and (c) exact recovery step:
   `Upload failed: file is 14 MB (limit 10 MB). Compress the PNG or choose a smaller file.`
   Never blame the user or print raw stack traces / error codes.
4. **Actionable Empty States:** State what belongs in the view plus 1 primary button (`No projects yet. Create your first project.`).
5. **Explicit Destructive Confirmations:** Name the target and permanent impact (`Delete "Q4 Ledger"? This permanently removes 128 entries.`) and match the confirm button verb (`Delete ledger`).

## 3. Multi-Language i18n Key Parity
1. **Zero Hardcoded UI Strings:** Move 100% of visible copy, `aria-label`s, `<title>`, `<meta description>`, and validation errors into structured locale dictionaries (`locales/en.json`, `locales/bg.json`, `locales/de.json`).
2. **Automated CI Parity Check:** Verify every locale file contains the exact same keys and identical interpolation tokens (`{count}`, `{name}`) as the primary locale; fail CI on missing keys, orphan keys, or silent untranslated fallbacks.
3. **ICU and Native `Intl`:** Use ICU MessageFormat (`plural`, `select`) plus `Intl.NumberFormat`, `Intl.DateTimeFormat`, and `Intl.RelativeTimeFormat`. Never concatenate translated string halves (grammar order differs across languages).
4. **Locale HTML Attributes:** Set `<html lang="xx" dir="ltr|rtl">` per route and emit reciprocal `<link rel="alternate" hreflang="...">` tags.

## 4. RTL Logical CSS and 35% Expansion Headroom
1. **Logical CSS Everywhere:** Use `margin-inline`, `padding-inline`, `inset-inline-start`, `inset-inline-end`, `border-inline-start`, and `text-align: start` instead of physical `left`/`right` so RTL layouts mirror cleanly without duplicate stylesheets.
2. **Directional Icon Mirroring:** Flip only directional icons (arrows, chevrons, back/forward, undo/redo) under `[dir="rtl"]`; never mirror clocks, checkmarks, media play triangles, or logos.
3. **35% Text-Expansion Budget:** Leave `>= 35%` horizontal breathing room in buttons, nav links, tabs, badges, and table headers (German, Russian, Greek, and Bulgarian expand `30-45%` over English).
4. **Overflow Protection:** Apply `min-width: 0` on flex/grid children, prefer clean line wrapping over `text-overflow: ellipsis` on critical buttons, and test longest locale strings at `390px` and `320px`.

## 5. Physical-to-Logical CSS and Copy Quick Reference
| Avoid (Slop / Physical CSS) | Use Instead (Direct / Logical CSS) |
| :--- | :--- |
| "Elevate your seamless workflow" | "Export 50 WebP images locally in 2s" |
| "Invalid input" | "Enter an email like name@domain.com" |
| `margin-left` / `margin-right` | `margin-inline-start` / `margin-inline-end` |
| `padding-left` / `padding-right` | `padding-inline-start` / `padding-inline-end` |
| `left: 16px` / `text-align: left` | `inset-inline-start: 16px` / `text-align: start` |

