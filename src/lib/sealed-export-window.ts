/** Sealed export window helpers (spec 005). Pure — no DB, no fs. */

export const SEALED_OVERLAP_MS = 10 * 60 * 1000;
export const WATERMARK_STALE_HOURS = 36;

/** Parse `exported_at` file contents. Null if missing or unparsable. */
export function parseExportedAt(raw: string | null | undefined): Date | null {
  if (raw == null) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return null;
  return d;
}

/**
 * Lower bound for the sealed delta, or `null` when every row should be
 * included (missing/unparsable watermark, or catch-up).
 */
export function sealedWindowStart(watermark: Date | null): Date | null {
  if (!watermark) return null;
  return new Date(watermark.getTime() - SEALED_OVERLAP_MS);
}

/** True when the row belongs in the sealed payload for this window. */
export function rowInSealedWindow(
  primaryAt: Date,
  updatedAt: Date,
  windowStart: Date | null,
): boolean {
  if (windowStart === null) return true;
  return primaryAt >= windowStart || updatedAt >= windowStart;
}

export type SealedStemKind = "delta" | "catchup";

/**
 * Next never-overwrite stem for this UTC day.
 * Delta: `YYYY-MM-DD`, then `.2`, `.3`, …
 * Catch-up: `YYYY-MM-DD-catchup`, then `-catchup.2`, …
 */
export function nextSealedStem(
  utcDay: string,
  kind: SealedStemKind,
  stemTaken: (stem: string) => boolean,
): string {
  const base = kind === "catchup" ? `${utcDay}-catchup` : utcDay;
  if (!stemTaken(base)) return base;
  for (let n = 2; ; n++) {
    const stem = `${base}.${n}`;
    if (!stemTaken(stem)) return stem;
  }
}

/** Whole hours since watermark (floor). Null watermark → null. */
export function hoursSinceWatermark(
  watermark: Date | null,
  now: Date,
): number | null {
  if (!watermark) return null;
  const ms = now.getTime() - watermark.getTime();
  if (ms < 0) return 0;
  return Math.floor(ms / (60 * 60 * 1000));
}

export function utcDayString(d: Date): string {
  return d.toISOString().slice(0, 10);
}
