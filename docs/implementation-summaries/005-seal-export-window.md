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

1. **Unit tests:** `pnpm test` — window, overlap, missing watermark, same-day / catch-up stems; encrypt-failure leaves chain/`exported_at` untouched. `pnpm typecheck` is part of `pnpm test`.
2. **Preview:** Vercel Preview for PR #6 green after typecheck fix (`9115d01`).
3. **Production catch-up** (read-only check, 2026-12-17):

### Production catch-up commit `62d63e3`

Workflow: `workflow_dispatch` run [50113825044](https://github.com/sdnyco/senjafuda/actions/runs/50113825044) (`CATCHUP: 1`), committed as `62d63e3` (`data: nightly export 2026-12-17`).

1. **`git show --stat 62d63e3 -- data/era1/sealed`**
   - **Added:** `data/era1/sealed/2026-12-17-catchup.jsonl.age` (Bin 0 → 10720215 bytes)
   - **Modified:** `data/era1/sealed/chain.txt` — `1` insertion, `0` deletions (`1	0` numstat); diff is a single `+` line, no `-` lines
   - **No existing `.age` file modified** (`git show --diff-filter=M --name-only` under sealed `*.age` is empty)
   - Chain length 55 → 56

2. **Appended chain line**
   ```
   2026-12-17-catchup  89c6d96c1643a6596167e0100ad90f688a5c71a4ac28bb6b0c95ae1a5df1517c  5ba9354e9c02b97d18ae0840818c6f5676f8e87d16ae2c25933591cebe9041be
   ```
   - Stem is `2026-12-17-catchup`
   - Third field equals `sha256` of the previous line (`2026-12-17  349e15a1…`)

3. **`data/era1/exported_at`** = `2026-12-17T17:27:26.115Z` (catch-up timestamp; parent was `2026-12-17T09:00:17.005Z`)

4. **Job log counts:** `Sealed catch-up counts: visits=22833 drawings=234 census=626`

## Not done here

- Offline decrypt check of the catch-up file (author only).
