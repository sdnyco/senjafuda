import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import {
  canvasLegend,
  frameHalf,
  renderCanvasText,
  type CanvasCell,
  type CellCoord,
} from "@/lib/canvas";
import { CanvasPre } from "./CanvasPre";

/** Strip tags and decode entities to recover pre textContent. */
function textContentFromMarkup(html: string): string {
  const match = html.match(/<pre\b[^>]*>([\s\S]*?)<\/pre>/);
  assert.ok(match, "expected a <pre> in markup");
  return match[1]!
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, "\u00a0")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) =>
      String.fromCodePoint(parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, dec: string) =>
      String.fromCodePoint(Number(dec)),
    );
}

const ALL_PATTERNS = [
  "p0",
  "p1",
  "p2",
  "p3",
  "p4",
  "p5",
  "p6",
  "p7",
  "p8",
  "p9",
  "p10",
  "p11",
  "p12",
  "p13",
  "p14",
  "p15",
] as const;

/** Fixture with all 15 quadrants, ·, ▢, and room for an assigned ?. */
function fixtureCells(frameSize: number): {
  cells: CanvasCell[];
  assigned: CellCoord;
} {
  const h = frameHalf(frameSize);
  const cells: CanvasCell[] = [];
  let pi = 0;
  // Seed void at centre.
  cells.push({ x: 0, y: 0, pattern: "p0", kind: "seed" });
  for (let y = -h; y <= h; y++) {
    for (let x = -h; x <= h; x++) {
      if (x === 0 && y === 0) continue;
      if (pi < ALL_PATTERNS.length) {
        const pattern = ALL_PATTERNS[pi++]!;
        // Skip p0 here — already used for seed; still cover ▢ via seed.
        if (pattern === "p0") {
          cells.push({ x, y, pattern: "p0", kind: "visitor" });
        } else {
          cells.push({ x, y, pattern, kind: "visitor" });
        }
      }
      // Remaining cells stay · (unfilled).
    }
  }
  // Assigned cell: first unfilled absolute coord (not seed, not in cells).
  const filled = new Set(cells.map((c) => `${c.x},${c.y}`));
  let assigned: CellCoord | null = null;
  for (let y = -h; y <= h; y++) {
    for (let x = -h; x <= h; x++) {
      if (x === 0 && y === 0) continue;
      if (!filled.has(`${x},${y}`)) {
        assigned = { x, y };
        break;
      }
    }
    if (assigned) break;
  }
  assert.ok(assigned, "fixture needs an unfilled cell for ?");
  return { cells, assigned };
}

function assertTextIdentity(frameSize: number) {
  const { cells, assigned } = fixtureCells(frameSize);
  const expected = renderCanvasText({ frameSize, cells, assigned });
  const markup = renderToStaticMarkup(
    <CanvasPre frameSize={frameSize} cells={cells} assigned={assigned} />,
  );
  const actual = textContentFromMarkup(markup);
  assert.equal(actual, expected);
}

describe("CanvasPre text identity", () => {
  it("matches renderCanvasText for 5×5 (w = 1)", () => {
    assertTextIdentity(5);
  });

  it("matches renderCanvasText for 15×15 (w = 2, two-digit labels)", () => {
    assertTextIdentity(15);
  });

  it("matches renderCanvasText for 17×17 (w = 2)", () => {
    assertTextIdentity(17);
  });

  it("fixture includes all quadrant glyphs, ·, ▢ and ?", () => {
    const { cells, assigned } = fixtureCells(15);
    const text = renderCanvasText({ frameSize: 15, cells, assigned });
    for (const g of "▘▝▖▗▀▄▌▐▚▞▙▛▜▟█") {
      assert.ok(text.includes(g), `missing quadrant ${g}`);
    }
    assert.ok(text.includes("·"), "missing ·");
    assert.ok(text.includes("▢"), "missing ▢");
    assert.ok(text.includes("?"), "missing ?");
    assert.ok(/\b10\b/.test(text) || text.includes("10"), "missing two-digit col");
  });

  it("keeps column pad spaces inside the label span (single- and two-digit)", () => {
    const { cells, assigned } = fixtureCells(15);
    const markup = renderToStaticMarkup(
      <CanvasPre frameSize={15} cells={cells} assigned={assigned} />,
    );
    // Column 0: leading pad space inside .canvas-col-label-pad
    assert.match(
      markup,
      /canvas-col-label"[^>]*>\s*<span class="canvas-col-label-pad"> <\/span><span class="canvas-col-label-text">0<\/span>/,
    );
    // Column 10: empty pad inside the span (no leading space outside)
    assert.match(
      markup,
      /canvas-col-label"[^>]*>\s*<span class="canvas-col-label-pad"><\/span><span class="canvas-col-label-text">10<\/span>/,
    );
    // Pad is inside the span: only the single join space precedes each label.
    assert.doesNotMatch(markup, /  <span class="canvas-col-label"/);
  });

  it("legend textContent matches canvasLegend", () => {
    for (const show of [false, true]) {
      const markup = renderToStaticMarkup(
        <CanvasPre
          frameSize={5}
          cells={[]}
          assigned={show ? { x: 1, y: 0 } : null}
        />,
      );
      const legend = markup.match(/<p class="canvas-legend">([\s\S]*?)<\/p>/);
      assert.ok(legend);
      const text = legend[1]!
        .replace(/<[^>]+>/g, "")
        .replace(/&amp;/g, "&")
        .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) =>
          String.fromCodePoint(parseInt(hex, 16)),
        )
        .replace(/&#(\d+);/g, (_, dec: string) =>
          String.fromCodePoint(Number(dec)),
        );
      assert.equal(text, canvasLegend(show));
    }
  });
});
