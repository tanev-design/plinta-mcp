# 09. Testing, CI/CD, and Zero-Downtime Launch

Treat every commit on `main` as production-ready. Automate static gates, dual-viewport Playwright + axe verification, isolated PR previews, and 1-click rollback.

## 1. Test Pyramid (Fast Signal First)
1. **70% Unit Tests (Vitest / `node:test`):** Verify pure business logic, pricing/tax math, date/timezone boundaries, Zod schemas, and permission evaluators. Keep full unit suite `< 5s`.
2. **20% Integration Tests:** Test API routes, SQL queries, migrations, Postgres RLS policies, and Stripe webhook signature + deduplication against a real test database.
3. **10% E2E Tests (Playwright):** Cover only revenue-critical and core journeys (auth, primary create/edit action, checkout, theme persistence, navigation) so suites stay fast and deterministic.

## 2. Playwright E2E (1440px & 390px) and Axe A11y
1. **Production Build Target:** Run Playwright strictly against `npm run build && npm run start` (never dev mode) so bundles, SSR, headers, and caching match production.
2. **Dual-Viewport Assertions:** Test key routes at desktop (`1440x900`) and mobile (`390x844`), asserting:
   - `0` `console.error` events and `0` uncaught `pageerror` exceptions.
   - `0` HTTP `5xx` responses or broken images (`img.complete && img.naturalWidth > 0`).
   - `document.documentElement.scrollWidth <= window.innerWidth` (zero horizontal overflow).
3. **Automated Axe WCAG 2.2 AA:** Run `@axe-core/playwright` (`withTags(["wcag2a", "wcag2aa", "wcag22aa"])`) across both light and dark modes; fail CI on any `critical` or `serious` finding.
4. **Zero Flake Discipline:** Use web-first assertions (`await expect(el).toBeVisible()`) and deterministic seed data; hard-ban `page.waitForTimeout()`.
```js
for (const vp of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  await page.setViewportSize(vp);
  await page.goto(url, { waitUntil: "networkidle" });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);
  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag22aa"]).analyze();
  expect(axe.violations.filter((v) => ["critical", "serious"].includes(v.impact))).toEqual([]);
}
```

## 3. GitHub Actions CI Pipeline
1. **Parallel Required Checks:** Run `typecheck` (`tsc --noEmit`), `lint`, `node scripts/gate.mjs`, `unit/integration`, `build`, and `playwright` on every PR with cached `node_modules` and Playwright browsers.
2. **Failure-Only Artifacts:** Upload Playwright traces (`trace: "on-first-retry"`), HTML report, and screenshots ONLY on failure (`retention-days: 7`) to keep CI fast and lean.
3. **Supply-Chain Hygiene:** Install with `npm ci` (locked versions), fail on high/critical CVEs (`npm audit --audit-level=high`), and scan PR diffs for leaked secrets.

## 4. Isolated Preview URLs and Atomic Edge Deploy
1. **Ephemeral PR Previews:** Deploy every pull request to an isolated Preview URL bound to preview environment variables and a staging/branch database (never production credentials).
2. **Expand-Contract DB Migrations:** Run backward-compatible schema changes (add nullable column -> backfill -> dual-write -> drop old column in a later deploy) BEFORE routing traffic to new code.
3. **Atomic Zero-Downtime Promotion:** Build immutable artifacts once, verify smoke checks, and switch traffic atomically on Edge/Pages or health-checked blue-green containers.

## 5. `/api/health`, Structured Logs, Error Budgets, and Rollback
1. **Health Endpoint (`GET /api/health`):** Ping DB/cache with a `2s` timeout and return HTTP `200` (`{ "status": "ok", "db": "ok", "version": "<git-sha>", "uptimeSec": 123 }`) or `503` on dependency failure without exposing secrets.
2. **Structured JSON Logging:** Emit single-line JSON (`timestamp`, `level`, `requestId`, `method`, `route`, `status`, `durationMs`); redact `Authorization`, `Cookie`, tokens, and PII before output.
3. **Error Budget and Alerts:** Define availability SLO (`99.9%` = `43.8 min/mo` error budget) and trigger alerts on `5xx > 1%` over `5 min` or `p95 latency > 800ms`.
4. **Verified 1-Click Rollback:** Confirm instant promotion of the previous immutable deployment artifact (and backward-compatible schema) BEFORE opening production traffic.
