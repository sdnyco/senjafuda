# Implementation summary — 005 seal export window

**Date:** 2026-12-17  
**Spec:** `/docs/specs/005-seal-export-window-spec.md`  
**Branch:** `seal-export-window`

## What changed

Fixes the sealed delta window so every era-1 row reaches an `age`-encrypted file. Previously each nightly file held only rows from midnight UTC until the export ran that day; late-day rows (and the missed 2026-12-02 run) never appeared in sealed files. Nothing was missing from the database.

This changes only the export path (`scripts/export.ts`, the export workflow, Preview dry-run, `data/README.md`). It is not a new era.

### Behaviour

- **Watermark** = previous `data/era1/exported_at` (committed each run). Delta = rows whose primary timestamp or `updated_at` is `>= watermark − 10 minutes`. Overlap is intentional.
- Missing/unparsable `exported_at` → every era-1 row (logged).
- **`exportedAt`** from `SELECT now()` (same clock as row timestamps).
- **Never overwrite** sealed files or chain lines. Same-day re-runs use `YYYY-MM-DD.2`, `.3`, …; catch-up re-runs use `-catchup.2`, ….
- **`catchup: true`** workflow input → only `YYYY-MM-DD-catchup.jsonl.age` (full dump), one chain append, then sets `exported_at`. No same-run daily delta.
- Cron `17 2 * * *`; `concurrency: { group: export, cancel-in-progress: false }`.
- Watermark older than 36 hours → job summary line (no failure).

### Shared helpers

`src/lib/sealed-export-window.ts` — window start, row filter, next stem, watermark age. Used by the export script, `/api/test/export-dry-run`, and unit tests.

`src/lib/sealed-export-commit.ts` — encrypt → verify non-empty `.age` → append chain → write `exported_at` last. Missing recipient or age failure throws (exit non-zero); chain and `exported_at` are not updated; temp plaintext is removed in `finally`. Public `canvas.*` / `totals.json` / vocab are written only after a successful seal. Workflow checks out `ref: main` so queued runs see the latest watermark/chain. `data/era1/sealed/*.jsonl` is gitignored.

### Dry-run

Preview `POST /api/test/export-dry-run` accepts optional `{ catchup?: boolean, watermark?: string }` and returns per-table `counts` (plus totals) without logging sealed plaintext beyond that. Empty body / no watermark → every row (same as missing `exported_at`). Smoke §14 shape (`plaintextBase64`, `deltaHash`, `chainLine`) unchanged.

### Docs

- Spec checked in at `/docs/specs/005-seal-export-window-spec.md`.
- `data/README.md`: era-1 public + sealed subsections; dated sealed-window note (assumes catch-up is dispatched the same UTC day as merge; amend the note if not).

## Verification

1. **Unit tests:** `pnpm test` — window, overlap, missing watermark, same-day / catch-up stems.
2. **Preview (manual):** dry-run with `{ catchup: true }` → `counts.visits === counts.visitsTotal` (same for drawings/census); dry-run with a recent `watermark` → smaller delta counts.
3. **Production after merge (author):** `workflow_dispatch` with `catchup: true`. Confirm commit adds only `-catchup.jsonl.age` + one `chain.txt` line under `data/era1/sealed/` (no modifications to existing sealed files). Do not dispatch from this PR.

## Not done here

- Production catch-up dispatch (post-merge).
- Offline decrypt check of the catch-up file (author only).
