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

**Date:** 2026-12-19  
**Database:** Neon `dev` branch. Host `ep-long-base-b9nilytg-pooler.c-7.eu-central-1.aws.neon.tech`, endpoint `ep-long-base-b9nilytg`, branch `br-sparkling-frog-b9grpqiu`. Distinct from the read-only export host `ep-tiny-violet-b9mxedbl-…`. Before any write the branch had only pilot `answers`/`tokens` (no `visits`). Migrations `0000`–`0003` were applied on that host. Fixture: frame 15, 93 valid cells.  
**Runtime:** Next.js 16.5.2, local `pnpm build` + `next start` on port 3018.  
**Safety:** connection string not printed or committed. Local `LINK_SIGNING_SECRET` was a throwaway for this run. The profiler fail-opens Upstash so it does not share Preview/Production Redis.  
**Measurement:** each route starts a fresh `next start`. Cold is the first request after the TCP port is listening. Warm is the median of 20 further requests. Times below are wall ms. macOS `ps` CPU is 10 ms resolution. Wall time includes Neon wait, which is not Active CPU.

### Per route

| Route | Status | Cold ms | Warm ms | Biggest single cost |
|---|---:|---:|---:|---|
| `/` | 200 | 794 | 118 | Cold start / module init (~676 ms of the cold wall) |
| `/s/{v}/draw` | 200 | 808 | 151 | Cold start / module init (~657 ms) |
| expired `draw/{pid}` | 302 | 703 | 98 | Cold start / module init (~605 ms) |
| `decline/{rid}` | 302 | 614 | 97 | Cold start / module init (~517 ms) |
| census GET | 200 | 818 | 185 | Cold start / module init (~633 ms) |
| census write | 302 | 826 | 129 | Cold start / module init (~697 ms) |
| stale draw | 200 | 682 | 39 | Cold start / module init (~642 ms) |
| stale decline | 200 | 740 | 54 | Cold start / module init (~686 ms) |
| stale census | 200 | 1045 | 44 | Cold start / module init (~1002 ms) |
| expired `fresh` | 200 | 415 | 9 | Cold start / module init (~406 ms) |
| `/sign` | 200 | 770 | 156 | Cold start / module init (~614 ms) |
| `/robots.txt` | 200 | 438 | 6 | Cold start / module init (~432 ms) |

Warm canvas pages (`/`, draw, census GET, `/sign`) stay around 118–185 ms. Warm stale pages and expired `fresh` are 9–54 ms. `/robots.txt` warm is 6 ms.

### Split (where practical)

In-process, after warmup, on this machine:

| Work | Time |
|---|---:|
| Import canvas / signing / visits / CanvasPre / db | 38.6 ms |
| `renderCanvasText` (15×15, 93 cells) | 0.11 ms |
| `CanvasPre` `renderToStaticMarkup` (006 spans) | 7.9 ms |
| `signPayload` | 0.013 ms |
| `verifySignature` | 0.012 ms |

`pre.textContent` identity held on the 15×15 markup. Signing is negligible next to a warm request. Canvas React markup is ~8 ms, well below warm canvas-page wall times, so the remaining warm cost is request work around Neon (and HTML/RSC), not glyph layout or HMAC.

Process listen before the first request was ~410–680 ms. First-request CPU was ~470–770 ms; warm CPU medians were 10–50 ms.

Revision 2 can use these numbers. The largest practical costs are cold start on every fresh process, then warm work on canvas-bearing pages.

## Follow-ups

- Claude writes Revision 2 from the profile table above.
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
