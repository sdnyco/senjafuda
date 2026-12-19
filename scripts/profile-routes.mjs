/**
 * Spec 007 local route profiler. Uses `next start` (not next dev).
 * Never points at production. Requires the fixture from profile-007-fixture.mjs.
 *
 * Usage:
 *   pnpm build
 *   PROFILE_FIXTURE=1 node scripts/profile-007-fixture.mjs
 *   pnpm exec tsx scripts/profile-routes.mjs
 */
import { spawn } from "child_process";
import { readFileSync, writeFileSync, mkdirSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { config as dotenvConfig } from "dotenv";
import { performance } from "perf_hooks";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
dotenvConfig({ path: path.join(ROOT, ".env.local") });
dotenvConfig({ path: path.join(ROOT, ".env") });

const PORT = Number(process.env.PROFILE_PORT || 3018);
const BASE = `http://127.0.0.1:${PORT}`;
const FIXTURE = path.join(ROOT, ".tmp-007-profile", "fixture.json");
const OUT = path.join(ROOT, ".tmp-007-profile", "profile.json");

function refuse(message) {
  console.error(`profile-routes: ${message}`);
  process.exit(1);
}

function hostOf(url) {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
}

function assertSafeDb() {
  const url = process.env.DATABASE_URL || "";
  if (!url) refuse("DATABASE_URL is required (local/dev Neon only)");
  if (process.env.VERCEL_ENV === "production") {
    refuse("refusing to run with VERCEL_ENV=production");
  }
  const prod = process.env.PRODUCTION_DATABASE_URL;
  if (prod && url === prod) refuse("DATABASE_URL matches PRODUCTION_DATABASE_URL");
  const readonly = process.env.DATABASE_URL_READONLY;
  if (readonly && hostOf(url) && hostOf(url) === hostOf(readonly)) {
    refuse("DATABASE_URL host matches DATABASE_URL_READONLY");
  }
}

function median(values) {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

async function cpuMs(pid) {
  // macOS `ps` cputime is 10ms resolution; wall time is also recorded.
  const { execFileSync } = await import("child_process");
  const raw = execFileSync("ps", ["-p", String(pid), "-o", "cputime="], {
    encoding: "utf8",
  }).trim();
  const parts = raw.split(":").map(Number);
  if (parts.length === 3) return ((parts[0] * 60 + parts[1]) * 60 + parts[2]) * 1000;
  if (parts.length === 2) return (parts[0] * 60 + parts[1]) * 1000;
  return Number(raw) * 1000;
}

async function waitReady(child) {
  const start = Date.now();
  while (Date.now() - start < 20000) {
    if (child.exitCode !== null) {
      refuse(`next start exited ${child.exitCode}`);
    }
    try {
      const res = await fetch(`${BASE}/robots.txt`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  refuse("next start did not become ready");
}

function startServer() {
  const child = spawn(
    process.execPath,
    [path.join(ROOT, "node_modules/next/dist/bin/next"), "start", "-p", String(PORT)],
    {
      cwd: ROOT,
      env: { ...process.env, PORT: String(PORT) },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  return child;
}

async function stopServer(child) {
  if (child.exitCode !== null) return;
  child.kill("SIGTERM");
  await new Promise((resolve) => {
    const t = setTimeout(() => {
      child.kill("SIGKILL");
      resolve();
    }, 3000);
    child.on("exit", () => {
      clearTimeout(t);
      resolve();
    });
  });
}

async function hit(urlPath) {
  const t0 = performance.now();
  const res = await fetch(`${BASE}${urlPath}`, { redirect: "manual" });
  const buf = await res.arrayBuffer();
  const wallMs = performance.now() - t0;
  return { status: res.status, bytes: buf.byteLength, wallMs };
}

async function measureRoute(name, urlPath) {
  const child = startServer();
  try {
    await waitReady(child);
    const cpu0 = await cpuMs(child.pid);
    const cold = await hit(urlPath);
    const cpu1 = await cpuMs(child.pid);
    const warmWall = [];
    const warmCpu = [];
    for (let i = 0; i < 20; i++) {
      const c0 = await cpuMs(child.pid);
      const sample = await hit(urlPath);
      const c1 = await cpuMs(child.pid);
      warmWall.push(sample.wallMs);
      warmCpu.push(Math.max(0, c1 - c0));
      cold.status = sample.status;
      cold.bytes = sample.bytes;
    }
    return {
      name,
      path: urlPath,
      status: cold.status,
      bytes: cold.bytes,
      coldWallMs: Number(cold.wallMs.toFixed(2)),
      coldCpuMs: Math.max(0, cpu1 - cpu0),
      warmWallMs: Number(median(warmWall).toFixed(2)),
      warmCpuMs: Number(median(warmCpu).toFixed(2)),
    };
  } finally {
    await stopServer(child);
  }
}

async function canvasSplit() {
  const { renderCanvasText } = await import("../src/lib/canvas.ts");
  const cells = [];
  // 15×15 with seed + 92 marks is representative; exact fixture coords unused here.
  cells.push({ x: 0, y: 0, pattern: "p0", kind: "seed" });
  let n = 0;
  for (let y = -7; y <= 7 && n < 92; y++) {
    for (let x = -7; x <= 7 && n < 92; x++) {
      if (x === 0 && y === 0) continue;
      cells.push({ x, y, pattern: "p9", kind: "visitor" });
      n++;
    }
  }
  const t0 = performance.now();
  for (let i = 0; i < 200; i++) {
    renderCanvasText({ frameSize: 15, cells });
  }
  const textMs = (performance.now() - t0) / 200;

  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { CanvasPre } = await import("../src/components/CanvasPre.tsx");
  const t1 = performance.now();
  for (let i = 0; i < 50; i++) {
    renderToStaticMarkup(createElement(CanvasPre, { frameSize: 15, cells }));
  }
  const reactMs = (performance.now() - t1) / 50;
  return {
    renderCanvasTextMs: Number(textMs.toFixed(3)),
    canvasPreMarkupMs: Number(reactMs.toFixed(3)),
  };
}

async function main() {
  assertSafeDb();
  if (!process.env.LINK_SIGNING_SECRET) {
    refuse("LINK_SIGNING_SECRET is required");
  }
  let fixture;
  try {
    fixture = JSON.parse(readFileSync(FIXTURE, "utf8"));
  } catch {
    refuse(`missing ${FIXTURE}; run scripts/profile-007-fixture.mjs first`);
  }

  const routes = [
    ["/", fixture.urls.home],
    ["/s/{v}/draw", fixture.urls.draw],
    ["expired draw/{pid}", fixture.urls.expiredDraw],
    ["decline/{rid}", fixture.urls.expiredDecline],
    ["census GET", fixture.urls.censusGet],
    ["census write", fixture.urls.expiredCensusWrite],
    ["stale draw", fixture.urls.staleDraw],
    ["stale decline", fixture.urls.staleDecline],
    ["stale census", fixture.urls.staleCensus],
    ["expired fresh", fixture.urls.expiredFresh],
    ["/sign", fixture.urls.sign],
    ["/robots.txt", fixture.urls.robots],
  ];

  const results = [];
  for (const [name, urlPath] of routes) {
    process.stderr.write(`profiling ${name}...\n`);
    results.push(await measureRoute(name, urlPath));
  }
  const split = await canvasSplit();
  const report = {
    measuredAt: new Date().toISOString(),
    host: hostOf(process.env.DATABASE_URL),
    fixture: {
      frameSize: fixture.frameSize,
      validCells: fixture.validCells,
    },
    note:
      "cold/warm CPU from macOS ps cputime (10ms resolution). Wall time includes DB/Redis wait, which is not Active CPU.",
    canvasSplit: split,
    routes: results,
  };
  mkdirSync(path.dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
