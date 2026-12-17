import type { CSSProperties, ReactNode } from "react";
import {
  frameHalf,
  indexWidth,
  type CanvasCell,
  type CellCoord,
} from "@/lib/canvas";
import { patternGlyph } from "@/lib/era1-vocab";

type Props = {
  frameSize: number;
  cells: CanvasCell[];
  assigned?: CellCoord | null;
  className?: string;
};

/** Quadrant block glyphs (excludes · ▢ ?). */
const BLOCK_GLYPHS = new Set([
  "▘",
  "▝",
  "▖",
  "▗",
  "▀",
  "▄",
  "▌",
  "▐",
  "▚",
  "▞",
  "▙",
  "▛",
  "▜",
  "▟",
  "█",
]);

function padField(text: string, w: number): string {
  return text.padStart(w, " ");
}

/** Leading pad spaces + visible content from a padStart field. */
function splitPad(text: string, w: number): { pad: string; content: string } {
  const padded = padField(text, w);
  const padLen = Math.max(0, padded.length - text.length);
  return { pad: padded.slice(0, padLen), content: padded.slice(padLen) };
}

function cellGlyph(
  x: number,
  y: number,
  byKey: Map<string, CanvasCell>,
  assigned: CellCoord | null | undefined,
): string {
  if (assigned && assigned.x === x && assigned.y === y) return "?";
  const cell = byKey.get(`${x},${y}`);
  return cell ? patternGlyph(cell.pattern) : "·";
}

function CellSpan({ glyph }: { glyph: string }) {
  if (BLOCK_GLYPHS.has(glyph)) {
    return (
      <span className="canvas-cell canvas-cell--block">
        <span className="canvas-cell-glyph">{glyph}</span>
      </span>
    );
  }
  return <span className="canvas-cell canvas-cell--mark">{glyph}</span>;
}

/**
 * Same characters as renderCanvasText, with inline spans for square layout.
 * Spaces and newlines stay as plain text nodes.
 */
export function renderCanvasNodes(opts: {
  frameSize: number;
  cells: CanvasCell[];
  assigned?: CellCoord | null;
}): ReactNode[] {
  const { frameSize: s, cells, assigned } = opts;
  const w = indexWidth(s);
  const h = frameHalf(s);
  const byKey = new Map(cells.map((c) => [`${c.x},${c.y}`, c]));
  const nodes: ReactNode[] = [];
  let key = 0;

  // Header: leading spacer (w spaces) + gap + column labels.
  // Pad spaces live inside the label span so every column (incl. 10+)
  // shares the same pitch as the cells: span width = S + G·(w−1)/w.
  nodes.push(
    <span key={key++} className="canvas-header-spacer">
      {" ".repeat(w)}
    </span>,
  );
  nodes.push(" ");
  for (let col = 0; col < s; col++) {
    if (col > 0) nodes.push(" ");
    const { pad, content } = splitPad(String(col), w);
    nodes.push(
      <span key={key++} className="canvas-col-label">
        <span className="canvas-col-label-pad">{pad}</span>
        <span className="canvas-col-label-text">{content}</span>
      </span>,
    );
  }
  nodes.push("\n");

  for (let row = 0; row < s; row++) {
    const y = row - h;
    const { pad: rowPad, content: rowContent } = splitPad(String(row), w);
    nodes.push(
      <span key={key++} className="canvas-row-label">
        {rowPad}
        {rowContent}
      </span>,
    );
    nodes.push(" ");
    for (let col = 0; col < s; col++) {
      if (col > 0) nodes.push(" ");
      const x = col - h;
      const glyph = cellGlyph(x, y, byKey, assigned);
      const { pad, content } = splitPad(glyph, w);
      if (pad) nodes.push(pad);
      nodes.push(<CellSpan key={key++} glyph={content} />);
    }
    if (row < s - 1) nodes.push("\n");
  }

  return nodes;
}

export function CanvasPre({
  frameSize,
  cells,
  assigned = null,
  className,
}: Props) {
  const showAssigned = Boolean(assigned);
  const w = indexWidth(frameSize);
  const style = { ["--canvas-w" as string]: String(w) } as CSSProperties;

  return (
    <div className={className ? `canvas-block ${className}` : "canvas-block"}>
      <pre className="canvas-pre" tabIndex={0} style={style}>
        {renderCanvasNodes({ frameSize, cells, assigned })}
      </pre>
      <Legend showAssigned={showAssigned} />
    </div>
  );
}

/** Same characters as canvasLegend(); · ▢ ? use the canvas font. */
function Legend({ showAssigned }: { showAssigned: boolean }) {
  return (
    <p className="canvas-legend">
      <span className="canvas-legend-glyph">·</span>
      {" not yet drawn   "}
      <span className="canvas-legend-glyph">▢</span>
      {
        " deliberately left empty (the centre was left empty by the author)"
      }
      {showAssigned ? (
        <>
          {"   "}
          <span className="canvas-legend-glyph">?</span>
          {" your cell"}
        </>
      ) : null}
    </p>
  );
}
