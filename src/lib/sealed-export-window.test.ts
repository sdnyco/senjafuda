import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  hoursSinceWatermark,
  nextSealedStem,
  parseExportedAt,
  rowInSealedWindow,
  sealedWindowStart,
  SEALED_OVERLAP_MS,
} from "./sealed-export-window";

describe("parseExportedAt", () => {
  it("returns null for missing or unparsable", () => {
    assert.equal(parseExportedAt(null), null);
    assert.equal(parseExportedAt(undefined), null);
    assert.equal(parseExportedAt(""), null);
    assert.equal(parseExportedAt("   "), null);
    assert.equal(parseExportedAt("not-a-date"), null);
  });

  it("parses ISO timestamps", () => {
    const d = parseExportedAt("2026-12-17T09:00:17.005Z\n");
    assert.ok(d);
    assert.equal(d.toISOString(), "2026-12-17T09:00:17.005Z");
  });
});

describe("sealed window", () => {
  it("includes a late-day row in the next morning's delta", () => {
    // Previous export 10:00 UTC on D; next run 09:00 on D+1.
    const prev = new Date("2026-12-01T10:00:00.000Z");
    const start = sealedWindowStart(prev);
    assert.ok(start);
    assert.equal(
      start.toISOString(),
      new Date(prev.getTime() - SEALED_OVERLAP_MS).toISOString(),
    );

    const late = new Date("2026-12-01T23:59:00.000Z");
    assert.equal(rowInSealedWindow(late, late, start), true);
  });

  it("includes a row updated in the 10-minute overlap in both windows", () => {
    const exportA = new Date("2026-12-01T10:00:00.000Z");
    const exportB = new Date("2026-12-02T09:00:00.000Z");
    const startA = sealedWindowStart(new Date("2026-11-30T10:00:00.000Z"));
    const startB = sealedWindowStart(exportA);
    assert.ok(startA);
    assert.ok(startB);

    // Committed while A was reading: 1 minute before A's exported_at.
    const overlapRow = new Date("2026-12-01T09:59:00.000Z");
    const primary = new Date("2026-11-20T12:00:00.000Z");

    assert.equal(rowInSealedWindow(primary, overlapRow, startA), true);
    assert.equal(rowInSealedWindow(primary, overlapRow, startB), true);

    // And B's window lower bound is A's watermark minus 10 minutes.
    assert.equal(
      startB.toISOString(),
      "2026-12-01T09:50:00.000Z",
    );
    void exportB;
  });

  it("includes every row when exported_at is missing", () => {
    assert.equal(sealedWindowStart(null), null);
    const any = new Date("2026-10-23T00:00:00.000Z");
    assert.equal(rowInSealedWindow(any, any, null), true);
  });
});

describe("nextSealedStem", () => {
  it("uses the bare day on the first write", () => {
    assert.equal(
      nextSealedStem("2026-12-18", "delta", () => false),
      "2026-12-18",
    );
  });

  it("uses .2 then .3 when the day file already exists", () => {
    const taken = new Set(["2026-12-18"]);
    assert.equal(
      nextSealedStem("2026-12-18", "delta", (s) => taken.has(s)),
      "2026-12-18.2",
    );
    taken.add("2026-12-18.2");
    assert.equal(
      nextSealedStem("2026-12-18", "delta", (s) => taken.has(s)),
      "2026-12-18.3",
    );
  });

  it("never overwrites an existing catch-up stem", () => {
    const taken = new Set(["2026-12-18-catchup"]);
    assert.equal(
      nextSealedStem("2026-12-18", "catchup", (s) => taken.has(s)),
      "2026-12-18-catchup.2",
    );
  });
});

describe("hoursSinceWatermark", () => {
  it("returns null without a watermark", () => {
    assert.equal(hoursSinceWatermark(null, new Date()), null);
  });

  it("floors whole hours", () => {
    const wm = new Date("2026-12-01T00:00:00.000Z");
    const now = new Date("2026-12-02T12:30:00.000Z");
    assert.equal(hoursSinceWatermark(wm, now), 36);
  });
});
