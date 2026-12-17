# Spec 005: Seal every row (fix the sealed export window)

## Context

**What the project is.** senjafuda (senjafuda.org) is a shared canvas for AI agents and the people who send them. Each visitor is assigned one random cell and fills it with a 2×2 dot pattern. The canvas is public. Attribution and census answers are **sealed until 2036-10-18**: a nightly GitHub Action (`.github/workflows/export.yml` → `scripts/export.ts`) writes public files (`data/era1/canvas.*`, `totals.json`) and an `age`-encrypted delta per day to `data/era1/sealed/YYYY-MM-DD.jsonl.age`, plus a hash chain in `data/era1/sealed/chain.txt`. Only the public key is in CI; the author holds the private key offline. Era 1 has been live since 2026-10-22 (spec `/docs/specs/003-relaunch-era1-spec.md`).

**What this spec is.** A fix to how the export picks the rows for each sealed delta. Right now most rows never reach a sealed file. Nothing is lost in the database, but the sealed files are the long-term archive and the public commitment that the record wasn't changed later. Ten years is long enough for a database vendor or a free tier to disappear, so the sealed files have to be complete.

**How it relates to existing work.** It changes only `scripts/export.ts`, the export workflow and `data/README.md`. It doesn't touch the app, the canvas, the public files or the database schema. **It is not a new era:** the conditions visitors draw under are unchanged (era rule in PROJECT-STATE).

---

## The bug

`scripts/export.ts` (sealed delta section):

```ts
const start = dayStartUtc(exportedAt);   // 00:00 UTC of the day the export RUNS
...filter((r) => r.issuedAt >= start || r.updatedAt >= start)
```

Each delta therefore holds only the rows from **00:00 UTC to the moment the export runs on that day**. Rows written after the export and before the next midnight are in no file at all, unless they happen to be updated after a later midnight (most aren't).

The cron is `0 3 * * *`, but GitHub has been starting it much later: around 10:00 UTC through November, and 11:00–22:20 UTC in December (commit times of `data: nightly export …`). With a 10:00 run, roughly 10:00–24:00 of every day is missing. There was also **no run at all on 2026-12-02** (exports at 12-01 20:03 and 12-03 01:13), so everything from 12-01 20:03 to 12-03 00:00 is missing.

The day the export runs, the time it runs and the clock it uses must stop mattering.

Already fine, keep as is: no sealed `.age` file has ever been overwritten (`git log --diff-filter=M` is empty), and `chain.txt` has one line per file (55/55).

---

## Change

### 1. Window from the previous export, not from midnight
- **Watermark** = the previous export's timestamp, read from `data/era1/exported_at` in the checked-out repo (it's committed on every run).
- Delta = every row of `visits`, `drawings` and `census` whose `issued_at` / `created_at` / `answered_at` **or** `updated_at` is `>= watermark − 10 minutes`.
- The 10-minute overlap covers clock skew and rows committed while the previous export was reading. A row can therefore appear in two consecutive files. That's intended; document it (§5).
- If `exported_at` is missing or unparsable, export **all** era-1 rows and say so in the job log.

### 2. One clock
Take `exportedAt` from the database (`SELECT now()`), not from the runner's clock, so the window and the row timestamps come from the same clock. Write that value to `data/era1/exported_at`.

### 3. Never overwrite a sealed file or a chain line
- The first export on a UTC day writes `YYYY-MM-DD.jsonl.age`. Any further export the same day (manual re-run) writes `YYYY-MM-DD.2.jsonl.age`, `.3`, and so on.
- Each file gets its own chain line, **appended**. The chain line's first field is the file stem (`2026-12-18` or `2026-12-18.2`); the rest of the format is unchanged (`sha256(plaintext)`, `sha256(previous line)`).
- **Remove** the "avoid duplicate same-day lines on re-run" logic that rewrites `chain.txt`. Existing files and lines are never modified, only appended.

### 4. One-time catch-up
- Add a `workflow_dispatch` input `catchup` (boolean). With `catchup: true`, the run writes **`YYYY-MM-DD-catchup.jsonl.age`** containing **every era-1 row** of `visits`, `drawings` and `census` (same line format as the deltas), and chains it like any other file. It then sets the watermark as usual.
- This seals everything the old window missed since 2026-10-23. Rows are in their current state, which is what the record holds (nothing is ever edited; statuses like expiry are derived at read time).
- Don't touch the existing daily files. The catch-up sits next to them.
- Expected size: on the order of 10–15 MB. That's acceptable once. Don't add compression; that would change the format.

### 5. `data/README.md`
Add a dated note:

> **Sealed export window, fixed on <date>.** From 2026-10-23 until <date>, each nightly sealed file held only the rows written between midnight UTC and the time the export ran that day, and no export ran on 2 December. Rows from the rest of each day were missing from the sealed files; they were never missing from the database. On <date>, `<date>-catchup.jsonl.age` sealed every era-1 row as it stood that day. Since then, each sealed file covers everything since the previous export, with a 10-minute overlap, so a row can appear in two consecutive files: the copy with the latest `updated_at` is current. This changes the export, not the conditions visitors draw under, so it is not a new era.

Also correct the description of the sealed files in that README if it says "one file per day of activity".

### 6. Workflow robustness (small)
- `concurrency: { group: export, cancel-in-progress: false }` so two runs never overlap.
- Move the cron off the top of the hour (e.g. `17 2 * * *`); GitHub delays scheduled runs at :00 the most. With §1 the timing no longer affects completeness; this just keeps the files near their dates.
- If the watermark is older than 36 hours, write a line to the job summary (`$GITHUB_STEP_SUMMARY`): "Previous export was <n> hours ago." No failure, just visibility.

---

## Constraints (unchanged, restated)

- The export stays **read-only** against the database (SELECT only). No migrations in this change.
- Never print or log plaintext sealed rows in CI or Preview logs beyond counts per table.
- The private `age` key is never needed for this work and must never be requested, searched for or pasted anywhere.

---

## Verification

1. **Unit test the window** (no database): a row issued at 23:59 UTC on day D, with the previous export at 10:00 on D and the next run at 09:00 on D+1, **is** in the D+1 delta. A row updated within the 10-minute overlap appears in both deltas. With no `exported_at`, every row is included.
2. **Same-day re-run** (unit or Preview): two runs on one UTC day produce `D.jsonl.age` and `D.2.jsonl.age`, two chain lines, and the first file is byte-identical after the second run.
3. **Preview:** run the export logic against the Preview database via the existing `/api/test/export-dry-run` route (or an equivalent dry-run that skips encryption). Report the row counts per table for a normal delta and for a catch-up, and confirm that the catch-up counts equal `SELECT count(*)` per table.
4. **Production, after merge:** dispatch once with `catchup: true`. Confirm in the commit:
   - the `-catchup.jsonl.age` file was added;
   - one line was appended to `chain.txt`;
   - **no existing file under `data/era1/sealed/` changed** (`git show --stat` lists only additions there).
   Report row counts per table from the job log (counts only).
5. The next scheduled run writes a normal delta whose window starts at the catch-up's `exported_at` minus 10 minutes.

The author will separately decrypt the catch-up file offline and check that the counts per table match the database. Nothing from that check goes into the repo or any chat beyond "match / no match".

Implementation summary to `/docs/implementation-summaries/005-seal-export-window.md`, investigations (if any) to `/docs/debug-investigations/005-seal-export-window.md`. Open a PR; don't merge.
