import { replayFaultJournal } from "./fault-disk-fs.mjs";
import { computeFirstDivergence } from "./swarm.mjs";

async function execBox(env, box, cmd, timeoutMs = 15_000) {
  const stub = env.SPORE.get(env.SPORE.idFromName(box));
  const res = await stub.fetch(
    new Request(`https://spore.internal/exec?box=${encodeURIComponent(box)}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cmd, timeoutMs }),
    })
  );
  return res.json();
}

async function wipeBox(env, box) {
  const stub = env.SPORE.get(env.SPORE.idFromName(box));
  await stub
    .fetch(new Request(`https://spore.internal/reset?box=${encodeURIComponent(box)}&wipe=1`, { method: "POST" }))
    .catch(() => {});
}

export async function runPowerFailureMicroscope({ env, mode = "unsafe", cutCount = 8 }) {
  const startedAt = Date.now();
  const cleanMode = ["unsafe", "delete", "wal"].includes(mode) ? mode : "unsafe";
  const recBox = `fault-rec-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const recStub = env.SPORE.get(env.SPORE.idFromName(recBox));

  const pragmaSql =
    cleanMode === "wal"
      ? "PRAGMA locking_mode=EXCLUSIVE; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;"
      : cleanMode === "delete"
        ? "PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL;"
        : "PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF;";

  const workloadCmd = [
    "rm -f /mnt/faultdisk/app.db /mnt/faultdisk/app.db-wal /mnt/faultdisk/app.db-shm /mnt/faultdisk/app.db-journal",
    `sqlite3 /mnt/faultdisk/app.db "PRAGMA page_size=4096; ${pragmaSql} CREATE TABLE ledger(id INTEGER PRIMARY KEY, note TEXT, payload TEXT);"`,
    `for i in 1 2 3 4 5 6 7 8 9 10 11 12; do sqlite3 /mnt/faultdisk/app.db "${pragmaSql} INSERT INTO ledger(id, note, payload) VALUES ($i, 'tx-$i', hex(zeroblob(3500)));"; done`,
  ].join(" && ");

  try {
    await recStub.fetch(new Request(`https://spore.internal/faultdisk/reset?box=${encodeURIComponent(recBox)}`, { method: "POST" }));
    const runRes = await execBox(env, recBox, workloadCmd, 15_000);
    const jRes = await recStub.fetch(new Request(`https://spore.internal/faultdisk/journal?box=${encodeURIComponent(recBox)}`));
    const jData = await jRes.json();
    const journal = Array.isArray(jData?.journal) ? jData.journal : [];

    const writeIndices = [];
    for (let i = 0; i < journal.length; i++) {
      const e = journal[i];
      if (cleanMode === "unsafe") {
        if (e.op === "write" && e.path === "/app.db") {writeIndices.push(i + 1);}
      } else if (e.op === "write" || e.op === "rename" || e.op === "truncate") {
        writeIndices.push(i + 1);
      }
    }

    const total = writeIndices.length;
    const desired = Math.max(4, Math.min(10, Number(cutCount) || 8));
    const chosen = [];
    if (total > 0) {
      for (let k = 0; k < desired; k++) {
        const idx = writeIndices[Math.min(total - 1, Math.floor(((k + 1) * total) / (desired + 1)))];
        if (!chosen.includes(idx)) {chosen.push(idx);}
      }
    }

    const tear = cleanMode === "unsafe";
    const probeBox = `fault-cut-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
    const stub = env.SPORE.get(env.SPORE.idFromName(probeBox));
    const cuts = [];
    try {
      for (let idx = 0; idx < chosen.length; idx++) {
        const cutIndex = chosen[idx];
        const entry = journal[cutIndex - 1] || {};
        const diskImage = replayFaultJournal(journal, cutIndex, { tearLastWrite: tear });
        if (tear && diskImage["/app.db"]) {
          const raw = Uint8Array.from(atob(diskImage["/app.db"]), (c) => c.charCodeAt(0));
          if (raw.byteLength > 8192) {
            const cutLen = raw.byteLength - 2048;
            const tornBytes = raw.slice(0, cutLen);
            let bin = "";
            for (let k = 0; k < tornBytes.length; k++) {bin += String.fromCharCode(tornBytes[k]);}
            diskImage["/app.db"] = btoa(bin);
          }
        }
        const cutDir = `cut-${idx}`;
        for (const [relPath, b64] of Object.entries(diskImage)) {
          const clean = relPath.replace(/^\/+/, "");
          const bin = atob(b64);
          const bytes = new Uint8Array(bin.length);
          for (let b = 0; b < bin.length; b++) {bytes[b] = bin.charCodeAt(b);}
          await stub.fetch(
            new Request(`https://spore.internal/files/${cutDir}/${clean}?box=${encodeURIComponent(probeBox)}`, {
              method: "PUT",
              body: bytes,
            })
          );
        }
        const probePrefix = cleanMode === "wal" ? "PRAGMA locking_mode=EXCLUSIVE; " : "";
        const dbPath = `/workspace/${cutDir}/app.db`;
        const check = await execBox(
          env,
          probeBox,
          `if [ ! -f ${dbPath} ]; then echo "NO_DB"; else sqlite3 ${dbPath} "${probePrefix}PRAGMA integrity_check;" 2>&1; echo "---ROWS---"; sqlite3 ${dbPath} "${probePrefix}SELECT count(*) FROM ledger;" 2>&1; fi`,
          10_000
        );
        const out = String(check?.stdout || "").trim();
        const [checkPart, rowsPart] = out.split("---ROWS---");
        const checkLines = (checkPart || "").trim().split("\n").filter(Boolean);
        const rowsLines = (rowsPart || "").trim().split("\n").filter(Boolean);
        const integrity = checkLines.at(-1) || "unknown";
        const rowNum = Number(rowsLines.at(-1));
        const rows = Number.isFinite(rowNum) ? rowNum : 0;
        const corrupt =
          integrity !== "ok" &&
          integrity !== "NO_DB" &&
          (checkLines.length > 0 ||
            /corrupt|malformed|not a database|disk image|error|never used|\*\*\* in database/i.test(
              `${checkPart || ""} ${rowsPart || ""}`
            ));
        const status = corrupt ? "corrupt" : integrity === "ok" ? "intact" : "partial";
        cuts.push({
          cutIndex,
          op: entry.op || "write",
          path: entry.path || "/app.db",
          offset: Number(entry.offset || 0),
          byteLen: Number(entry.byteLen || 0),
          torn: tear,
          status,
          integrity: integrity.slice(0, 120),
          rows,
        });
      }
    } finally {
      await wipeBox(env, probeBox);
    }

    const intact = cuts.filter((c) => c.status === "intact").length;
    const corrupt = cuts.filter((c) => c.status === "corrupt").length;
    const partial = cuts.length - intact - corrupt;
    return {
      ok: true,
      mode: cleanMode,
      pragma: pragmaSql,
      workloadExit: runRes?.exitCode ?? 0,
      journalOps: journal.length,
      wallMs: Date.now() - startedAt,
      summary: { total: cuts.length, intact, partial, corrupt },
      cuts,
    };
  } finally {
    await wipeBox(env, recBox);
  }
}

export async function runValkeyTimeTravel({ env, box = "valkey-timetravel", jumpSeconds = 0 }) {
  const startedAt = Date.now();
  const jump = Math.max(0, Math.min(86_400 * 30, Math.floor(Number(jumpSeconds) || 0)));
  const stub = env.SPORE.get(env.SPORE.idFromName(box));

  const keysSpec = [
    { key: "session:otp", val: "code-849201", ttl: 30 },
    { key: "cache:pricing", val: "tier-pro-v2", ttl: 300 },
    { key: "token:refresh", val: "sess-active", ttl: 3600 },
    { key: "config:region", val: "edge-global", ttl: -1 },
  ];

  const seedCmd = [
    "(/opt/spore/valkey-cli -p 6379 PING >/dev/null 2>&1 || (/opt/spore/valkey-server --port 6379 --bind 127.0.0.1 --save '' --appendonly no --daemonize yes && sleep 0.25))",
    "/opt/spore/valkey-cli -p 6379 FLUSHALL >/dev/null",
    ...keysSpec.map((k) =>
      k.ttl > 0
        ? `/opt/spore/valkey-cli -p 6379 SET ${k.key} ${k.val} EX ${k.ttl} >/dev/null`
        : `/opt/spore/valkey-cli -p 6379 SET ${k.key} ${k.val} >/dev/null`
    ),
    "/opt/spore/valkey-cli -p 6379 INFO server | grep -E 'valkey_version|uptime_in_seconds'",
  ].join(" && ");

  const seedRes = await execBox(env, box, seedCmd, 20_000);

  const snapSaveRes = await stub
    .fetch(
      new Request(`https://spore.internal/snapshot/save?box=${encodeURIComponent(box)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ label: `valkey-t0` }),
      })
    )
    .then((r) => r.json())
    .catch((error) => ({ ok: false, error: String(error) }));

  const snapRestoreRes =
    typeof snapSaveRes?.generation === "number"
      ? await stub
          .fetch(
            new Request(`https://spore.internal/snapshot/restore?box=${encodeURIComponent(box)}`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ generation: snapSaveRes.generation }),
            })
          )
          .then((r) => r.json())
          .catch((error) => ({ ok: false, error: String(error) }))
      : null;

  const warpCmds = [
    "(/opt/spore/valkey-cli -p 6379 PING >/dev/null 2>&1 || (/opt/spore/valkey-server --port 6379 --bind 127.0.0.1 --save '' --appendonly no --daemonize yes && sleep 0.25))",
  ];
  for (const k of keysSpec) {
    if (k.ttl > 0) {
      const remaining = k.ttl - jump;
      if (remaining <= 0) {
        warpCmds.push(`/opt/spore/valkey-cli -p 6379 DEL ${k.key} >/dev/null`);
      } else {
        warpCmds.push(`/opt/spore/valkey-cli -p 6379 EXPIRE ${k.key} ${remaining} >/dev/null`);
      }
    }
  }
  const inspectCmd = [
    ...warpCmds,
    ...keysSpec.map(
      (k) =>
        `printf '%s|%s|%s\\n' '${k.key}' "$(/opt/spore/valkey-cli -p 6379 GET ${k.key} | tr -d '\\r\\n')" "$(/opt/spore/valkey-cli -p 6379 TTL ${k.key} | tr -d '\\r\\n')"`
    ),
  ].join(" && ");

  const inspectRes = await execBox(env, box, inspectCmd, 15_000);
  const rows = String(inspectRes?.stdout || "")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [key, val, ttlStr] = line.split("|");
      const spec = keysSpec.find((s) => s.key === key);
      const ttl = Number(ttlStr);
      const alive = Boolean(val && val !== "(nil)" && ttl !== -2);
      return {
        key,
        originalTtl: spec?.ttl ?? -1,
        remainingTtl: Number.isFinite(ttl) ? ttl : -2,
        value: alive ? val : null,
        alive,
      };
    });

  return {
    ok: true,
    box,
    jumpSeconds: jump,
    wallMs: Date.now() - startedAt,
    valkeyInfo: String(seedRes?.stdout || "").trim(),
    snapshot: {
      generation: typeof snapSaveRes?.generation === "number" ? snapSaveRes.generation : null,
      saveMs: snapSaveRes?.saveMs ?? snapSaveRes?.durationMs ?? null,
      restoreMs: snapRestoreRes?.restoreMs ?? snapRestoreRes?.durationMs ?? null,
      dirtyPages: snapSaveRes?.dirtyPages ?? null,
      verified: Boolean(snapRestoreRes?.ok),
    },
    keys: rows,
  };
}

export const DEFAULT_HEISENBUG_SCRIPT = `seed=$(cat /workspace/.spore_seed)
echo "running worker with seed=$seed"
rem=$((seed % 7))
if [ "$rem" -eq 3 ]; then
  echo "RACE_DETECTED: lock order inversion on seed=$seed (bucket=$rem)" >&2
  exit 42
fi
echo "OK: ledger checksum balanced (bucket=$rem)"`;

export async function runHeisenbugRoulette({
  env,
  script = DEFAULT_HEISENBUG_SCRIPT,
  forks = 8,
  replaySeed = null,
}) {
  const startedAt = Date.now();
  const count = replaySeed !== null ? 1 : Math.max(2, Math.min(8, Number(forks) || 8));
  const seeds =
    replaySeed !== null
      ? [Number(replaySeed)]
      : Array.from({ length: count }, (_, i) => 1000 + i);

  const batchId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
  const workerSlots = Math.min(2, seeds.length);
  const slotBoxes = Array.from({ length: workerSlots }, (_, slot) => `heisen-${batchId}-w${slot}`);
  const runs = new Array(seeds.length);
  let cursor = 0;
  try {
    await Promise.all(
      slotBoxes.map(async (forkBox) => {
        const stub = env.SPORE.get(env.SPORE.idFromName(forkBox));
        await stub.fetch(
          new Request(`https://spore.internal/files/test.sh?box=${encodeURIComponent(forkBox)}`, {
            method: "PUT",
            body: script,
          })
        );
        while (cursor < seeds.length) {
          const idx = cursor++;
          const seed = seeds[idx];
          await stub.fetch(
            new Request(`https://spore.internal/files/.spore_seed?box=${encodeURIComponent(forkBox)}`, {
              method: "PUT",
              body: String(seed),
            })
          );
          const res = await execBox(
            env,
            forkBox,
            `SPORE_SEED=${seed} sh /workspace/test.sh`,
            12_000
          );
          runs[idx] = {
            seed,
            box: forkBox,
            exitCode: res?.exitCode ?? -1,
            passed: (res?.exitCode ?? -1) === 0,
            execMs: res?.execMs ?? 0,
            stdout: String(res?.stdout || "").trim(),
            stderr: String(res?.stderr || "").trim(),
            kernelAudit: res?.kernelAudit || null,
          };
        }
      })
    );
  } finally {
    await Promise.all(slotBoxes.map((forkBox) => wipeBox(env, forkBox)));
  }

  const failing = runs.find((r) => !r.passed) || null;
  const passing = runs.find((r) => r.passed) || null;
  const divergence =
    failing && passing
      ? computeFirstDivergence(
          { id: `pass-${passing.seed}`, ok: true, execMs: passing.execMs, kernelAudit: passing.kernelAudit },
          { id: `fail-${failing.seed}`, ok: false, execMs: failing.execMs, kernelAudit: failing.kernelAudit }
        )
      : null;

  return {
    ok: true,
    replay: replaySeed !== null,
    wallMs: Date.now() - startedAt,
    passedCount: runs.filter((r) => r.passed).length,
    failedCount: runs.filter((r) => !r.passed).length,
    failingSeed: failing?.seed ?? null,
    divergence,
    runs,
  };
}
