import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";
import { generateKeyPairSync } from "node:crypto";
import {
  computePercentile,
  evaluateTaskExpectation,
  sha256Hex,
  signBenchReceipt,
  verifyBenchReceipt,
  verifyHistoryFile,
} from "../scripts/climb.mjs";

const CORPUS_PATH = resolve(process.cwd(), "bench/corpus.json");

describe("spore-bench 4-axis hill-climbing corpus and signed receipts", () => {
  it("locks an immutable 20-task corpus evenly balanced across all 4 axes", () => {
    const corpus = JSON.parse(readFileSync(CORPUS_PATH, "utf8"));
    assert.equal(corpus.schemaVersion, "spore-bench.v1");
    assert.equal(corpus.immutable, true);
    assert.deepEqual(corpus.axes, ["capability", "speed", "containment", "friction"]);
    assert.equal(corpus.tasks.length, 20);
    const ids = new Set();
    const counts = { capability: 0, speed: 0, containment: 0, friction: 0 };
    for (const task of corpus.tasks) {
      assert.equal(typeof task.id, "string");
      assert.equal(ids.has(task.id), false);
      ids.add(task.id);
      assert.equal(typeof counts[task.axis], "number");
      counts[task.axis] += 1;
      assert.equal(typeof task.path, "string");
      assert.equal(task.path.startsWith("/"), true);
    }
    assert.deepEqual(counts, { capability: 5, speed: 5, containment: 5, friction: 5 });
  });

  it("computes p50 and p95 percentiles deterministically and evaluates expectations fail-closed", () => {
    assert.equal(computePercentile([], 50), null);
    assert.equal(computePercentile([120, 40, 80, 200, 60], 50), 80);
    assert.equal(computePercentile([120, 40, 80, 200, 60], 95), 200);

    const pass = evaluateTaskExpectation(
      {
        expect: {
          statuses: [200],
          jsonEquals: { ok: true },
          jsonPathEquals: { "guarantees.secretBytesLeaked": 0 },
          jsonPathsPresent: ["audit.capabilities"],
        },
      },
      {
        status: 200,
        headers: {},
        text: "{}",
        json: { ok: true, guarantees: { secretBytesLeaked: 0 }, audit: { capabilities: { net: false } } },
        wallMs: 25,
      }
    );
    assert.equal(pass.ok, true);
    assert.equal(pass.reasons.length, 0);

    const fail = evaluateTaskExpectation(
      {
        expect: {
          statuses: [200],
          jsonPathsPresent: ["audit.capabilities", "audit.strace"],
        },
      },
      {
        status: 200,
        headers: {},
        text: "{}",
        json: { ok: true },
        wallMs: 25,
      }
    );
    assert.equal(fail.ok, false);
    assert.equal(fail.reasons.length, 2);
  });

  it("signs Ed25519 receipts, chains prevReceiptHash, and rejects any tampering", () => {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    const publicKeyJwk = publicKey.export({ format: "jwk" });
    const keyPair = { privateKey, publicKey, publicKeyJwk, keyId: "test-key-01" };
    const corpusSha256 = sha256Hex(readFileSync(CORPUS_PATH));

    const row1 = signBenchReceipt(
      {
        schemaVersion: "spore-bench.v1",
        ts: "2026-12-12T00:00:00.000Z",
        target: "https://spore.customer0.dev",
        corpusSha256,
        prevReceiptHash: "GENESIS",
        summary: { passed: 10, functional: 12, total: 20, scorePct: 50 },
      },
      keyPair
    );
    assert.equal(verifyBenchReceipt(row1, "GENESIS").ok, true);
    assert.equal(verifyBenchReceipt(row1, "WRONG_PREV").ok, false);

    const tampered = { ...row1, summary: { passed: 20, functional: 20, total: 20, scorePct: 100 } };
    assert.equal(verifyBenchReceipt(tampered, "GENESIS").ok, false);

    const historyCheck = verifyHistoryFile();
    assert.equal(historyCheck.ok, true);
  });
});
