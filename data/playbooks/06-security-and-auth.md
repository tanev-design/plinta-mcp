# 06. Security, Authentication, RLS, and OWASP Hardening

Enforce least privilege across transport headers, session cookies, API handlers, and database row policies. Never rely on client-side checks or hidden UI for security.

## 1. AuthN vs AuthZ Discipline
1. **Distinct Checks:** AuthN proves who the caller is; AuthZ proves that caller is allowed to perform this specific action on this specific record.
2. **Deny-by-Default Everywhere:** Enforce AuthN + AuthZ on EVERY API route, Server Action, and resolver. Never trust client-sent `userId`, `orgId`, `role`, `plan`, or `price`.
3. **Password Storage:** Hash passwords strictly with `Argon2id` (`>= 19MiB` memory, `>= 2` iterations) or `bcrypt` (`cost >= 12`); ban MD5, SHA-1, and unsalted hashes.

## 2. Cookies and OAuth 2.0 PKCE / OIDC
1. **Hardened Session Cookies:** Store session IDs in `HttpOnly; Secure; SameSite=Lax; Path=/` cookies (never `localStorage` or `sessionStorage`). Rotate session tokens on login and privilege elevation; enforce idle + absolute TTLs.
2. **OAuth 2.0 PKCE (`S256`) + OIDC:** Use Authorization Code flow with PKCE `S256`, cryptographic `state` (`>= 128` bits) against login CSRF, and OIDC `nonce` against replay.
3. **Strict JWT Validation:** Verify signatures against the provider's JWKS and assert `iss`, `aud`, `exp`, and `nbf`. Keep access tokens short (`5-15 min`) and rotate refresh tokens with reuse detection.

## 3. Postgres Row Level Security (RLS)
1. **Enable Everywhere:** Run `ALTER TABLE public.records ENABLE ROW LEVEL SECURITY;` on every exposed table (default-deny when no policy matches).
2. **Cached Subquery Policy Pattern:** Wrap auth function calls in scalar `SELECT` so Postgres evaluates once per statement (`initPlan`) rather than per row, and always index `user_id`:
```sql
CREATE INDEX idx_records_user_id ON public.records (user_id);
CREATE POLICY records_owner_all ON public.records FOR ALL
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);
```
3. **Service Key Isolation:** Keep `service_role` / admin DB credentials strictly server-side; never bundle them into browser code.

## 4. OWASP Top 10 Core Defenses
1. **SQL Injection:** Parameterize 100% of queries (`$1, $2` or typed ORM bindings); map dynamic `ORDER BY` / column names through an explicit static allowlist.
2. **XSS Prevention:** Rely on framework auto-escaping; sanitize unavoidable rich HTML with `DOMPurify` (strict tag/attr allowlist); ban `eval`, `new Function`, and raw `dangerouslySetInnerHTML` on user data.
3. **CSRF Protection:** Pair `SameSite=Lax/Strict` cookies with strict `Origin` / `Referer` validation (or double-submit CSRF token) on all mutating verbs.
4. **IDOR Prevention:** Scope every single query/mutation by owner or tenant (`WHERE id = $1 AND user_id = $2`) so guessing another ID returns `404`/`403`.
5. **SSRF Protection:** For server-side URL fetches, require `https:`, validate resolved IPs, and block private/metadata ranges (`127.0.0.0/8`, `10.0.0.0/8`, `169.254.169.254`, `::1`).

## 5. Security Headers, Rate Limits, and Secret Hygiene
1. **Mandatory Response Headers:**
   - `Content-Security-Policy: default-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none';` (+ script nonces/hashes)
   - `Strict-Transport-Security: max-age=31536000; includeSubDomains; preload`
   - `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, minimal `Permissions-Policy`.
2. **Rate Limiting:** Enforce sliding-window limits per IP and account (`5-10 req/min` on login/OTP/reset; `60-120 req/min` on APIs) returning `429` + `Retry-After`.
3. **Zero Leaked Secrets:** Add `.env*` to `.gitignore`, never expose secrets via `NEXT_PUBLIC_*`/`VITE_*`, scrub auth headers from logs, rotate leaked keys immediately, and run `node scripts/gate.mjs`.
4. **Agent Credential Vault & Write Approval Gateways:** When building AI tools or MCP bridges, store OAuth tokens and API keys strictly in the host app layer pinned to exact target host/path rules (never pass raw secrets into LLM prompts or chat history). Auto-allow read-only lookups; gate every external write, deletion, or billable spend behind an explicit human approval card displaying service, target resource, and estimated cost.
