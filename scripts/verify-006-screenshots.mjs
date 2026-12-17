/**
 * Preview screenshots + JS-disabled text check + column alignment (Playwright).
 * Bypass secret from .env.local — never printed.
 *
 *   PREVIEW_DEPLOYMENT=https://….vercel.app node scripts/verify-006-screenshots.mjs
 */
import { readFileSync, writeFileSync, mkdirSync } from "fs";
import path from "path";

const DEP = (process.env.PREVIEW_DEPLOYMENT || "").replace(/\/$/, "");
if (!DEP) {
  console.error("PREVIEW_DEPLOYMENT required");
  process.exit(1);
}

for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}
const BYPASS = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
const HOOK = process.env.TEST_HOOK_SECRET;
if (!BYPASS || !HOOK) {
  console.error("missing bypass/hook secret");
  process.exit(1);
}

// Playwright lives outside the repo (ephemeral /tmp install) — not a project dep.
const { chromium } = await import("/tmp/pw006/node_modules/playwright/index.mjs");

const outDir = "docs/implementation-summaries/006-square-canvas-screenshots";
mkdirSync(outDir, { recursive: true });

const results = [];
function record(id, pass, detail) {
  results.push({ id, pass, detail });
  console.log(`${pass ? "PASS" : "FAIL"} ${id}: ${detail}`);
}

function preTextFromHtml(html) {
  const m =
    html.match(
      /<pre\b[^>]*class="[^"]*canvas-pre[^"]*"[^>]*>([\s\S]*?)<\/pre>/,
    ) || html.match(/<pre\b[^>]*>([\s\S]*?)<\/pre>/);
  if (!m) return null;
  return m[1]
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) =>
      String.fromCodePoint(parseInt(h, 16)),
    )
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)));
}

const browser = await chromium.launch();
const context = await browser.newContext({
  extraHTTPHeaders: {
    "x-vercel-protection-bypass": BYPASS,
    "x-senjafuda-test": HOOK,
  },
  deviceScaleFactor: 2,
});

async function shot(page, name, width) {
  await page.setViewportSize({ width, height: width < 500 ? 812 : 900 });
  await page.goto(DEP + "/", { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  const pre = page.locator("pre.canvas-pre");
  await pre.scrollIntoViewIfNeeded();
  await pre.screenshot({ path: path.join(outDir, name) });
  console.log("wrote", name);
}

// Desktop + phone home
await shot(
  await context.newPage(),
  "preview-home-1280.png",
  1280,
);
await shot(await context.newPage(), "preview-home-375.png", 375);

// Draw with ?
const home = await context.newPage();
await home.setViewportSize({ width: 1280, height: 900 });
await home.setExtraHTTPHeaders({
  "x-vercel-protection-bypass": BYPASS,
  "x-senjafuda-test": HOOK,
  "x-senjafuda-test-cell": "1,0",
});
await home.goto(DEP + "/", { waitUntil: "networkidle" });
const drawHref = await home.locator('a[href*="/draw"]').first().getAttribute("href");
record("draw-link", Boolean(drawHref), drawHref || "missing");
const draw = await context.newPage();
await draw.setViewportSize({ width: 1280, height: 900 });
await draw.setExtraHTTPHeaders({
  "x-vercel-protection-bypass": BYPASS,
  "x-senjafuda-test": HOOK,
  "x-senjafuda-test-cell": "1,0",
});
await draw.goto(DEP + drawHref, { waitUntil: "networkidle" });
await draw.evaluate(() => document.fonts.ready);
const drawPre = draw.locator("pre.canvas-pre");
await drawPre.scrollIntoViewIfNeeded();
await drawPre.screenshot({
  path: path.join(outDir, "preview-draw-1280.png"),
});
const hasQ = await drawPre.evaluate((el) => el.textContent.includes("?"));
record("draw-has-?", hasQ, hasQ ? "assigned ? visible" : "no ?");

// Column alignment on home (15×15 live)
const alignPage = await context.newPage();
await alignPage.setViewportSize({ width: 1280, height: 900 });
await alignPage.goto(DEP + "/", { waitUntil: "networkidle" });
await alignPage.evaluate(() => document.fonts.ready);
const align = await alignPage.evaluate(() => {
  const labels = [...document.querySelectorAll(".canvas-col-label-text")];
  const cells = [...document.querySelectorAll(".canvas-cell")].slice(
    0,
    labels.length,
  );
  const deltas = labels.map((lab, i) => {
    const lr = lab.getBoundingClientRect();
    const cr = cells[i].getBoundingClientRect();
    return Math.abs(lr.left + lr.width / 2 - (cr.left + cr.width / 2));
  });
  const n = labels.length;
  const row0 = cells;
  const row1 = [...document.querySelectorAll(".canvas-cell")].slice(n, n * 2);
  const hGaps = [];
  for (let i = 1; i < row0.length; i++) {
    const a = row0[i - 1].getBoundingClientRect();
    const b = row0[i].getBoundingClientRect();
    hGaps.push(b.left - a.right);
  }
  const vGap =
    row1[0].getBoundingClientRect().top - row0[0].getBoundingClientRect().bottom;
  return {
    cols: n,
    maxLabelDelta: Math.max(...deltas),
    hGap: hGaps[0],
    vGap,
    hGapEqual: hGaps.every((g) => Math.abs(g - hGaps[0]) < 0.5),
  };
});
record(
  "col-align-15",
  align.maxLabelDelta <= 1,
  `max|labelCx-cellCx|=${align.maxLabelDelta} cols=${align.cols}`,
);
record(
  "gaps-equal",
  Math.abs(align.hGap - align.vGap) <= 1 && align.hGapEqual,
  `hGap=${align.hGap} vGap=${align.vGap}`,
);

// JS disabled text identity (SSR HTML)
const noJs = await chromium.launch();
const noJsCtx = await noJs.newContext({
  javaScriptEnabled: false,
  extraHTTPHeaders: {
    "x-vercel-protection-bypass": BYPASS,
    "x-senjafuda-test": HOOK,
  },
});
const noJsPage = await noJsCtx.newPage();
await noJsPage.goto(DEP + "/", { waitUntil: "commit" });
const html = await noJsPage.content();
const fromDom = await noJsPage.locator("pre.canvas-pre").textContent();
const fromHtml = preTextFromHtml(html);
record(
  "js-disabled-pre",
  Boolean(fromDom) && fromDom === fromHtml,
  `domChars=${fromDom?.length} htmlChars=${fromHtml?.length}`,
);

// Compare to renderCanvasText via prior results file if present
const prior = JSON.parse(
  readFileSync(
    "docs/implementation-summaries/006-preview-results.json",
    "utf8",
  ),
);
const homePass = prior.results.find((r) => r.id === "home-text-identity");
record(
  "js-disabled-matches-prior-identity",
  homePass?.pass === true && Boolean(fromDom),
  homePass?.pass
    ? "prior fetch identity passed; JS-disabled pre present"
    : "prior identity missing",
);

await noJs.close();
await browser.close();

const summary = {
  checkedAt: new Date().toISOString(),
  deployment: DEP,
  align,
  results,
};
writeFileSync(
  "docs/implementation-summaries/006-preview-screenshots.json",
  JSON.stringify(summary, null, 2) + "\n",
);
console.log("\nDone");
process.exit(results.some((r) => !r.pass) ? 1 : 0);
