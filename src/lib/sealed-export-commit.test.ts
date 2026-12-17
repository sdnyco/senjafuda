import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "fs";
import { tmpdir } from "os";
import path from "path";
import { describe, it } from "node:test";
import {
  sealAndCommit,
  type SpawnSyncFn,
} from "./sealed-export-commit";

function setupDir(): {
  root: string;
  sealedDir: string;
  exportedAtPath: string;
  recipientPath: string;
  chainPath: string;
} {
  const root = mkdtempSync(path.join(tmpdir(), "seal-commit-"));
  const sealedDir = path.join(root, "sealed");
  mkdirSync(sealedDir, { recursive: true });
  const exportedAtPath = path.join(root, "exported_at");
  const recipientPath = path.join(root, "age-recipient.txt");
  writeFileSync(recipientPath, "age1testrecipient\n");
  writeFileSync(exportedAtPath, "2026-12-17T09:00:17.005Z\n");
  const chainPath = path.join(sealedDir, "chain.txt");
  writeFileSync(
    chainPath,
    "2026-12-16  aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa  0000000000000000000000000000000000000000000000000000000000000000\n",
  );
  return { root, sealedDir, exportedAtPath, recipientPath, chainPath };
}

describe("sealAndCommit", () => {
  it("on encrypt failure leaves chain and exported_at unchanged and removes plaintext", () => {
    const { root, sealedDir, exportedAtPath, recipientPath, chainPath } =
      setupDir();
    const beforeExportedAt = readFileSync(exportedAtPath, "utf8");
    const beforeChain = readFileSync(chainPath, "utf8");
    const stem = "2026-12-17";
    const tmpPlain = path.join(sealedDir, `${stem}.jsonl`);
    const ageOut = path.join(sealedDir, `${stem}.jsonl.age`);

    const failingSpawn: SpawnSyncFn = () => ({
      status: 1,
      signal: null,
      output: [null, "", "age: encryption failed"],
      pid: 0,
      stdout: "",
      stderr: "age: encryption failed",
      error: undefined,
    });

    assert.throws(
      () =>
        sealAndCommit({
          sealedDir,
          stem,
          plaintext: '{"table":"visits"}\n',
          exportedAtPath,
          exportedAtIso: "2026-12-17T18:00:00.000Z",
          recipientPath,
          spawnSyncFn: failingSpawn,
        }),
      /age encrypt exited 1/,
    );

    assert.equal(readFileSync(exportedAtPath, "utf8"), beforeExportedAt);
    assert.equal(readFileSync(chainPath, "utf8"), beforeChain);
    assert.equal(existsSync(tmpPlain), false);
    assert.equal(existsSync(ageOut), false);

    rmSync(root, { recursive: true, force: true });
  });

  it("on missing recipient leaves chain and exported_at unchanged", () => {
    const { root, sealedDir, exportedAtPath, chainPath } = setupDir();
    const beforeExportedAt = readFileSync(exportedAtPath, "utf8");
    const beforeChain = readFileSync(chainPath, "utf8");
    const missingRecipient = path.join(root, "missing-recipient.txt");

    assert.throws(
      () =>
        sealAndCommit({
          sealedDir,
          stem: "2026-12-17",
          plaintext: "{}\n",
          exportedAtPath,
          exportedAtIso: "2026-12-17T18:00:00.000Z",
          recipientPath: missingRecipient,
          spawnSyncFn: () => {
            throw new Error("spawn should not be called");
          },
        }),
      /age recipient missing/,
    );

    assert.equal(readFileSync(exportedAtPath, "utf8"), beforeExportedAt);
    assert.equal(readFileSync(chainPath, "utf8"), beforeChain);

    rmSync(root, { recursive: true, force: true });
  });

  it("on success appends chain, writes exported_at, and removes plaintext", () => {
    const { root, sealedDir, exportedAtPath, recipientPath, chainPath } =
      setupDir();
    const stem = "2026-12-17";
    const tmpPlain = path.join(sealedDir, `${stem}.jsonl`);
    const ageOut = path.join(sealedDir, `${stem}.jsonl.age`);

    const okSpawn: SpawnSyncFn = (_cmd, args) => {
      const outPath = args[args.indexOf("-o") + 1]!;
      writeFileSync(outPath, "fake-age-ciphertext");
      return {
        status: 0,
        signal: null,
        output: [null, "", ""],
        pid: 0,
        stdout: "",
        stderr: "",
        error: undefined,
      };
    };

    sealAndCommit({
      sealedDir,
      stem,
      plaintext: '{"table":"visits"}\n',
      exportedAtPath,
      exportedAtIso: "2026-12-17T18:00:00.000Z",
      recipientPath,
      spawnSyncFn: okSpawn,
    });

    assert.equal(
      readFileSync(exportedAtPath, "utf8"),
      "2026-12-17T18:00:00.000Z\n",
    );
    const chain = readFileSync(chainPath, "utf8").trim().split("\n");
    assert.equal(chain.length, 2);
    assert.match(chain[1]!, /^2026-12-17  [0-9a-f]{64}  [0-9a-f]{64}$/);
    assert.equal(existsSync(tmpPlain), false);
    assert.ok(existsSync(ageOut));
    assert.ok(readFileSync(ageOut).length > 0);

    rmSync(root, { recursive: true, force: true });
  });
});
