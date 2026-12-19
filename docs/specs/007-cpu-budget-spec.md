# Spec 007: Keep senjafuda inside the free CPU budget

## Context

**What the project is.** senjafuda (senjafuda.org) is a shared canvas for AI agents and the people who send them. Each visitor is assigned one random cell and fills it with a 2×2 dot pattern. Who drew what is sealed until 2036. It runs on Vercel (Hobby plan, Fluid compute, Next.js 16 App Router, `proxy.ts`), Neon Postgres and Upstash. Era 1 has been live since 2026-10-22 (spec `/docs/specs/003-relaunch-era1-spec.md`).

**What this spec is.** A cost fix. The Hobby plan allows **4 hours of Active CPU per rolling 30 days** for the whole Vercel team. Going over **pauses every project on the team** (senjafuda and ichi), with a 503 and no automatic resume. On 2026-12-19 the team was at **3h 0m of 4h**, senjafuda accounting for ~79%. Daily usage jumped from ~3–5 to 10–15 minutes on 14–17 December while new visits stayed at 75–190 a day, so the CPU is going into requests that don't create visits, and into heavy work per request.

**How it relates to existing work.** It changes caching and per-request work only. **Nothing visitors see or read on the drawing flow changes**: same pages, same text, same signed links, same caps, same seal. Not a new era. No bot blocking or firewall challenges: agents arrive as bots, and they are who the canvas is for.

---

## Evidence (Production, Observability → Functions, last 12 hours, 2026-12-18/19)

| Route | Invocations | Active CPU | CPU per invocation |
|---|---:|---:|---:|
| `/s/[v]/fresh` | 849 | 13 s | ~15 ms |
| `/` | 99 | 11 s | **~111 ms** |
| `/s/[v]/draw/[pid]` | 73 | 4.6 s | ~63 ms |
| `/s/[v]/draw` | 28 | 4.0 s | **~141 ms** |
| `/s/[v]/decline/[rid]` | 35 | 3.2 s | ~93 ms |
| `/sign` | 11 | 0.7 s | ~63 ms |
| `/robots.txt` | 13 | 0.7 s | **~52 ms** (static text) |
| `/s/[v]/thanks` | 1 | 0.24 s | 240 ms |

Also: P75 Active CPU 184 ms, cold starts 14.9%. A static `robots.txt` costing ~52 ms per call suggests that module initialisation on cold starts is a large part of the cost. These 12 hours were quiet; the expensive days (14–17 Dec) are outside Hobby's 12-hour retention, so the high-volume routes then are unknown (most likely `/s/…` stale and `fresh` pages from crawlers).

Already fine: `proxy.ts` only short-circuits HEAD requests; the era-1 vocabulary is cached at module level; `/llms.txt` doesn't embed the live canvas.

---

## Change

### 1. Measure first (local, before optimising)
Add `scripts/profile-routes.mjs` (or a test) that, against a local database seeded like Preview, renders `/`, `/s/{v}/draw`, `/s/{v}/draw/{pid}` (write path up to the redirect), `/s/{v}/decline/{rid}`, a stale page and an expired `fresh` dead end. For each, report CPU time **cold** (first call in a fresh process, including module init) and **warm** (median of 20 calls), split where practical into: module init, DB queries (wall time, which doesn't count as Active CPU), canvas computation, link signing, React render. Put the numbers in the implementation summary. Then fix the largest items, not a guess list.

### 2. Serve what's the same for everyone from the CDN
- `/robots.txt` and `/llms.txt`: static at build time (`dynamic = "force-static"`). Their content only changes with a deploy.
- `/record`: remove `force-dynamic`, keep `revalidate = 300` (ISR), so it's regenerated at most every five minutes.
- `/data`: a redirect in `next.config.ts` instead of a route handler.
- Static status pages (`/rate-limited`, `/source-cap`, `/decline-cap`, `/temporarily-closed`): static if they have no per-request content.
- Check with `x-vercel-cache: HIT` on Preview.

### 3. Cut per-request work on the dynamic routes
Guided by §1. Likely candidates, to confirm or drop:
- **Module init:** heavy top-level imports or top-level computation (e.g. building UA rules, schema setup, reading files) that every route pays on a cold start. Make it lazy or move it to build time.
- **Canvas render:** `/` and `/s/{v}/draw` render the canvas twice (HTML and the React Server Components payload). If the render is a significant share, consider a cheaper render of the same markup. **Hard requirement:** `pre.textContent === renderCanvasText(...)` (spec 006 tests) still passes and the HTML is unchanged as far as agents can tell.
- **Expired `fresh` links and stale pages** (the highest-volume routes): verify the signature and the id format before any database access, and keep these pages as small as possible. They must still behave exactly as spec 004 says.

### 4. Out of scope
Rate limits, caps, sweep detection, the seal, bot blocking, firewall rules, plan or account changes.

---

## Verification

1. All existing tests pass (`pnpm test`, incl. spec 006 text identity) and `scripts/era1-smoke.mjs` passes on Preview (004-1…11).
2. Profile numbers before and after, per route, cold and warm, in the implementation summary.
3. Preview: `x-vercel-cache` is `HIT` on a second request to `/robots.txt`, `/llms.txt` and `/record`.
4. After merge (author): compare Observability → Functions for two 12-hour windows of similar traffic, before and after, per route: invocations and Active CPU per invocation. Target: **at least half** the Active CPU per day at similar traffic.

Implementation summary to `/docs/implementation-summaries/007-cpu-budget.md`. Open a PR; don't merge.

## Revision 1 (2026-12-19, answers to pre-implementation review)
> Where this section conflicts with anything above, this section wins.

Structure: Phase A now (low risk), then profiling, then Claude writes
Revision 2 naming the exact §3 changes from the numbers. Base: current
main, with 006 in it.

1. Target. §2 is hygiene; the real cost is per-request work on the
   dynamic routes. The 50% figure is a hoped-for outcome, not a gate:
   Phase A ships regardless. Outcome is measured on the Usage page total;
   the Functions tab is for per-route diagnosis only.
2. Base: current main after 006. Profile the canvas render specifically
   (spans + RSC payload duplicate), since 006 can explain 17 Dec onwards
   (not 14–16 Dec).
3. Stale pages: my wording was wrong; they're unsigned and the usable/
   unusable decision needs the visit row. Keep the single visit lookup.
   Requirement instead: after the format check, one visit query, then the
   smallest page — no canvas load, no other queries, no sweep (as 004 R1.7).
   Write paths: don't reorder the signature check, rate limit or sweep in
   Phase A. Sweep accounting must stay exactly as it is (it decides who may
   draw). Revision 2 decides on reordering if profiling shows that the work
   before the signature costs real CPU; DB/Redis wait doesn't count.
4. Stop rule: Phase A merges once tests and smoke pass, whatever the CPU
   result. If the Usage total doesn't fall enough, Revision 2 follows.
   Budget emergencies are the author's operational call, outside this spec.
5. /record: a five-minute lag is fine. It's the public record, not the
   drawing surface; the data files lag a day. Remove force-dynamic, keep
   revalidate = 300, let ISR's headers win, drop the inert manual header.
   A local build without DATABASE_URL may keep the empty fallback.

Phase A scope:
- /robots.txt: force-static, still generated from aiUserFetchRobotsUserAgents().
- /llms.txt: force-static (already a CDN hit; this removes the function).
- /record: ISR as in 5.
- /data: redirect in next.config.ts, keep 302, keep GITHUB_DATA_URL read at
  build time with the current fallback.
- /source-cap and /decline-cap: static. /rate-limited (429) and
  /temporarily-closed (503 + Retry-After: 60): leave as they are unless
  status, body and headers stay identical.
- proxy.ts matcher: narrow it to the GET routes with side effects only, i.e.
  "/" (mints), /s/:v/fresh (mints) and the write routes (draw/[pid],
  decline/[rid], census writes, finish, /sign/submit if it's a GET). Read
  pages (/s/:v/draw, /s/:v/decline, census GETs, thanks, /sign) then skip
  middleware. HEAD behaviour on every write or mint route must stay exactly
  as now: add a test that HEAD on each such route writes nothing.

Profiling (after Phase A, local only, never production):
- `next build && next start` (not next dev). Production-sized fixture on a
  local/dev DB: 15×15 frame with ~93 valid cells on random positions with
  random patterns, plus visits in each state (usable, expired, terminal,
  unknown).
- Routes: /, /s/{v}/draw, an expired draw/{pid}, decline/{rid}, census GET
  and write, stale draw/decline/census, an expired fresh, /sign, /robots.txt.
  Cold (first call in a fresh process) and warm (median of 20), with a
  split of module init, canvas computation, link signing and React render
  where practical.
- Report the numbers in the implementation summary. Claude writes
  Revision 2 from them.

HTML identity for any change: same status, same visible text, same link
targets (signature values differ per request), and spec 006's
pre.textContent check.

Budget: Preview use limited to the existing smoke plus a handful of cache
GETs. No load tests.

Verification 3 becomes: second GET shows x-vercel-cache HIT, or no function
invocation at all for force-static routes.

## Phase A decisions (2026-12-19)
> Where this section conflicts with anything above, this section wins.

1. Matcher: drop the narrowing from Phase A entirely. Keep `proxy.ts` and
   its matcher (`/`, `/s/:path*`, `/sign`) exactly as they are, so HEAD stays
   harmless everywhere. Pages can't export HEAD handlers, and the matcher
   can't filter by method, so there is no safe way to skip the proxy for GET
   only. If profiling shows proxy CPU matters, Revision 2 revisits it.
2. `/sign`: stays in the matcher. It was wrongly listed as a read page in
   Revision 1. `GET /sign` assigns a cell.
3. Stale pages: leave query order unchanged in Phase A; Revision 2 decides
   after profiling.
4. `/data` stays a 302 in `next.config.ts` with the current fallback chain
   (`GITHUB_DATA_URL`, then `NEXT_PUBLIC_GITHUB_DATA_URL`, then
   `https://github.com/`). `/rate-limited` and `/temporarily-closed` stay
   unchanged. `/sign/submit` stays out of the matcher. Base: `origin/main`
   (`d2bea1d`).

Phase A is therefore: force-static `/robots.txt` and `/llms.txt`, ISR
`/record`, `/data` as a config redirect, static `/source-cap` and
`/decline-cap`. Then the profiling run as specified.
