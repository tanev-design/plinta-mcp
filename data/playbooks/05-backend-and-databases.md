# 05. Backend APIs, Postgres, Caching, and Payments

Validate every external boundary strictly, keep SQL query plans indexed and constant-count, and make asynchronous workflows and payment webhooks idempotent.

## 1. REST and GraphQL Contract Design
1. **REST Resource Discipline:** Version routes under `/api/v1/`, use plural resource nouns (`/orders`, `/projects/:id`), and return exact HTTP codes (`200`, `201`, `204`, `400`, `401`, `403`, `404`, `409`, `422`, `429`).
2. **RFC 9457 Problem Payloads:** Return consistent error JSON (`{ type, title, status, detail, requestId, errors }`) with zero stack traces or raw database messages.
3. **GraphQL Limits:** Enforce max query depth (`<= 6`), query complexity cap, persisted allowlisted queries in production, and DataLoader batching on every relation.

## 2. Zod Boundary Validation
1. **Strict Entry Parsing:** Parse request JSON, query params, route params, env vars, and third-party webhook payloads through `.strict()` Zod schemas before touching business logic or DB queries.
2. **Explicit Output DTOs:** Project only safe public columns (`SELECT id, name, created_at`) so internal fields (`password_hash`, `stripe_customer_id`, soft-delete flags) never serialize accidentally.

## 3. Postgres Schema and B-Tree Indexing
1. **Normalized 3NF Schema:** Enforce `NOT NULL`, `FOREIGN KEY`, `UNIQUE`, and `CHECK` constraints in Postgres; use `timestamptz` (UTC) for timestamps and integer minor units (`bigint` cents) or `numeric(12,2)` for money (never `float`).
2. **Index Every Foreign Key:** Postgres does NOT auto-index foreign key columns. Add explicit B-tree indexes on EVERY FK column to prevent sequential scans during joins and cascading deletes.
3. **Composite Index Ordering:** Order multi-column indexes equality-columns-first, range/sort-columns-last (e.g. `CREATE INDEX idx_orders_org_status_created ON orders (org_id, status, created_at DESC);`). Verify with `EXPLAIN (ANALYZE, BUFFERS)`.
4. **Pooled Connections + Timeouts:** Connect serverless handlers through PgBouncer / Supavisor transaction pooling and set `statement_timeout = '5s'`.

## 4. Zero N+1 Queries and Cursor Pagination
1. **Batch Related Fetches:** Never query the database inside a `for`/`map` loop. Replace N+1 loops with SQL `JOIN`, `WHERE parent_id = ANY($1)`, Prisma `include`, or Drizzle `with`.
2. **Keyset Cursor Pagination:** Ban `OFFSET` on tables `> 10k` rows. Use an opaque base64 cursor encoding `(created_at, id)` and cap `limit <= 100`:
```sql
SELECT id, title, created_at FROM items
WHERE org_id = $1 AND (created_at, id) < ($2, $3)
ORDER BY created_at DESC, id DESC LIMIT $4;
```

## 5. Redis / Edge Caching and Background Queues
1. **Cache-Aside + Write Invalidation:** Use versioned keys (`v1:org:{id}:stats`), bounded TTLs (`30-300s`) with `+-10%` jitter, and synchronous cache invalidation/revalidation immediately after every write mutation.
2. **Durable Queues:** Move email sending, PDF/media jobs, AI inference, and outbound webhooks off the HTTP request path into durable queues (BullMQ, Upstash QStash, Trigger.dev, Inngest) with exponential backoff (`3-5` retries), dead-letter queues (DLQ), and idempotency keys.

## 6. Idempotent Stripe Webhooks
1. **Verify Raw Signature:** Read exact unparsed bytes (`await req.text()` or raw `Buffer`) and call `stripe.webhooks.constructEvent(rawBody, sig, process.env.STRIPE_WEBHOOK_SECRET)`. Return `400` on signature mismatch.
2. **Unique `event_id` Deduplication:** Inside the same DB transaction as fulfillment, run:
```sql
INSERT INTO processed_stripe_events (event_id) VALUES ($1) ON CONFLICT (event_id) DO NOTHING;
```
   If `rowCount === 0`, skip fulfillment and return `200` immediately.
3. **Fast 200 ACK (`< 5s`):** Commit entitlement state or enqueue slow work quickly; never grant paid access solely from a client redirect URL.
