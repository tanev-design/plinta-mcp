# 12. Plinta Steering Modes and Routing Contracts

Users can invoke Plinta with a plain request (auto-routed) or name an explicit steering mode. Each mode locks behavior, edit scope, and required output contract.

## 1. Mode Routing Rules
1. **Hard Token Cap:** Load at most **3 playbooks** per turn (this mode file + at most 2 matching domain playbooks from `node scripts/route.mjs`).
2. **Default Mode Inference:** Use `build` for creation/feature prompts, `audit` for critique/review prompts, `optimize` for speed/CWV prompts, and `teach` when the user asks to explain or learn.
3. **Stack Respect:** Never replace or add frameworks outside the workspace's existing `package.json` / config unless explicitly requested.

## 2. The 9 Steering Modes

1. **`build` (Create / Implement):**
   - **Behavior:** Run `scripts/route.mjs`, inspect workspace stack, implement the complete accessible feature/page/API end-to-end with zero placeholder stubs, and verify with syntax check + `node scripts/gate.mjs`.
   - **Output Contract:** Working production files + concise summary of files touched and gate/build output.
2. **`audit` (Read-Only Diagnostic):**
   - **Behavior:** Inspect code, layout, a11y, security, SEO, and performance WITHOUT modifying files unless explicitly asked to fix afterward.
   - **Output Contract:** Severity-ranked findings (`CRITICAL`, `HIGH`, `MEDIUM`, `LOW`) with `file:line`, concrete failure mechanism, and exact remediation.
3. **`polish` (Micro-Craft Pass):**
   - **Behavior:** Tighten spacing rhythm, concentric radii, fluid type hierarchy, contrast (`>= 4.5:1`), `:focus-visible` rings, `390px`/`320px` overflow, microcopy, and hover/press states (`< 240ms`) without altering layout architecture.
   - **Output Contract:** Focused diffs + concise checklist of craft fixes and `gate.mjs` pass.
4. **`bolder` (Raise Visual Conviction):**
   - **Behavior:** Amplify typographic contrast, asymmetric composition (`62/38` or thirds), material/light depth, and 1 deliberate signature motion moment while keeping WCAG AA contrast and zero AI slop.
   - **Output Contract:** Updated `:root` tokens and key layout/motion diffs + brief art-direction rationale.
5. **`quieter` (Strip Noise and Cognitive Load):**
   - **Behavior:** Remove decorative borders, redundant badges, nested cards, heavy shadows, and non-essential motion; raise active negative space toward `35-55%` and cut prose by `30-50%`.
   - **Output Contract:** Simplified diffs + bulleted list of removed elements.
6. **`harden` (Security and Edge-Case Lockdown):**
   - **Behavior:** Add strict Zod boundary validation, AuthZ/RLS checks, CSP/HSTS/nosniff headers, rate limiting, secret hygiene, error boundaries, offline/empty states, and `320px` + `35%` i18n overflow guards.
   - **Output Contract:** Hardened code diffs + threat/edge-case verification table.
7. **`optimize` (Measurable Performance Pass):**
   - **Behavior:** Target `LCP <= 1.8s`, `INP <= 200ms`, `CLS = 0.00`, eliminate N+1 queries, add FK/composite Postgres indexes, apply caching, and compress media/3D (AVIF/WebP/Draco/KTX2).
   - **Output Contract:** Measured before/after metrics (bytes, ms, query count, CWV) + exact diffs.
8. **`teach` (Guided Explanation):**
   - **Behavior:** Explain concepts in plain human language, define every technical term on first use, annotate small incremental steps with "why" rationale, and provide a runnable command to test each step.
   - **Output Contract:** Numbered walkthrough + concrete verification step the reader can run locally.
9. **`ship` (Final Production Release Gate):**
   - **Behavior:** Execute `node scripts/gate.mjs`, `tsc --noEmit` / syntax check, unit + Playwright E2E (`1440px` & `390px`) + axe a11y, SEO/meta/robots/sitemap check, `/api/health` verification, and rollback check.
   - **Output Contract:** Pass/Fail release readiness table + explicit `GO` or `NO-GO` verdict listing any blockers.

## 3. Agentic Workspace & Orchestration Discipline
1. **Three-Mode Boundary (Agent vs. Code vs. Chat):** Use persistent Agent teammates only for recurring roles with explicit Briefs and bounded memory; use repo-bound Code workspaces for terminals, diffs, and browser verification; use stateless Chat for throwaway brainstorming so project context stays clean.
2. **Session Concurrency Presets:** Default to **Solo** (1 focused agent) or **Pair** (1 builder + 1 blind reviewer). Escalate to **Swarm** (parallel workers) ONLY when tasks own non-overlapping files or isolated git branches/worktrees.
3. **Branch-Isolated Task Dispatch + Dual-Session Review:** For non-trivial refactors, dispatch edits onto an isolated git branch/worktree, then inspect the diff and visual verification from a separate fresh reviewer session before merging.
4. **Scheduled Routines Hygiene:** Run recurring automated workflows inside a fresh thread with explicit source-of-truth inputs, output format, and least-privilege approval boundaries.
