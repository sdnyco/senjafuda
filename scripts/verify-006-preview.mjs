/**
 * Spec 006 Preview checks (bypass from .env.local — never printed).
 *
 *   PREVIEW_DEPLOYMENT=https://….vercel.app node scripts/verify-006-preview.mjs
 */
import { readFileSync, writeFileSync, unlinkSync } from "fs";
import { spawnSync } from "child_process";
import { createHash } from "crypto";
import path from "path";

const DEP = (process.env.PREVIEW_DEPLOYMENT || "").replace(/\/$/, "");
if (!DEP) {
  console.error("PREVIEW_DEPLOYMENT is required");
  process.exit(1);
}

for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}

const BYPASS = process.env.VERCEL_AUTOMATION_BYPASS_SECRET || "";
const HOOK = process.env.TEST_HOOK_SECRET || "";
if (!BYPASS || !HOOK) {
  console.error("VERCEL_AUTOMATION_BYPASS_SECRET / TEST_HOOK_SECRET missing");
  process.exit(1);
}

function hdr(extra = {}) {
  return {
    "x-vercel-protection-bypass": BYPASS,
    "x-senjafuda-test": HOOK,
    ...extra,
  };
}

async function req(urlPath, opts = {}) {
  const url = urlPath.startsWith("http") ? urlPath : `${DEP}${urlPath}`;
  const res = await fetch(url, {
    method: opts.method || "GET",
    headers: hdr(opts.headers || {}),
    body: opts.body,
    redirect: opts.redirect || "manual",
  });
  return {
    status: res.status,
    text: await res.text(),
    location: res.headers.get("location"),
  };
}

function preText(html) {
  const m =
    html.match(
      /<pre\b[^>]*class="[^"]*canvas-pre[^"]*"[^>]*>([\s\S]*?)<\/pre>/,
    ) || html.match(/<pre\b[^>]*>([\s\S]*?)<\/pre>/);
  if (!m) return null;
  return m[1]
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, "\u00a0")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) =>
      String.fromCodePoint(parseInt(h, 16)),
    )
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)));
}

function frameSizeFromPre(text) {
  const rows = text.split("\n").length - 1;
  return rows;
}

const results = [];
function record(id, pass, detail) {
  results.push({ id, pass, detail: String(detail) });
  console.log(`${pass ? "PASS" : "FAIL"} ${id}: ${detail}`);
}

function renderExpected(frameSize, cells, assigned) {
  const tmp = path.join(process.cwd(), "scripts/.tmp-render-006.mts");
  writeFileSync(
    tmp,
    `import { renderCanvasText } from "../src/lib/canvas.ts";
process.stdout.write(renderCanvasText(${JSON.stringify({ frameSize, cells, assigned })}));
`,
  );
  const r = spawnSync("pnpm", ["exec", "tsx", tmp], {
    encoding: "utf8",
    cwd: process.cwd(),
  });
  try {
    unlinkSync(tmp);
  } catch {
    /* */
  }
  if (r.status !== 0) {
    throw new Error(r.stderr || r.stdout || `exit ${r.status}`);
  }
  return r.stdout;
}

// --- catch-up dry-run → valid cells (same DB the Preview page reads) ---
const dry = await req("/api/test/export-dry-run", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ catchup: true }),
});
record("dry-run-catchup", dry.status === 200, `status=${dry.status}`);
let cells = [];
if (dry.status === 200) {
  const j = JSON.parse(dry.text);
  const plain = Buffer.from(j.plaintextBase64, "base64").toString("utf8");
  for (const line of plain.split("\n")) {
    if (!line.trim()) continue;
    const row = JSON.parse(line);
    if (row.table === "drawings" && row.status === "valid") {
      cells.push({
        x: row.x,
        y: row.y,
        pattern: row.pattern,
        kind: row.kind,
      });
    }
  }
  record("cells", cells.length > 0, `valid drawings=${cells.length}`);
}

// --- home ---
const home = await req("/");
const homePre = preText(home.text);
const frameSize = homePre ? frameSizeFromPre(homePre) : null;
record(
  "home-fetch",
  home.status === 200 && Boolean(homePre) && frameSize != null,
  `status=${home.status} frameSize=${frameSize} chars=${homePre?.length}`,
);

if (homePre && frameSize != null && cells.length) {
  try {
    const expected = renderExpected(frameSize, cells, null);
    record(
      "home-text-identity",
      homePre === expected,
      homePre === expected
        ? "pre === renderCanvasText(live cells)"
        : `len home=${homePre.length} expected=${expected.length}`,
    );
  } catch (e) {
    record("home-text-identity", false, e);
  }
}

// --- draw with forced cell ---
const homeMint = await req("/");
const drawPath = homeMint.text.match(/href="(\/s\/[A-Z2-7]{26}\/draw)"/)?.[1];
let drawPre = null;
let visitId = null;
if (drawPath) {
  visitId = drawPath.split("/")[2];
  const draw = await req(drawPath, {
    headers: { "x-senjafuda-test-cell": "1,0" },
  });
  drawPre = preText(draw.text);
  record(
    "draw-fetch",
    draw.status === 200 && Boolean(drawPre) && drawPre.includes("?"),
    `status=${draw.status} has?= ${drawPre?.includes("?")} chars=${drawPre?.length}`,
  );
  if (drawPre && frameSize != null && cells.length) {
    try {
      const expected = renderExpected(frameSize, cells, { x: 1, y: 0 });
      record(
        "draw-text-identity",
        drawPre === expected,
        drawPre === expected
          ? "draw pre === renderCanvasText(…, assigned {1,0})"
          : `len draw=${drawPre.length} expected=${expected.length}`,
      );
    } catch (e) {
      record("draw-text-identity", false, e);
    }
  }
} else {
  record("draw-fetch", false, `no /draw link on home (status ${homeMint.status})`);
}

// --- /llms.txt unchanged vs production ---
const llmsPrev = await req("/llms.txt");
const llmsProdRes = await fetch("https://senjafuda.org/llms.txt");
const llmsProd = await llmsProdRes.text();
const llmsHash = createHash("sha256")
  .update(llmsPrev.text)
  .digest("hex")
  .slice(0, 16);
record(
  "llms.txt",
  llmsPrev.status === 200 &&
    llmsProdRes.ok &&
    llmsPrev.text === llmsProd,
  llmsPrev.text === llmsProd
    ? `Preview === production (sha256[0:16]=${llmsHash})`
    : `DIFFERS preview=${llmsPrev.text.length} prod=${llmsProd.length}`,
);

const out = {
  deployment: DEP,
  checkedAt: new Date().toISOString(),
  frameSize,
  visitId,
  cellCount: cells.length,
  results,
};
writeFileSync(
  "docs/implementation-summaries/006-preview-results.json",
  JSON.stringify(out, null, 2) + "\n",
);
console.log("\nWrote docs/implementation-summaries/006-preview-results.json");
process.exit(results.some((r) => !r.pass) ? 1 : 0);
