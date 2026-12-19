/**
 * Spec 007 profiling fixture. Local/dev Neon only. Never production.
 *
 * Inserts a 15×15 canvas with ~93 valid cells and visits in usable, expired,
 * drawn, and terminal states. Writes ids to .tmp-007-profile/fixture.json.
 *
 * Refuses:
 * - missing DATABASE_URL
 * - VERCEL_ENV=production
 * - DATABASE_URL equal to PRODUCTION_DATABASE_URL
 * - DATABASE_URL host equal to DATABASE_URL_READONLY host (this checkout's
 *   .env.local only has the read-only export URL)
 *
 * Usage:
 *   PROFILE_FIXTURE=1 DATABASE_URL=... LINK_SIGNING_SECRET=... node scripts/profile-007-fixture.mjs
 */
import { createHmac } from "crypto";
import { mkdirSync, writeFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { config as dotenvConfig } from "dotenv";
import { Pool, neonConfig } from "@neondatabase/serverless";
import ws from "ws";

neonConfig.webSocketConstructor = ws;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
dotenvConfig({ path: path.join(ROOT, ".env.local") });
dotenvConfig({ path: path.join(ROOT, ".env") });

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const PATTERNS = [
  "p0","p1","p2","p3","p4","p5","p6","p7","p8","p9","p10","p11","p12","p13","p14","p15",
];
const OUT_DIR = path.join(ROOT, ".tmp-007-profile");
const OUT_FILE = path.join(OUT_DIR, "fixture.json");

function hostOf(url) {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
}

function refuse(message) {
  console.error(`profile-007-fixture: ${message}`);
  process.exit(1);
}

function assertSafeDb(url) {
  if (!url) refuse("DATABASE_URL is required (local/dev Neon only)");
  if (process.env.VERCEL_ENV === "production") {
    refuse("refusing to run with VERCEL_ENV=production");
  }
  const prod = process.env.PRODUCTION_DATABASE_URL;
  if (prod && url === prod) {
    refuse("DATABASE_URL matches PRODUCTION_DATABASE_URL");
  }
  const readonly = process.env.DATABASE_URL_READONLY;
  if (readonly && hostOf(url) && hostOf(url) === hostOf(readonly)) {
    refuse(
      "DATABASE_URL host matches DATABASE_URL_READONLY; use a writable local/dev branch, never the export/production host",
    );
  }
}

function visitId(fill) {
  return fill.repeat(26);
}

function signingSecret() {
  const secret = process.env.LINK_SIGNING_SECRET;
  if (!secret) refuse("LINK_SIGNING_SECRET is required to mint profile URLs");
  return secret;
}

function sign(visitId, action, target, x, y, ttlSec) {
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  const canonical = `era1|${visitId}|${action}|${target}|${x}|${y}|${exp}`;
  const sig = createHmac("sha256", signingSecret())
    .update(canonical, "utf8")
    .digest("base64url");
  return `${exp}.${sig}`;
}

function shuffle(arr, rand) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function main() {
  const url = process.env.DATABASE_URL || "";
  assertSafeDb(url);
  signingSecret();
  if (process.env.PROFILE_FIXTURE !== "1") {
    refuse("set PROFILE_FIXTURE=1 to rewrite visitor drawings on this local/dev database");
  }

  const ids = {
    usable: visitId("A"),
    expired: visitId("B"),
    terminal: visitId("C"),
    drawn: visitId("D"),
    stale: visitId("E"),
    unknown: visitId("F"),
  };

  const rand = mulberry32(0x5e_a1_f0_07);
  const coords = [];
  for (let y = -7; y <= 7; y++) {
    for (let x = -7; x <= 7; x++) {
      if (x === 0 && y === 0) continue;
      coords.push({ x, y });
    }
  }
  const chosen = shuffle(coords, rand).slice(0, 92);

  const pool = new Pool({ connectionString: url });
  const now = new Date();
  const hourAgo = new Date(now.getTime() - 60 * 60 * 1000);
  const dayAhead = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);

  try {
    await pool.query(
      `UPDATE canvas_state SET frame_size = 15, updated_at = now() WHERE id = 1`,
    );

    const visitRows = [
      [ids.usable, now, dayAhead, "issued", null],
      [ids.expired, hourAgo, hourAgo, "issued", null],
      [ids.terminal, hourAgo, dayAhead, "signed", hourAgo],
      [ids.drawn, now, dayAhead, "drawn", null],
      [ids.stale, dayAgo, dayAgo, "issued", null],
    ];
    for (const [id, issuedAt, expiresAt, status, completedAt] of visitRows) {
      await pool.query(
        `INSERT INTO visits (
           id, era, issued_at, expires_at, vocab_version, ua_rules_version,
           ua_class, ua_family, ua_suspect, status, swept, rate_limited,
           late_fetches, inherited_from, completed_at, updated_at
         ) VALUES (
           $1, 1, $2, $3, 'era1', 3,
           'unrecognised', 'unrecognised', false, $4, false, false,
           0, null, $5, $2
         )
         ON CONFLICT (id) DO UPDATE SET
           issued_at = EXCLUDED.issued_at,
           expires_at = EXCLUDED.expires_at,
           status = EXCLUDED.status,
           completed_at = EXCLUDED.completed_at,
           updated_at = EXCLUDED.updated_at`,
        [id, issuedAt, expiresAt, status, completedAt],
      );
    }

    // Local/dev only: replace visitor drawings so the canvas is production-sized.
    await pool.query(`DELETE FROM drawings WHERE kind = 'visitor'`);

    const drawnCell = chosen[0];
    await pool.query(
      `INSERT INTO drawings (
         visit_id, kind, x, y, pattern, path, option_order, status, created_at, updated_at
       ) VALUES ($1, 'visitor', $2, $3, 'p1', 'link', null, 'valid', $4, $4)`,
      [ids.drawn, drawnCell.x, drawnCell.y, now],
    );

    for (let i = 1; i < chosen.length; i++) {
      const cell = chosen[i];
      const pattern = PATTERNS[Math.floor(rand() * PATTERNS.length)];
      await pool.query(
        `INSERT INTO drawings (
           visit_id, kind, x, y, pattern, path, option_order, status, created_at, updated_at
         ) VALUES (null, 'visitor', $1, $2, $3, 'link', null, 'valid', $4, $4)`,
        [cell.x, cell.y, pattern, now],
      );
    }

    const expiredN = sign(ids.usable, "draw", "p1", "1", "0", -30);
    const expiredDeclineN = sign(ids.usable, "decline", "not_interested", "", "", -30);
    const expiredCensusN = sign(ids.drawn, "census", "arrival:person_sent", "", "", -30);
    const expiredFreshN = sign(ids.stale, "fresh", "", "", "", -30);
    const liveFreshN = sign(ids.stale, "fresh", "", "", "", 300);

    const filled = await pool.query(
      `SELECT count(*)::int AS n FROM drawings WHERE status = 'valid'`,
    );

    mkdirSync(OUT_DIR, { recursive: true });
    const fixture = {
      createdAt: now.toISOString(),
      host: hostOf(url),
      frameSize: 15,
      validCells: filled.rows[0]?.n ?? 0,
      ids,
      urls: {
        home: "/",
        robots: "/robots.txt",
        draw: `/s/${ids.usable}/draw`,
        sign: `/sign?v=${ids.usable}`,
        expiredDraw: `/s/${ids.usable}/draw/p1?n=${encodeURIComponent(expiredN)}&x=1&y=0`,
        expiredDecline: `/s/${ids.usable}/decline/not_interested?n=${encodeURIComponent(expiredDeclineN)}`,
        censusGet: `/s/${ids.drawn}/arrival`,
        expiredCensusWrite: `/s/${ids.drawn}/arrival/person_sent?n=${encodeURIComponent(expiredCensusN)}`,
        staleDraw: `/s/${ids.stale}/draw`,
        staleDecline: `/s/${ids.stale}/decline`,
        staleCensus: `/s/${ids.terminal}/arrival`,
        expiredFresh: `/s/${ids.stale}/fresh?n=${encodeURIComponent(expiredFreshN)}`,
        liveFresh: `/s/${ids.stale}/fresh?n=${encodeURIComponent(liveFreshN)}`,
        unknownDraw: `/s/${ids.unknown}/draw`,
      },
    };
    writeFileSync(OUT_FILE, JSON.stringify(fixture, null, 2));
    console.log(
      `Wrote ${OUT_FILE} on ${fixture.host}: frame ${fixture.frameSize}, valid cells ${fixture.validCells}`,
    );
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
