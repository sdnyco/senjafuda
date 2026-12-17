/**
 * Sealed encrypt + chain append + exported_at write (spec 005 review).
 * Encrypt failure must leave chain.txt and exported_at untouched.
 */
import { createHash } from "crypto";
import {
  existsSync,
  readFileSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "fs";
import path from "path";
import { spawnSync, type SpawnSyncReturns } from "child_process";

export type SpawnSyncFn = (
  command: string,
  args: string[],
  options: { encoding: "utf8" },
) => SpawnSyncReturns<string>;

export type SealAndCommitOpts = {
  sealedDir: string;
  stem: string;
  plaintext: string;
  exportedAtPath: string;
  exportedAtIso: string;
  recipientPath: string;
  ageBin?: string;
  /** Injectable for tests. */
  spawnSyncFn?: SpawnSyncFn;
};

function sha256Hex(s: string): string {
  return createHash("sha256").update(s, "utf8").digest("hex");
}

function unlinkQuiet(p: string): void {
  try {
    unlinkSync(p);
  } catch {
    /* ignore */
  }
}

/**
 * Encrypt plaintext to `<stem>.jsonl.age`, verify the ciphertext, append one
 * chain line, then write `exported_at`. Temporary plaintext is always removed.
 *
 * Throws on missing recipient, age spawn/exit failure, or empty/missing
 * ciphertext — without appending a chain line or updating `exported_at`.
 * A partial `.age` file from a failed run is removed when possible.
 */
export function sealAndCommit(opts: SealAndCommitOpts): void {
  const {
    sealedDir,
    stem,
    plaintext,
    exportedAtPath,
    exportedAtIso,
    recipientPath,
    ageBin = "age",
    spawnSyncFn = spawnSync,
  } = opts;

  if (!existsSync(recipientPath)) {
    throw new Error(
      `age recipient missing at ${recipientPath} — sealed encrypt is required`,
    );
  }

  const recipient = readFileSync(recipientPath, "utf8").trim();
  if (!recipient) {
    throw new Error(`age recipient file is empty: ${recipientPath}`);
  }

  const ageOut = path.join(sealedDir, `${stem}.jsonl.age`);
  const tmpPlain = path.join(sealedDir, `${stem}.jsonl`);
  const deltaHash = sha256Hex(plaintext);

  try {
    writeFileSync(tmpPlain, plaintext);

    const age = spawnSyncFn(
      ageBin,
      ["-r", recipient, "-o", ageOut, tmpPlain],
      { encoding: "utf8" },
    );

    if (age.error) {
      unlinkQuiet(ageOut);
      throw new Error(
        `age encrypt failed to spawn: ${age.error.message}`,
      );
    }
    if (age.status !== 0) {
      unlinkQuiet(ageOut);
      const detail = String(age.stderr ?? age.stdout ?? "").trim();
      throw new Error(
        `age encrypt exited ${age.status}${detail ? `: ${detail}` : ""}`,
      );
    }

    if (!existsSync(ageOut) || statSync(ageOut).size <= 0) {
      unlinkQuiet(ageOut);
      throw new Error(
        `age encrypt produced missing or empty file: ${ageOut}`,
      );
    }

    const chainPath = path.join(sealedDir, "chain.txt");
    let prev = "0".repeat(64);
    if (existsSync(chainPath)) {
      const existing = readFileSync(chainPath, "utf8")
        .trim()
        .split("\n")
        .filter(Boolean);
      if (existing.length > 0) {
        prev = sha256Hex(existing[existing.length - 1]!);
      }
    }
    const chainLine = `${stem}  ${deltaHash}  ${prev}`;
    if (existsSync(chainPath)) {
      const existing = readFileSync(chainPath, "utf8").replace(/\s*$/, "");
      writeFileSync(chainPath, existing + "\n" + chainLine + "\n");
    } else {
      writeFileSync(chainPath, chainLine + "\n");
    }

    writeFileSync(exportedAtPath, exportedAtIso + "\n");
  } finally {
    unlinkQuiet(tmpPlain);
  }
}
