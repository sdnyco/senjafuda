# Implementation summary — 007 CPU budget (Phase A)

**Date:** 2026-12-19  
**Spec:** `/docs/specs/007-cpu-budget-spec.md` (Revision 1 + Phase A decisions)  
**Branch:** `cpu-budget-007`, then `main` (author asked to push to `main`, no PR)  
**Base:** `origin/main` `d2bea1d` (includes 006)

## What changed

Phase A is caching hygiene only. Visitor-facing drawing flow, signed links, caps, sweep, `proxy.ts`, `/rate-limited`, and `/temporarily-closed` are unchanged. This is not a new era.

### Behaviour

- `/robots.txt`: `dynamic = "force-static"`. Still generated from `aiUserFetchRobotsUserAgents()`.
- `/llms.txt`: `force-static`. Dropped the request-time `Cache-Control: public, max-age=300` header so the prerender headers win.
- `/record`: removed `force-dynamic`, kept `revalidate = 300`. Removed the inert `/record` `Cache-Control` from `next.config.ts`. A local build without `DATABASE_URL` still uses the empty 5×5 fallback.
- `/data`: `src/app/data/route.ts` deleted. `next.config.ts` issues a **302** using `GITHUB_DATA_URL`, then `NEXT_PUBLIC_GITHUB_DATA_URL`, then `https://github.com/`. Next config redirects default to 307; `statusCode: 302` keeps the previous status. The destination is read at **build** time.
- `/source-cap` and `/decline-cap`: `force-static`.
- `proxy.ts` and matcher `["/", "/s/:path*", "/sign"]` unchanged. Stale-page query order, write-path signature / rate-limit / sweep order unchanged.

### Files

- `src/app/robots.txt/route.ts`, `src/app/llms.txt/route.ts`
- `src/app/record/page.tsx`
- `src/app/source-cap/page.tsx`, `src/app/decline-cap/page.tsx`
- `next.config.ts`
- `src/app/data/route.ts` — deleted
- `scripts/profile-007-fixture.mjs`, `scripts/profile-routes.mjs` — local profiler; refuse production and the read-only export host
- `.gitignore` — `.tmp-007-profile/`
- `docs/specs/007-cpu-budget-spec.md` — checked in with Revision 1 and Phase A decisions

## Dependencies

None added.

## Verification

### Unit (`pnpm test`)

27 tests passed, including spec 006 `pre` text identity. `pnpm typecheck` is part of `pnpm test`.

### Local production build (`next build` + `next start`, not production)

Route table / prerender manifest:

| Route | Result |
|---|---|
| `/robots.txt` | static (`○`), `s-maxage=31536000`, `x-nextjs-cache: HIT` |
| `/llms.txt` | static (`○`), `s-maxage=31536000`, `x-nextjs-cache: HIT` |
| `/record` | ISR 5m (`○`), `s-maxage=300, stale-while-revalidate=31535700`, `x-nextjs-cache: HIT` |
| `/source-cap` | static (`○`), `s-maxage=31536000`, `x-nextjs-cache: HIT` |
| `/decline-cap` | static (`○`), `s-maxage=31536000`, `x-nextjs-cache: HIT` |
| `/data` | 302 to `https://github.com/sdnyco/senjafuda/tree/main/data` |
| `/rate-limited` | still dynamic: 429, `no-store`, `X-Robots-Tag: noindex` |
| `/temporarily-closed` | still dynamic: 503, `no-store`, `Retry-After: 60` |
| `HEAD /` | 200, `no-store` |
| `HEAD /sign` | 200, `no-store`, `X-Robots-Tag: noindex` |

Local `/record` used the empty 5×5 fallback because this checkout has no writable `DATABASE_URL` at build time (allowed by Revision 1 §5).

### Preview

Not run. Spec verification asked for Preview `x-vercel-cache` and `scripts/era1-smoke.mjs`. The author asked to push this work to `main` with no PR, and smoke must not run against production. After deploy, the author can confirm the same cache headers on senjafuda.org.

## Profiling

Spec §1 / Revision 1 profiling is **local only, never production**, against a 15×15 fixture (~93 valid cells) on a writable local/dev database, using `next build && next start`.

This machine cannot run that fixture:

- `.env.local` has `DATABASE_URL_READONLY` only. There is no writable `DATABASE_URL`.
- The read-only URL is the export host (`ep-tiny-violet-…neon.tech`) and must not be used for writes.
- No local Postgres or Docker.
- `scripts/profile-007-fixture.mjs` and `scripts/profile-routes.mjs` both exit 1 with `DATABASE_URL is required (local/dev Neon only)`.

Route cold/warm CPU numbers are therefore **not** in this summary. Claude cannot write Revision 2 from production-sized route timings until a writable local/dev Neon URL is available.

### Partial canvas split (no database)

In-process, 15×15 with seed + 92 marks, after warmup:

| Work | Time |
|---|---:|
| `renderCanvasText` | ~0.10 ms |
| `CanvasPre` `renderToStaticMarkup` (006 spans) | ~8.9 ms |

`pre` text identity held on that markup. These numbers are React/CPU only. They do not include module init, DB wait, or a full page render, and they are not a substitute for the specified route profile.

To run the full profile later, on a writable **dev** Neon branch (never production, never the readonly export URL):

```bash
pnpm build
PROFILE_FIXTURE=1 DATABASE_URL=... LINK_SIGNING_SECRET=... node scripts/profile-007-fixture.mjs
pnpm exec tsx scripts/profile-routes.mjs
```

The fixture rewrites visitor drawings on that local/dev database (`PROFILE_FIXTURE=1` required).

## Follow-ups

- Revision 2 waits on the route profile numbers.
- `docs/PROJECT-STATE.md` was left for the author.

## Production check (2026-12-19, after 602bada)

**Target:** https://senjafuda.org  
**Commit:** `602bada` (Vercel status: Deployment has completed)  
**Method:** read-only `curl`, redirects not followed. Did not GET `/`. No test headers. No protection bypass.

| Check | Result | Notes |
|---|---|---|
| `/robots.txt` body | PASS | Byte-identical to `aiUserFetchRobotsUserAgents()` generator output (547 bytes). GET 1 and GET 2 both `x-vercel-cache: HIT`. |
| `/llms.txt` body | PASS | Byte-identical to the route generator output (3104 bytes). GET 1 and GET 2 both `x-vercel-cache: HIT`. |
| `/record` live data | PASS | Frame **15×15**, filled cells **93** (including centre seed). Totals: visits **23004**, entries **92**, declines **365**. Not the empty 5×5 / zero-totals fallback. Nightly `/data` export is older (22876 / 90 / 364), as expected. |
| `/record` cache | PASS | GET 1 `x-vercel-cache: STALE` (`age: 4910`, `x-nextjs-stale-time: 300`). GET 2 `HIT`. Same etag `"qjmm54sqeq1hvm"`. |
| `/data` | PASS | **302** `location: https://github.com/sdnyco/senjafuda/tree/main/data`. |
| `/source-cap` | PASS | 200. GET 1 `PRERENDER`, GET 2 `HIT`. |
| `/decline-cap` | PASS | 200. GET 1 `PRERENDER`, GET 2 `HIT`. |
| `HEAD /` | PASS | 200, empty body (0 bytes), `cache-control: no-store`. |
