import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const port = Number(process.argv[2] || 8787);
const count = Number(process.argv[3] || 12);
assert.ok(Number.isInteger(count) && count > 0 && count <= 50);
const origin = "http://127.0.0.1:" + port;
const run = randomUUID().slice(0, 8);
const cold = [];
const warm = [];
const boot = [];

function stats(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  const percentile = (n) => sorted[Math.ceil(sorted.length * n) - 1];
  return { first: values[0], p50: percentile(0.5), p95: percentile(0.95), samples: values };
}

for (let i = 0; i < count; i++) {
  const box = ["cold", run, i].join("-");
  for (const samples of [cold, warm]) {
    const start = performance.now();
    const response = await fetch(origin + "/api/exec?box=" + box, {
      method: "POST",
      redirect: "error",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cmd: "uname -m" }),
    });
    assert.equal(response.status, 200);
    const result = await response.json();
    samples.push(Math.round(performance.now() - start));
    assert.equal(result.exitCode, 0);
    assert.equal(result.stdout.trim(), "aarch64");
    assert.equal(result.coldBoot, samples === cold);
    if (result.coldBoot) {boot.push(result.bootMs);}
  }
}
console.log(JSON.stringify({ count, coldMs: stats(cold), warmMs: stats(warm), bootMs: stats(boot) }));
