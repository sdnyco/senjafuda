/**
 * Local / measurement host for square-canvas layout checks.
 * Usage: pnpm exec tsx scripts/preview-square-canvas.tsx
 * Optional: FRAME=17 PORT=8765
 */
import { readFileSync } from "fs";
import { createServer } from "http";
import { extname, join } from "path";
import { renderToStaticMarkup } from "react-dom/server";
import { CanvasPre } from "../src/components/CanvasPre";
import { frameHalf, type CanvasCell } from "../src/lib/canvas";

const patterns = [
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
];

function fixture(frameSize: number) {
  const h = frameHalf(frameSize);
  const cells: CanvasCell[] = [{ x: 0, y: 0, pattern: "p0", kind: "seed" }];
  let pi = 0;
  for (let y = -h; y <= h; y++) {
    for (let x = -h; x <= h; x++) {
      if (x === 0 && y === 0) continue;
      if (pi < patterns.length) {
        cells.push({ x, y, pattern: patterns[pi++]!, kind: "visitor" });
      }
    }
  }
  const filled = new Set(cells.map((c) => `${c.x},${c.y}`));
  let assigned = { x: 1, y: 0 };
  outer: for (let y = -h; y <= h; y++) {
    for (let x = -h; x <= h; x++) {
      if (x === 0 && y === 0) continue;
      if (!filled.has(`${x},${y}`)) {
        assigned = { x, y };
        break outer;
      }
    }
  }
  return { cells, assigned };
}

function pageHtml(frameSize: number): string {
  const { cells, assigned } = fixture(frameSize);
  const body = renderToStaticMarkup(
    <CanvasPre frameSize={frameSize} cells={cells} assigned={assigned} />,
  );
  const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");
  return `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>canvas ${frameSize}</title>
<style>
@font-face{font-family:"JuliaMono Canvas";src:url("/fonts/JuliaMono-Canvas.woff2") format("woff2");font-display:block;}
:root{--ink:#1a2332;--muted:#4a5668;--font-canvas:"JuliaMono Canvas",ui-monospace,monospace;}
body{margin:1rem;background:#f4f7fa;color:var(--ink);}
.shell{width:min(42rem,calc(100% - 2rem));margin:0 auto;}
${css}
</style></head><body><div class="shell">${body}</div>
<script>
window.__measureColAlign = () => {
  const labels = [...document.querySelectorAll('.canvas-col-label-text')];
  const row0 = document.querySelectorAll('.canvas-pre > .canvas-cell, .canvas-pre .canvas-cell');
  // First row of cells = first frameSize cell spans after header
  const cells = [...document.querySelectorAll('.canvas-cell')].slice(0, labels.length);
  const out = [];
  for (let i = 0; i < labels.length; i++) {
    const lr = labels[i].getBoundingClientRect();
    const cr = cells[i].getBoundingClientRect();
    const labelCx = lr.left + lr.width / 2;
    const cellCx = cr.left + cr.width / 2;
    out.push({ col: i, labelCx, cellCx, delta: labelCx - cellCx });
  }
  return out;
};
</script>
</body></html>`;
}

const port = Number(process.env.PORT || 8765);
const root = process.cwd();
const pages = new Map<string, string>([
  ["/", pageHtml(15)],
  ["/15", pageHtml(15)],
  ["/17", pageHtml(17)],
]);

createServer((req, res) => {
  const url = req.url?.split("?")[0] || "/";
  if (pages.has(url)) {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(pages.get(url));
    return;
  }
  if (url.startsWith("/fonts/")) {
    try {
      const data = readFileSync(join(root, "public", url));
      res.writeHead(200, {
        "content-type":
          extname(url) === ".woff2" ? "font/woff2" : "application/octet-stream",
      });
      res.end(data);
    } catch {
      res.writeHead(404);
      res.end("missing");
    }
    return;
  }
  res.writeHead(404);
  res.end("not found");
}).listen(port, () => {
  console.log(`http://127.0.0.1:${port}/15  and  /17`);
});
