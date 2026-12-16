import {archiveTrace,initTraceHistory} from "./spores/trace-history.mjs";
export const TRACE_SCHEMA_VER = "v2";
export const TRACE_DATASET = "spore_events";

export const TRACE_SCHEMA_V2 = {
  version: TRACE_SCHEMA_VER,
  dataset: TRACE_DATASET,
  index: "box_id",
  blobs: [
    "kind",
    "schema_ver",
    "run_id",
    "parent_box_id",
    "actor",
    "argv0",
    "argv_shape_hmac",
    "seq3_hmac",
    "path_class",
    "target",
    "verdict",
    "rule_id",
    "taint_labels",
    "errno_class",
    "receipt_id",
    "content_hash",
    "colo",
    "build_ver",
    "skill_ver_hmac",
  ],
  doubles: [
    "wall_ms",
    "guest_cpu_ms",
    "bytes_in",
    "bytes_out",
    "exit_code",
    "dirty_pages",
    "snapshot_delta_bytes",
    "syscall_count",
    "p9_op_count",
    "tokens_in",
    "tokens_out",
    "cost_micro_usd",
    "seq_no",
    "fork_depth",
    "bitboard_lo32",
    "bitboard_hi32",
  ],
};

function clip(val, max = 96) {
  return String(val ?? "").trim().slice(0, max);
}

function num(val) {
  const n = Number(val);
  return Number.isFinite(n) ? n : 0;
}

export function fnv64Hex(input, salt = "spore-v2") {
  const s = `${salt}|${String(input ?? "")}`;
  let h1 = 0x81_1c_9d_c5 >>> 0;
  let h2 = 0x01_00_01_93 >>> 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01_00_01_93) >>> 0;
    h2 ^= (c + i) & 0xff;
    h2 = Math.imul(h2, 0x85_eb_ca_6b) >>> 0;
  }
  return h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0");
}

export function extractArgv0(cmd) {
  const clean = String(cmd || "").trim();
  if (!clean) {return "";}
  const stripped = clean.replace(/^(?:[A-Z_][A-Z0-9_]*=\S+\s+)+/, "");
  const first = stripped.split(/[\s|;&]+/)[0] || "";
  const base = first.split("/").pop() || first;
  return base.replaceAll(/[^a-zA-Z0-9._-]/g, "").slice(0, 32);
}

export function normalizeCmdShape(cmd) {
  return String(cmd || "")
    .replaceAll(/'[^']*'/g, "'S'")
    .replaceAll(/"[^"]*"/g, '"S"')
    .replaceAll(/\b\d+\b/g, "N")
    .replaceAll(/\s+/g, " ")
    .trim()
    .slice(0, 160);
}

export function classifyPath(path) {
  const p = String(path || "").trim();
  if (!p) {return "";}
  const mount = p.startsWith("/mnt/mcp")
    ? "/mnt/mcp"
    : p.startsWith("/mnt/r2")
      ? "/mnt/r2"
      : p.startsWith("/mnt/v8")
        ? "/mnt/v8"
        : p.startsWith("/mnt/browser")
          ? "/mnt/browser"
          : p.startsWith("/repo")
            ? "/repo"
            : p.startsWith("/opt/spore")
              ? "/opt/spore"
              : "/workspace";
  const seg = p.split("/").pop() || "";
  const dot = seg.lastIndexOf(".");
  const ext = dot > 0 && dot < seg.length - 1 ? seg.slice(dot).toLowerCase().slice(0, 12) : "none";
  return `${mount}:${ext}`;
}

export function classifyErrno({ code = 0, stderr = "", blocked = false }) {
  if (blocked || /EPERM|Operation not permitted|Blocked by/i.test(stderr)) {return "EPERM";}
  if (Number(code) === 0) {return "none";}
  if (/No such file|ENOENT|not found/i.test(stderr)) {return "ENOENT";}
  if (/error:|syntax|undeclared|tcc:/i.test(stderr)) {return "COMPILE";}
  if (/timeout|timed out/i.test(stderr)) {return "TIMEOUT";}
  if (/allowlist|denied|403/i.test(stderr)) {return "NET_BLOCK";}
  return "ERR";
}

export function splitBitboardHex(hexStr) {
  const clean = String(hexStr || "").replace(/^0x/i, "").padStart(16, "0").slice(-16);
  const hi32 = Number.parseInt(clean.slice(0, 8), 16) >>> 0;
  const lo32 = Number.parseInt(clean.slice(8, 16), 16) >>> 0;
  return { lo32: Number.isFinite(lo32) ? lo32 : 0, hi32: Number.isFinite(hi32) ? hi32 : 0 };
}

export class BoxTracer {
  constructor({ env, sql = null, boxId = "default", parentBoxId = "", forkDepth = 0, salt = "" } = {}) {
    this.env = env;
    this.sql = sql;
    this.boxId = clip(boxId || "default", 64);
    this.parentBoxId = clip(parentBoxId || "", 64);
    this.forkDepth = num(forkDepth);
    this.salt = salt || String(env?.C0_SESSION_SECRET || "spore-local-salt").slice(0, 24);
    this.seqNo = 0;
    this.recentCmds = [];
    this.ring = [];
    this.maxRing = 300;
    this.loopFrozen = false;
    this.loopReason = null;
    this.initTable();
  }

  initTable() {
    if (!this.sql) {return;}
    try {
      this.sql.exec(`
        CREATE TABLE IF NOT EXISTS __spore_traces__ (
          seq INTEGER PRIMARY KEY AUTOINCREMENT,
          ts INTEGER NOT NULL,
          kind TEXT NOT NULL,
          payload TEXT NOT NULL
        )
      `);
      this.seqNo=initTraceHistory(this.sql);
      const rows = this.sql
        .exec(`SELECT seq, payload FROM __spore_traces__ ORDER BY seq DESC LIMIT 120`)
        .toArray();
      if (rows.length > 0) {
        this.seqNo = Math.max(this.seqNo,Number(rows[0].seq || 0));
        this.ring = rows
          .reverse()
          .map((r) => {
            try {
              return JSON.parse(r.payload);
            } catch {
              return null;
            }
          })
          .filter(Boolean);
      }
    } catch {}
  }

  setBoxId(boxId) {
    if (boxId) {this.boxId = clip(boxId, 64);}
  }

  record(kind, fields = {}) {
    this.seqNo += 1;
    const rawCmd = String(fields.cmd || "");
    const argv0 = fields.argv0 || extractArgv0(rawCmd);
    const shapeStr = fields.argvShape || (rawCmd ? normalizeCmdShape(rawCmd) : "");
    const argvShapeHmac = shapeStr ? fnv64Hex(shapeStr, this.salt) : "";

    let seq3Hmac = "";
    let seq3Label = "";
    if (kind === "exec" && argv0) {
      this.recentCmds.push(argv0);
      if (this.recentCmds.length > 3) {this.recentCmds.shift();}
      if (this.recentCmds.length === 3) {
        seq3Label = this.recentCmds.join(" -> ");
        seq3Hmac = fnv64Hex(seq3Label, this.salt);
      }
    }

    const bb = splitBitboardHex(fields.bitboardHex);
    const entry = {
      ts: Date.now(),
      box_id: this.boxId,
      kind: clip(kind, 32),
      schema_ver: TRACE_SCHEMA_VER,
      run_id: clip(fields.runId || "", 40),
      parent_box_id: clip(fields.parentBoxId ?? this.parentBoxId, 64),
      actor: clip(fields.actor || "human", 24),
      argv0: clip(argv0, 32),
      argv_shape_hmac: argvShapeHmac,
      argv_shape_preview: clip(shapeStr, 64),
      seq3_hmac: seq3Hmac,
      seq3_label: seq3Label,
      path_class: clip(fields.pathClass || classifyPath(fields.path), 48),
      target: clip(fields.target || "", 64),
      verdict: clip(fields.verdict || "ok", 24),
      rule_id: clip(fields.ruleId || "", 48),
      taint_labels: clip(fields.taintLabels || "clean", 48),
      errno_class: clip(fields.errnoClass || "none", 24),
      receipt_id: clip(fields.receiptId || "", 24),
      content_hash: clip(fields.contentHash || "", 24),
      colo: clip(fields.colo || "edge", 16),
      build_ver: "spore-v2",
      skill_ver_hmac: clip(fields.skillVerHmac || "", 24),
      wall_ms: num(fields.wallMs),
      guest_cpu_ms: num(fields.guestCpuMs),
      bytes_in: num(fields.bytesIn),
      bytes_out: num(fields.bytesOut),
      exit_code: num(fields.exitCode),
      dirty_pages: num(fields.dirtyPages),
      snapshot_delta_bytes: num(fields.snapshotDeltaBytes),
      syscall_count: num(fields.syscallCount),
      p9_op_count: num(fields.p9OpCount),
      tokens_in: num(fields.tokensIn),
      tokens_out: num(fields.tokensOut),
      cost_micro_usd: num(fields.costMicroUsd),
      seq_no: this.seqNo,
      fork_depth: num(fields.forkDepth ?? this.forkDepth),
      bitboard_lo32: bb.lo32,
      bitboard_hi32: bb.hi32,
    };

    this.ring.push(entry);
    if (this.ring.length > this.maxRing) {this.ring.shift();}

    if (this.sql) {
      try {
        archiveTrace(this.sql,entry,fields);
        this.sql.exec(
          `INSERT INTO __spore_traces__ (seq, ts, kind, payload) VALUES (?, ?, ?, ?)`,
          entry.seq_no,
          entry.ts,
          entry.kind,
          JSON.stringify(entry)
        );
        if (this.seqNo % 50 === 0) {
          this.sql.exec(
            `DELETE FROM __spore_traces__ WHERE seq NOT IN (SELECT seq FROM __spore_traces__ ORDER BY seq DESC LIMIT 300)`
          );
        }
      } catch {
        this.archiveUnavailable=true;
      }
    }

    const ae = this.env?.ANALYTICS;
    if (ae && typeof ae.writeDataPoint === "function") {
      try {
        ae.writeDataPoint({
          indexes: [this.boxId],
          blobs: [
            entry.kind,
            entry.schema_ver,
            entry.run_id,
            entry.parent_box_id,
            entry.actor,
            entry.argv0,
            entry.argv_shape_hmac,
            entry.seq3_hmac,
            entry.path_class,
            entry.target,
            entry.verdict,
            entry.rule_id,
            entry.taint_labels,
            entry.errno_class,
            entry.receipt_id,
            entry.content_hash,
            entry.colo,
            entry.build_ver,
            entry.skill_ver_hmac,
          ],
          doubles: [
            entry.wall_ms,
            entry.guest_cpu_ms,
            entry.bytes_in,
            entry.bytes_out,
            entry.exit_code,
            entry.dirty_pages,
            entry.snapshot_delta_bytes,
            entry.syscall_count,
            entry.p9_op_count,
            entry.tokens_in,
            entry.tokens_out,
            entry.cost_micro_usd,
            entry.seq_no,
            entry.fork_depth,
            entry.bitboard_lo32,
            entry.bitboard_hi32,
          ],
        });
      } catch {}
    }

    const pipeline = this.env?.PIPELINE;
    if (pipeline && typeof pipeline.send === "function") {
      try {
        pipeline.send([entry]);
      } catch {}
    }

    return entry;
  }

  detectLoopBreaker(threshold = 3) {
    const execs = this.ring.filter((e) => e.kind === "exec" && e.argv_shape_hmac);
    if (execs.length < threshold) {return { tripped: false, repeatCount: 0 };}
    const tail = execs.slice(-threshold);
    const first = tail[0];
    const sameShape = tail.every((e) => e.argv_shape_hmac === first.argv_shape_hmac);
    const allFailing = tail.every((e) => e.exit_code !== 0 || e.errno_class !== "none");
    const noProgress = tail.every((e) => e.dirty_pages === first.dirty_pages);
    if (sameShape && allFailing && noProgress) {
      this.loopFrozen = true;
      this.loopReason = `Repeated failing command (${first.argv0 || "cmd"} / ${first.errno_class}) x${threshold} with 0 workspace growth`;
      return {
        tripped: true,
        repeatCount: threshold,
        argv0: first.argv0,
        argvShapeHmac: first.argv_shape_hmac,
        errnoClass: first.errno_class,
        reason: this.loopReason,
      };
    }
    return { tripped: false, repeatCount: 0 };
  }

  unfreezeLoop() {
    this.loopFrozen = false;
    this.loopReason = null;
  }

  list(limit = 120) {
    return this.ring.slice(-Math.max(1, Math.min(300, limit)));
  }
}
