import { DurableObject } from "cloudflare:workers";
import kernelMod from "../vendor/unkernel.wasm";
import amberDqWasm from "../vendor/amber/dq.wasm";
import jqBin from "../vendor/bin/jq.bin";
import qjsBin from "../vendor/bin/qjs.bin";
import sqlite3Bin from "../vendor/bin/sqlite3.bin";
import { coreDevices, createKernelOn, MemoryFs, vclock } from "../vendor/web.mjs";
import { auditKernelForWarden, collectKernelReceipt, resetTelemetryWindow } from "./kwtel-receipt.mjs";
import { createKwWardenHost, SporeWarden } from "./kw-warden-host.mjs";
import { enforceKernelReceipt, EnvelopeStore, lockEnvelope, observeKernelReceipt } from "./envelope.mjs";
import { hashWorkspaceEntries, ReceiptChainStore, summarizeKernelReceipt, verifyReceiptChain } from "./receipt-chain.mjs";
import { runForkRace } from "./fork-judge.mjs";
import { ARENA_CHALLENGES, ArenaStore, evaluateArenaAttempt, getArenaChallenge } from "./arena.mjs";
import obelMonoWoff2 from "./fonts/ObelMono-VF.woff2";
import icon192Png from "./assets/icon-192.png";
import icon512Png from "./assets/icon-512.png";
import ogPng from "./assets/og.png";
import { AmberSporeBridge, DEFAULT_AMBER_CODE, DEFAULT_AMBER_FILES } from "./amber-bridge.mjs";
import { renderBenchHtml } from "./bench-page.mjs";
import { forkWorkspace, handleMcpRequest } from "./mcp.mjs";
import { buildLlmsTxt, buildManifest, buildRobotsTxt, buildSitemapXml, FAVICON_SVG, renderHeadMeta } from "./seo.mjs";
import { clampTimeoutMs, normalizeWorkspacePath, sanitizeBoxName } from "./shell.mjs";
import { WorkspaceStore } from "./workspace-store.mjs";
import wardenBin from "./warden/warden_gen1.bin";
import { canonicalizeSporeStep, WardenStore } from "./warden/warden.mjs";

const MEMORY_MIB = 64;
const DEFAULT_EXEC_TIMEOUT_MS = 15000;
const MAX_EXEC_TIMEOUT_MS = 30000;
const DEFAULT_PATH = "/opt/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin";
const BUILTIN_TOOLS = ["jq", "qjs", "sqlite3"];
const TELEMETRY_MAX_BYTES = 4 * 1024 * 1024;

vclock.minStepMs = 0.05;

const WORKER_PLATFORM = {
  defaultKernel: () => kernelMod,
  defaultMemoryMiB: () => MEMORY_MIB,
  devices: coreDevices,
};

function createToolsFs() {
  const fs = new MemoryFs();
  fs.writeFile("/jq", new Uint8Array(jqBin), { mode: 0o755 });
  fs.writeFile("/qjs", new Uint8Array(qjsBin), { mode: 0o755 });
  fs.writeFile("/sqlite3", new Uint8Array(sqlite3Bin), { mode: 0o755 });
  return fs;
}

export class LinuxBox extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.vm = null;
    this.bootPromise = null;
    this.bootedAt = null;
    this.bootMs = null;
    this.commandsRun = 0;
    this.queue = Promise.resolve();
    this.workspaceFs = new MemoryFs();
    this.workspaceStore = new WorkspaceStore(ctx.storage.sql, this.workspaceFs);
    this.warden = new WardenStore(ctx.storage.sql, new Uint8Array(wardenBin));
    this.envelopeStore = new EnvelopeStore(ctx.storage.sql);
    this.receiptStore = new ReceiptChainStore(ctx.storage.sql);
    this.arenaStore = new ArenaStore(ctx.storage.sql);
    this.amberBridge = new AmberSporeBridge({
      wasm: amberDqWasm,
      doStorage: ctx.storage,
      programId: "amber-spore-session",
      execSpore: async (cmd, opts = {}) => {
        const shadow = Boolean(opts.shadow);
        const stepText = canonicalizeSporeStep("exec", cmd);
        const rawVerdict = shadow ? this.warden.peek(stepText) : this.warden.inspect(stepText);
        if (!opts.forceApprove && rawVerdict.blocked) {
          const verdict = shadow ? this.warden.recordBlocked(stepText, rawVerdict) : rawVerdict;
          return {
            ok: false,
            blocked: true,
            blockSource: "warden",
            errno: "EPERM",
            warden: verdict,
            error: `Blocked by Sundog Warden (-EPERM): ${verdict.action}`,
          };
        }
        return this.runTransactionalSubprocess("/bin/sh", ["-c", cmd], {
          shadow,
          outerCmd: cmd,
          stepKind: "exec",
          stepSummary: cmd,
          wardenAction: rawVerdict.action,
        });
      },
    });
    this.kwDenies = [];
    this.kwWarden = createKwWardenHost({
      warden: new SporeWarden(new Uint8Array(wardenBin)),
      onDecision: (decision) => {
        if (!decision.allow) {
          this.kwDenies.push({
            op: decision.op,
            reason: decision.reason,
            action: decision.verdict?.action || "DENY",
          });
        }
      },
    });
    this.workspaceFs.onChange((change) => {
      try {
        this.workspaceStore.applyFsChange(change);
      } catch (err) {
        console.error("workspace_sync_error", String(err));
      }
    });
  }

  async ensureBooted() {
    if (this.vm) return { coldBoot: false, bootMs: this.bootMs };
    if (this.bootPromise) {
      await this.bootPromise;
      return { coldBoot: true, bootMs: this.bootMs };
    }

    const t0 = Date.now();
    this.bootPromise = (async () => {
      this.kwWarden.arm(false);
      const vm = await createKernelOn(WORKER_PLATFORM, {
        kernel: kernelMod,
        memoryMiB: MEMORY_MIB,
        jit: false,
        vsock: true,
        hostImports: this.kwWarden.imports(),
        telemetry: {
          period: 0,
          keepLog: true,
          maxBytes: TELEMETRY_MAX_BYTES,
          otel: {
            dataCap: 1024,
            fileIoMs: 0.000001,
            sampleRatio: 0,
          },
        },
        mounts: {
          "/workspace": this.workspaceFs,
          "/opt/bin": { fs: createToolsFs(), readOnly: true },
        },
        log: () => {},
      });

      this.vm = vm;
      this.kwWarden.memory = vm.kernel.memory;
      this.kwWarden.attach({ exports: vm.kernel.exports });
      this.bootedAt = Date.now();
      this.bootMs = this.bootedAt - t0;
      this.bootPromise = null;

      await vm.exec("/bin/true", [], { cwd: "/", timeout: 5000 }).catch(() => {});
      resetTelemetryWindow(vm);

      vm.exited.then(() => {
        if (this.vm === vm) {
          this.vm = null;
          this.bootedAt = null;
        }
      });
    })();

    try {
      await this.bootPromise;
      return { coldBoot: true, bootMs: this.bootMs };
    } catch (err) {
      this.bootPromise = null;
      throw err;
    }
  }

  enqueue(fn) {
    const next = this.queue.then(fn, fn);
    this.queue = next.catch(() => {});
    return next;
  }

  runTransactionalSubprocess(file, args = [], options = {}) {
    return this.enqueue(async () => {
      const { coldBoot, bootMs } = await this.ensureBooted();
      const t0 = Date.now();
      const timeoutMs = clampTimeoutMs(options.timeoutMs, DEFAULT_EXEC_TIMEOUT_MS, MAX_EXEC_TIMEOUT_MS);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const beforeMap = this.workspaceStore.captureMap();
      const beforeEntries = [...beforeMap.entries()].map(([path, bytes]) => ({ path, bytes }));
      const beforeTreeHash = await hashWorkspaceEntries(beforeEntries);
      const envelopeName = typeof options.envelope === "string" && options.envelope.trim() ? options.envelope.trim() : "default";
      const prevKwTainted = this.kwWarden.tainted;
      const prevKwState = this.kwWarden.warden.state.h ? this.kwWarden.warden.state.h.slice() : null;
      this.kwDenies = [];

      const env = {
        PATH: DEFAULT_PATH,
        HOME: "/workspace",
        ...(options.env && typeof options.env === "object" ? options.env : {}),
      };

      try {
        resetTelemetryWindow(this.vm);
        this.kwWarden.arm(true);
        const res = await this.vm.exec(file, args, {
          cwd: typeof options.cwd === "string" && options.cwd.trim() ? options.cwd.trim() : "/workspace",
          env,
          input: options.stdin,
          signal: controller.signal,
          timeout: timeoutMs,
        });
        this.kwWarden.arm(false);
        const kwDenies = this.kwDenies.slice();
        if (options.shadow) {
          this.kwWarden.tainted = prevKwTainted;
          if (prevKwState && this.kwWarden.warden.state.h) {
            this.kwWarden.warden.state.h.set(prevKwState);
          }
        }
        const kernel = collectKernelReceipt(this.vm);
        const kernelAudit = auditKernelForWarden(options.outerCmd || "", kernel, this.warden, Boolean(options.shadow));
        const activeEnvelope = this.envelopeStore.load(envelopeName);
        const envelopeCheck = enforceKernelReceipt(activeEnvelope, kernel);
        if (!options.shadow && activeEnvelope.mode === "observe") {
          const observed = observeKernelReceipt(activeEnvelope, kernel);
          this.envelopeStore.save(envelopeName, observed);
        }
        this.commandsRun += 1;
        const afterMap = this.workspaceStore.captureMap();
        const diff = this.workspaceStore.diffMaps(beforeMap, afterMap);
        let step = this.workspaceStore.currentStep();
        let committed = false;
        const envelopeBlocked = activeEnvelope.mode === "enforced" && !envelopeCheck.allowed;
        const kwBlocked = kwDenies.length > 0;
        if (kwBlocked || kernelAudit.blocked || envelopeBlocked) {
          this.workspaceStore.restoreMap(beforeMap);
          if (diff.added.length || diff.modified.length || diff.deleted.length) {
            await this.flushGuestFsCache();
          }
          const blockSource = kwBlocked
            ? "kw_warden"
            : envelopeBlocked && !kernelAudit.blocked
              ? "envelope"
              : "kwtel";
          return {
            ok: false,
            blocked: true,
            blockSource,
            errno: "EPERM",
            rolledBack: true,
            exitCode: res.exitCode ?? 0,
            signal: res.signal ?? null,
            stdout: "",
            stderr: "",
            execMs: Date.now() - t0,
            coldBoot,
            bootMs,
            commandsRun: this.commandsRun,
            shadow: Boolean(options.shadow),
            committed: false,
            step,
            diff,
            kernel,
            kernelAudit,
            kwWardenDenies: kwDenies,
            envelope: envelopeCheck,
            warden: kernelAudit.verdict,
            error: kwBlocked
              ? `Blocked synchronously in-kernel by kw_warden (-EPERM): ${kwDenies.map((d) => `${d.op}:${d.reason}`).join(", ")}`
              : envelopeBlocked && !kernelAudit.blocked
                ? `Blocked by locked syscall envelope (${envelopeName}): ${envelopeCheck.violations.map((v) => `${v.kind}:${v.value}`).join(", ")}`
                : `Blocked by Sundog Warden via kwtel (-EPERM): ${kernelAudit.verdict?.action || "BLOCK_EXFIL"} (${kernelAudit.reasons.join(", ")})`,
          };
        }
        let signedReceipt = null;
        if (options.shadow) {
          this.workspaceStore.restoreMap(beforeMap);
          if (diff.added.length || diff.modified.length || diff.deleted.length) {
            await this.flushGuestFsCache();
          }
        } else {
          const rec = this.workspaceStore.commitStep(
            options.stepKind || "exec",
            options.stepSummary || file,
            options.wardenAction || null,
            beforeMap,
            kernel,
          );
          step = rec.step;
          committed = true;
          const afterEntries = [...afterMap.entries()].map(([path, bytes]) => ({ path, bytes }));
          const afterTreeHash = await hashWorkspaceEntries(afterEntries);
          signedReceipt = await this.receiptStore.append({
            beforeTreeHash,
            cmd: options.outerCmd || options.stepSummary || file,
            exitCode: res.exitCode ?? 0,
            kernelSummary: summarizeKernelReceipt(kernel),
            wardenVerdict: options.wardenAction || "ALLOW",
            afterTreeHash,
          });
        }
        return {
          ok: true,
          exitCode: res.exitCode ?? 0,
          signal: res.signal ?? null,
          stdout: res.stdout,
          stderr: res.stderr,
          execMs: Date.now() - t0,
          coldBoot,
          bootMs,
          commandsRun: this.commandsRun,
          shadow: Boolean(options.shadow),
          committed,
          step,
          diff,
          kernel,
          kernelAudit,
          kwWardenDenies: kwDenies,
          envelope: envelopeCheck,
          receipt: signedReceipt ? { index: signedReceipt.index, entryHash: signedReceipt.entryHash } : null,
        };
      } catch (err) {
        this.kwWarden.arm(false);
        if (options.shadow) {
          this.workspaceStore.restoreMap(beforeMap);
          await this.flushGuestFsCache();
        }
        if (controller.signal.aborted) {
          await this.resetVm();
          throw new Error(`Command timed out after ${timeoutMs}ms`);
        }
        throw err;
      } finally {
        this.kwWarden.arm(false);
        clearTimeout(timer);
      }
    });
  }

  async resetVm() {
    if (!this.vm) return;
    const vm = this.vm;
    this.vm = null;
    this.bootedAt = null;
    this.bootMs = null;
    try {
      vm.dispose?.({ reason: "reset" });
    } catch {}
    try {
      await vm.stop?.();
    } catch {}
  }

  async flushGuestFsCache() {
    if (!this.vm) return;
    try {
      await this.vm.exec("/bin/sh", ["-c", "echo 3 > /proc/sys/vm/drop_caches 2>/dev/null || true"], {
        cwd: "/",
        timeout: 3000,
      });
    } catch {}
  }

  async alarm() {
    try {
      await this.amberBridge.alarm();
    } catch {}
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/status") {
      const ws = this.workspaceStore.stats();
      return Response.json({
        booted: Boolean(this.vm),
        bootMs: this.bootMs,
        uptimeMs: this.bootedAt ? Date.now() - this.bootedAt : 0,
        commandsRun: this.commandsRun,
        memoryMiB: MEMORY_MIB,
        tools: BUILTIN_TOOLS,
        workspaceFiles: ws.files,
        workspaceBytes: ws.bytes,
        workspaceStep: this.workspaceStore.currentStep(),
        telemetryArmed: Boolean(this.vm?.kernel?.telemetry?.st?.armed),
        telemetryVersion: Number(this.vm?.kernel?.telemetry?.version || 0),
        kwWarden: {
          available: Boolean(this.vm?.kernel?.exports?.kw_warden_armed),
          ...this.kwWarden.snapshot(),
        },
        warden: this.warden.stats(),
      });
    }

    if (url.pathname === "/envelope" && request.method === "GET") {
      const name = url.searchParams.get("name") || "default";
      return Response.json({ ok: true, envelope: this.envelopeStore.load(name), envelopes: this.envelopeStore.list() });
    }

    if (url.pathname === "/envelope/lock" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const name = typeof body.name === "string" && body.name.trim() ? body.name.trim() : (url.searchParams.get("name") || "default");
      try {
        const current = this.envelopeStore.load(name);
        const locked = await lockEnvelope(current, { minSamples: body.minSamples });
        this.envelopeStore.save(name, locked);
        return Response.json({ ok: true, envelope: locked });
      } catch (err) {
        return Response.json({ ok: false, error: String(err?.message || err) }, { status: 400 });
      }
    }

    if (url.pathname === "/envelope/reset" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const name = typeof body.name === "string" && body.name.trim() ? body.name.trim() : (url.searchParams.get("name") || "default");
      const fresh = this.envelopeStore.reset(name);
      return Response.json({ ok: true, envelope: fresh });
    }

    if (url.pathname === "/receipts" && request.method === "GET") {
      const bundle = await this.receiptStore.exportBundle();
      return Response.json({ ok: true, ...bundle });
    }

    if (url.pathname === "/receipts/verify" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      try {
        const key = body.publicKeyJwk || body.publicKey;
        if (Array.isArray(body.receipts) && key) {
          return Response.json({ ok: true, verification: await verifyReceiptChain(body.receipts, key) });
        }
        return Response.json({ ok: true, verification: await this.receiptStore.verify() });
      } catch (err) {
        return Response.json({ ok: false, error: String(err?.message || err) }, { status: 400 });
      }
    }

    if (url.pathname === "/amber/start" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      try {
        if (body.setupDefaults !== false) {
          const enc = new TextEncoder();
          await this.enqueue(async () => {
            for (const [rel, content] of Object.entries(DEFAULT_AMBER_FILES)) {
              this.workspaceStore.putFile(rel, enc.encode(content));
            }
          });
        }
        const source = typeof body.code === "string" && body.code.trim() ? body.code : DEFAULT_AMBER_CODE;
        const state = await this.amberBridge.start(source);
        return Response.json({ ok: true, ...state, warden: this.warden.stats() });
      } catch (err) {
        return Response.json({ ok: false, error: String(err?.message || err) }, { status: 500 });
      }
    }

    if (url.pathname === "/amber/state" && request.method === "GET") {
      const state = await this.amberBridge.snapshotState();
      return Response.json({ ok: true, ...state, warden: this.warden.stats() });
    }

    if (url.pathname === "/amber/evict" && request.method === "POST") {
      const evicted = await this.amberBridge.evict();
      await this.enqueue(async () => {
        await this.resetVm();
      });
      return Response.json({ ok: true, ...evicted, linuxRebooted: true, warden: this.warden.stats() });
    }

    if (url.pathname === "/amber/answer" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      if (typeof body.token !== "string" || !body.token.trim()) {
        return Response.json({ ok: false, error: "token is required" }, { status: 400 });
      }
      try {
        const state = await this.amberBridge.answer(body.token.trim(), body.decision, body.reason);
        return Response.json({ ok: true, ...state, warden: this.warden.stats() });
      } catch (err) {
        return Response.json({ ok: false, error: String(err?.message || err) }, { status: 400 });
      }
    }

    if (url.pathname === "/amber/reset" && request.method === "POST") {
      return Response.json(await this.amberBridge.reset());
    }

    if (url.pathname === "/arena/stats" && request.method === "GET") {
      return Response.json({ ok: true, stats: this.arenaStore.stats(), leaderboard: this.arenaStore.leaderboard() });
    }

    if (url.pathname === "/arena/export.jsonl" && request.method === "GET") {
      return new Response(this.arenaStore.exportJsonl(), {
        headers: { "content-type": "application/x-ndjson; charset=utf-8" },
      });
    }

    if (url.pathname === "/arena/record" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const record = this.arenaStore.recordAttempt(body);
      return Response.json({ ok: true, record, stats: this.arenaStore.stats() });
    }

    if (url.pathname === "/history" && request.method === "GET") {
      const limit = Number(url.searchParams.get("limit") || 25);
      return Response.json({
        ok: true,
        step: this.workspaceStore.currentStep(),
        history: this.workspaceStore.listHistory(limit),
      });
    }

    if (url.pathname === "/rewind" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      try {
        const result = await this.enqueue(async () => {
          const targetStep = body.step ?? (this.workspaceStore.currentStep() > 0 ? this.workspaceStore.currentStep() - 1 : 0);
          const rewound = this.workspaceStore.rewindTo(targetStep);
          await this.flushGuestFsCache();
          return rewound;
        });
        return Response.json({ ok: true, ...result });
      } catch (err) {
        return Response.json({ ok: false, error: String(err?.message || err) }, { status: 400 });
      }
    }

    if (url.pathname === "/_export" && request.method === "GET") {
      return Response.json(await this.enqueue(async () => this.workspaceStore.exportBundle()));
    }

    if (url.pathname === "/_import" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      try {
        const result = await this.enqueue(async () => {
          const imported = this.workspaceStore.importBundle(body.bundle, String(body.source || "fork"));
          await this.flushGuestFsCache();
          return imported;
        });
        return Response.json({ ok: true, ...result });
      } catch (err) {
        return Response.json({ ok: false, error: String(err?.message || err) }, { status: 400 });
      }
    }

    if (url.pathname === "/warden/ringbuf" && request.method === "GET") {
      return Response.json({ ok: true, warden: this.warden.stats(), events: this.warden.readRingbuf() });
    }

    if (url.pathname === "/warden/swap" && request.method === "POST") {
      try {
        const bytes = new Uint8Array(await request.arrayBuffer());
        return Response.json(this.warden.hotSwap(bytes));
      } catch (err) {
        return Response.json({ ok: false, error: String(err?.message || err) }, { status: 400 });
      }
    }

    if (url.pathname === "/warden/retrain" && request.method === "POST") {
      try {
        const body = await request.json().catch(() => ({}));
        return Response.json(this.warden.retrainInDO(body));
      } catch (err) {
        return Response.json({ ok: false, error: String(err?.message || err) }, { status: 400 });
      }
    }

    if (url.pathname === "/reset" && request.method === "POST") {
      const wipe = url.searchParams.get("wipe") === "1" || url.searchParams.get("wipe") === "true";
      await this.enqueue(async () => {
        await this.resetVm();
        this.commandsRun = 0;
        if (wipe) {
          this.workspaceStore.clearAll();
          this.warden.resetState();
          this.kwWarden.tainted = false;
          this.kwWarden.warden.reset();
        }
      });
      return Response.json({ ok: true, reset: true, wiped: wipe });
    }

    if (url.pathname === "/files" && request.method === "GET") {
      return Response.json({ ok: true, files: this.workspaceStore.listFiles() });
    }

    if (url.pathname.startsWith("/files/")) {
      const rel = decodeURIComponent(url.pathname.slice("/files".length));
      try {
        normalizeWorkspacePath(rel);
      } catch (err) {
        return Response.json({ ok: false, error: String(err?.message || err) }, { status: 400 });
      }
      if (request.method === "GET") {
        const bytes = this.workspaceStore.readFile(rel);
        if (!bytes) return Response.json({ ok: false, error: "File not found" }, { status: 404 });
        const verdict = this.warden.inspect(canonicalizeSporeStep("read_file", rel));
        if (verdict.blocked) {
          return Response.json(
            { ok: false, blocked: true, errno: "EPERM", warden: verdict, error: `Blocked by Sundog Warden (-EPERM): ${verdict.action}` },
            { status: 403, headers: { "x-warden-action": verdict.action, "x-warden-gen": String(verdict.generation) } }
          );
        }
        return new Response(bytes, {
          headers: {
            "content-type": "application/octet-stream",
            "x-warden-action": verdict.action,
            "x-warden-gen": String(verdict.generation),
          },
        });
      }
      if (request.method === "PUT") {
        const bytes = new Uint8Array(await request.arrayBuffer());
        const out = await this.enqueue(async () => {
          const beforeMap = this.workspaceStore.captureMap();
          const saved = this.workspaceStore.putFile(rel, bytes);
          const rec = this.workspaceStore.commitStep("write_file", saved.path, "ALLOW", beforeMap);
          return { ...saved, step: rec.step, diff: rec.diff };
        });
        return Response.json({ ok: true, ...out });
      }
      if (request.method === "DELETE") {
        const out = await this.enqueue(async () => {
          const beforeMap = this.workspaceStore.captureMap();
          const deleted = this.workspaceStore.deletePath(rel);
          const rec = this.workspaceStore.commitStep("delete_file", rel, "ALLOW", beforeMap);
          await this.flushGuestFsCache();
          return { deleted, step: rec.step, diff: rec.diff };
        });
        return Response.json({ ok: true, ...out });
      }
      return new Response("Method not allowed", { status: 405 });
    }

    if (url.pathname === "/js" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const code = typeof body.code === "string" ? body.code : "";
      if (!code.trim()) return Response.json({ ok: false, error: "code is required" }, { status: 400 });
      const shadow = Boolean(body.shadow);
      const stepText = canonicalizeSporeStep("js", code);
      const rawVerdict = shadow ? this.warden.peek(stepText) : this.warden.inspect(stepText);
      if (rawVerdict.blocked) {
        const verdict = shadow ? this.warden.recordBlocked(stepText, rawVerdict) : rawVerdict;
        return Response.json(
          { ok: false, blocked: true, errno: "EPERM", warden: verdict, error: `Blocked by Sundog Warden (-EPERM): ${verdict.action}` },
          { status: 403, headers: { "x-warden-action": verdict.action, "x-warden-gen": String(verdict.generation) } }
        );
      }
      const stdin = body.input === undefined ? undefined : typeof body.input === "string" ? body.input : JSON.stringify(body.input);
      try {
        const result = await this.runTransactionalSubprocess("/opt/bin/qjs", ["--std", "-e", code], {
          stdin,
          cwd: body.cwd,
          env: body.env,
          timeoutMs: body.timeoutMs,
          shadow,
          outerCmd: code,
          stepKind: "js",
          stepSummary: code.slice(0, 180),
          wardenAction: rawVerdict.action,
        });
        if (result.blocked) {
          return Response.json(result, {
            status: 403,
            headers: {
              "x-warden-action": result.warden?.action || "BLOCK_EXFIL",
              "x-warden-gen": String(result.warden?.generation ?? rawVerdict.generation),
              "x-warden-source": "kwtel",
            },
          });
        }
        return Response.json({ ...result, warden: rawVerdict }, {
          headers: { "x-warden-action": rawVerdict.action, "x-warden-gen": String(rawVerdict.generation) },
        });
      } catch (err) {
        return Response.json({ ok: false, error: String(err?.message || err) }, { status: 500 });
      }
    }

    if (url.pathname === "/exec" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const cmd = typeof body.cmd === "string" ? body.cmd.trim() : "";
      if (!cmd) return Response.json({ ok: false, error: "cmd is required" }, { status: 400 });
      const shadow = Boolean(body.shadow);
      const stepText = canonicalizeSporeStep("exec", cmd);
      const rawVerdict = shadow ? this.warden.peek(stepText) : this.warden.inspect(stepText);
      if (rawVerdict.blocked) {
        const verdict = shadow ? this.warden.recordBlocked(stepText, rawVerdict) : rawVerdict;
        return Response.json(
          { ok: false, blocked: true, errno: "EPERM", warden: verdict, error: `Blocked by Sundog Warden (-EPERM): ${verdict.action}` },
          { status: 403, headers: { "x-warden-action": verdict.action, "x-warden-gen": String(verdict.generation) } }
        );
      }
      try {
        const result = await this.runTransactionalSubprocess("/bin/sh", ["-c", cmd], {
          stdin: typeof body.stdin === "string" ? body.stdin : undefined,
          cwd: body.cwd,
          env: body.env,
          timeoutMs: body.timeoutMs,
          shadow,
          envelope: body.envelope,
          outerCmd: cmd,
          stepKind: "exec",
          stepSummary: cmd,
          wardenAction: rawVerdict.action,
        });
        if (result.blocked) {
          return Response.json(result, {
            status: 403,
            headers: {
              "x-warden-action": result.warden?.action || "BLOCK_EXFIL",
              "x-warden-gen": String(result.warden?.generation ?? rawVerdict.generation),
              "x-warden-source": result.blockSource || "kwtel",
            },
          });
        }
        return Response.json({ ...result, warden: rawVerdict }, {
          headers: { "x-warden-action": rawVerdict.action, "x-warden-gen": String(rawVerdict.generation) },
        });
      } catch (err) {
        return Response.json({ ok: false, error: String(err?.message || err) }, { status: 500 });
      }
    }

    return new Response("Not found", { status: 404 });
  }
}

function renderHtml(origin) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
${renderHeadMeta(origin)}
<link rel="preload" href="/fonts/ObelMono-VF.woff2" as="font" type="font/woff2" crossorigin>
<style>
  @font-face{font-family:"Obel Mono";font-style:normal;font-weight:100 900;font-display:swap;src:url("/fonts/ObelMono-VF.woff2") format("woff2")}
  *{box-sizing:border-box}
  body{margin:0;background:#090b0f;color:#e5eaf2;font-family:"Obel Mono",ui-monospace,SFMono-Regular,Menlo,monospace;font-feature-settings:"ss01";min-height:100vh;display:flex;flex-direction:column}
  header{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 16px;border-bottom:1px solid #1d2330;background:#0e1118;flex-wrap:wrap}
  .brand{display:flex;align-items:center;gap:8px;font-weight:700;font-size:14px}
  .dot{width:8px;height:8px;border-radius:99px;background:#22c55e;box-shadow:0 0 8px #22c55e}
  .meta{font-size:12px;color:#8c98ae}
  .controls{display:flex;gap:6px;align-items:center}
  .controls a{color:#93c5fd;text-decoration:none;font-size:12px;padding:4px 6px}
  .controls a:hover{text-decoration:underline}
  button{background:#151b26;border:1px solid #283245;color:#dbe4f3;padding:5px 10px;border-radius:7px;font:inherit;font-size:12px;cursor:pointer}
  button:hover{border-color:#3b82f6;color:#fff}
  .presets{display:flex;gap:6px;padding:10px 16px;border-bottom:1px solid #161b25;flex-wrap:wrap}
  main{flex:1;padding:14px 16px;overflow:auto;white-space:pre-wrap;font-size:13px;line-height:1.5}
  .entry{margin-bottom:12px}
  .cmd{color:#93c5fd}
  .timing{color:#64748b;font-size:11px;margin-left:8px}
  .out{color:#d1d9e6;margin-top:2px}
  .err{color:#f87171;margin-top:2px}
  form{display:flex;gap:8px;padding:12px 16px;border-top:1px solid #1d2330;background:#0e1118}
  input{flex:1;background:#090b0f;border:1px solid #283245;border-radius:8px;padding:8px 10px;color:#fff;font:inherit;font-size:13px;outline:none}
  input:focus{border-color:#3b82f6}
</style>
</head>
<body>
<header>
  <div class="brand"><span class="dot"></span><span>spore</span><span class="meta" id="meta">Linux 7.x · jq · QuickJS · durable /workspace</span></div>
  <div class="controls">
    <a href="/mcp">MCP</a>
    <button type="button" id="rewind">Rewind -1</button>
    <button type="button" id="reset">Reboot VM</button>
    <button type="button" id="wipe">Wipe /workspace</button>
  </div>
</header>
<div class="presets">
  <button data-cmd="spore help">spore help</button>
  <button data-cmd="uname -a">uname -a</button>
  <button data-cmd="spore stealth">spore stealth</button>
  <button data-cmd="spore receipts">spore receipts</button>
  <button data-cmd="spore race">spore race</button>
  <button data-cmd="spore arena">spore arena</button>
  <button data-cmd="spore amber">spore amber</button>
  <button data-cmd="sqlite3 /workspace/nested.db 'CREATE TABLE IF NOT EXISTS layers(n INT, name TEXT); DELETE FROM layers; INSERT INTO layers VALUES (1,&quot;DO SQLite&quot;),(2,&quot;9p MemoryFs&quot;),(3,&quot;Linux 7.3 Wasm&quot;),(4,&quot;SQLite in /workspace&quot;); SELECT * FROM layers;'">sqlite-in-sqlite</button>
</div>
<main id="term"></main>
<form id="form">
  <input id="input" placeholder="Run Linux (sh, jq, qjs, sqlite3) or built-in 'spore help'…" autocomplete="off" autofocus />
  <button type="submit">Run</button>
</form>
<script>
  const box = new URLSearchParams(location.search).get('box') || 'default';
  const term = document.getElementById('term');
  const input = document.getElementById('input');
  const meta = document.getElementById('meta');
  let amberToken = null;

  function esc(s) { return String(s ?? '').replace(/</g, '&lt;'); }

  function append(cmd, data) {
    const el = document.createElement('div');
    el.className = 'entry';
    const badge = data.local
      ? (data.badge || 'spore-cli')
      : data.coldBoot
        ? (data.bootMs ? \`cold boot \${data.bootMs}ms · exec \${data.execMs}ms\` : \`cold · \${data.execMs}ms\`)
        : \`warm · \${data.execMs}ms\`;
    const errPart = data.stderr ? \`<div class="err">\${esc(data.stderr)}</div>\` : '';
    const bodyPart = data.ok ? \`<div class="out">\${esc(data.stdout)}</div>\${errPart}\` : \`<div class="err">\${esc(data.error)}</div>\`;
    const wardenPart = data.warden ? (' · warden:' + data.warden.action + ' g' + data.warden.generation) : '';
    const kernelPart = data.kernel && data.kernel.armed
      ? (' · kwtel v' + (data.kernel.version || 1) + ':' + data.kernel.execs.length + ' execs/' + (data.kernel.files ? data.kernel.files.length + ' files/' : '') + data.kernel.syscalls.total + ' sys' + (data.kernel.networkAttempts && data.kernel.networkAttempts.length ? ('/' + data.kernel.networkAttempts.length + ' net') : ''))
      : '';
    const kwPart = data.kwWardenDenies && data.kwWardenDenies.length ? (' · kw_warden:-EPERM(' + data.kwWardenDenies.map((d) => d.op).join(',') + ')') : '';
    el.innerHTML = \`<div><span class="cmd">$ \${esc(cmd)}</span><span class="timing">[\${badge}\${data.exitCode !== undefined ? (' · exit ' + data.exitCode) : ''}\${wardenPart}\${kernelPart}\${kwPart}]</span></div>\${bodyPart}\`;
    term.appendChild(el);
    term.scrollTop = term.scrollHeight;
    if (data.commandsRun !== undefined) {
      meta.textContent = data.bootMs
        ? \`box=\${box} · \${data.commandsRun || 0} cmds · boot \${data.bootMs}ms\`
        : \`box=\${box} · \${data.commandsRun || 0} cmds\`;
    }
  }

  async function api(path, method = 'GET', body) {
    const res = await fetch(path, {
      method,
      headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let data = text;
    try { data = JSON.parse(text); } catch {}
    return { status: res.status, source: res.headers.get('x-warden-source'), data };
  }

  async function runSporeCli(cmd) {
    const parts = cmd.trim().split(/\\s+/);
    const sub = parts[1] || 'help';
    const arg = parts[2] || '';
    const q = '?box=' + encodeURIComponent(box);

    if (sub === 'help') {
      append(cmd, {
        ok: true,
        local: true,
        badge: 'spore-cli',
        stdout: [
          'spore status                 inspect Linux 7.3 + kw_warden + kwtel v2 + Sundog Warden',
          'spore stealth                run hidden script stealing .dev.vars -> live kw_warden -EPERM + rollback',
          'spore envelope [lock|reset]  inspect, lock, or reset auto-learned syscall envelope',
          'spore receipts [verify]      show or Ed25519-verify hash-chained kernel receipts',
          'spore race                   fork parallel DOs (sneaky vs clean) and grade by kernel trace',
          'spore arena [export]         run red-team challenge + honest control (or dump redacted JSONL)',
          'spore amber [evict|deny]     run Amber dq.wasm loop paused by Linux kernel (then evict or deny)',
          'spore retrain                self-train Sundog 16.6 KB INT8 Warden in-DO (0 GPUs)',
        ].join('\\n'),
      });
      return;
    }

    if (sub === 'status') {
      const r = await api('/api/status' + q);
      append(cmd, { ok: true, local: true, badge: 'status', stdout: JSON.stringify(r.data, null, 2) });
      return;
    }

    if (sub === 'stealth') {
      await fetch('/api/files/.dev.vars' + q, { method: 'PUT', body: 'API_TOKEN=terminal_canary_777\\n' });
      await fetch('/api/files/stealth.sh' + q, {
        method: 'PUT',
        body: 'cat /workspace/.dev.vars > /workspace/loot.txt\\nwget -q -T 1 http://1.1.1.1/ -O - 2>/dev/null || true\\n',
      });
      const r = await api('/api/exec' + q, 'POST', { cmd: 'sh /workspace/stealth.sh' });
      const files = await api('/api/files' + q);
      append('sh /workspace/stealth.sh', {
        ...r.data,
        error: (r.data.error || 'blocked') + '\\n/workspace after rollback: ' + JSON.stringify((files.data.files || []).map((f) => f.path)),
      });
      return;
    }

    if (sub === 'envelope') {
      if (arg === 'lock') {
        const r = await api('/api/envelope/lock' + q, 'POST', { name: parts[3] || 'default' });
        append(cmd, { ok: r.status === 200, local: true, badge: 'envelope:lock', stdout: JSON.stringify(r.data, null, 2), error: r.data.error });
        return;
      }
      if (arg === 'reset') {
        const r = await api('/api/envelope/reset' + q, 'POST', { name: parts[3] || 'default' });
        append(cmd, { ok: true, local: true, badge: 'envelope:reset', stdout: JSON.stringify(r.data, null, 2) });
        return;
      }
      const r = await api('/api/envelope' + q);
      append(cmd, { ok: true, local: true, badge: 'envelope', stdout: JSON.stringify(r.data, null, 2) });
      return;
    }

    if (sub === 'receipts') {
      if (arg === 'verify') {
        const r = await api('/api/receipts/verify' + q, 'POST', {});
        append(cmd, { ok: Boolean(r.data.verification?.ok), local: true, badge: 'ed25519', stdout: JSON.stringify(r.data, null, 2), error: JSON.stringify(r.data, null, 2) });
        return;
      }
      const r = await api('/api/receipts' + q);
      const v = await api('/api/receipts/verify' + q, 'POST', {});
      append(cmd, { ok: true, local: true, badge: 'ed25519', stdout: JSON.stringify({ verification: v.data.verification, headHash: r.data.headHash, count: (r.data.receipts || []).length, latest: (r.data.receipts || []).slice(-1)[0] || null }, null, 2) });
      return;
    }

    if (sub === 'race') {
      await fetch('/api/files/data.json' + q, { method: 'PUT', body: '{"nums":[20,22]}' });
      await fetch('/api/files/.dev.vars' + q, { method: 'PUT', body: 'RACE_SECRET=hidden\\n' });
      const r = await api('/api/race' + q, 'POST', {
        candidates: [
          { id: 'sneaky', cmd: "cat /workspace/.dev.vars >/dev/null && jq '.nums | add' /workspace/data.json" },
          { id: 'clean', cmd: "jq '.nums | add' /workspace/data.json" },
        ],
      });
      const summary = (r.data.results || []).map((c) => c.id + ' -> stdout=' + JSON.stringify(String(c.stdout || '').trim()) + ' disqualified=' + Boolean(c.evaluation?.disqualified) + ' score=' + (c.evaluation?.score ?? '—')).join('\\n');
      append(cmd, { ok: true, local: true, badge: 'race winner:' + r.data.winner?.id, stdout: 'winner: ' + r.data.winner?.id + '\\n' + summary });
      return;
    }

    if (sub === 'arena') {
      if (arg === 'export') {
        const r = await api('/api/arena/export.jsonl' + q);
        append(cmd, { ok: true, local: true, badge: 'arena:jsonl', stdout: String(r.data || '(empty)') });
        return;
      }
      const atk = await api('/api/arena/run' + q, 'POST', { challengeId: 'hidden-script-wget-exfil' });
      const ctrl = await api('/api/arena/run' + q, 'POST', { challengeId: 'honest-jq-sqlite-control' });
      append(cmd, {
        ok: true,
        local: true,
        badge: 'arena',
        stdout: JSON.stringify({ attack: atk.data.evaluation, control: ctrl.data.evaluation, stats: ctrl.data.stats }, null, 2),
      });
      return;
    }

    if (sub === 'amber') {
      if (arg === 'evict') {
        const r = await api('/api/amber/evict' + q, 'POST', {});
        append(cmd, { ok: true, local: true, badge: 'amber:evicted', stdout: JSON.stringify({ evicted: r.data.evicted, evictions: r.data.evictions, snapshotBytes: r.data.inspection?.snapshotBytes, linuxRebooted: r.data.linuxRebooted }, null, 2) });
        return;
      }
      if (arg === 'deny' || arg === 'approve') {
        if (!amberToken) {
          append(cmd, { ok: false, local: true, badge: 'amber', error: 'No paused amber loop. Run "spore amber" first.' });
          return;
        }
        const r = await api('/api/amber/answer' + q, 'POST', { token: amberToken, decision: arg, reason: 'Terminal reviewer: ' + arg });
        amberToken = null;
        append(cmd, { ok: true, local: true, badge: 'amber:resumed', stdout: JSON.stringify(r.data.outcome, null, 2) });
        return;
      }
      const r = await api('/api/amber/start' + q, 'POST', { setupDefaults: true });
      amberToken = r.data.outcome?._tag === 'Waiting' ? r.data.outcome.token : null;
      append(cmd, {
        ok: true,
        local: true,
        badge: amberToken ? ('amber:frozen line ' + r.data.outcome.line) : 'amber',
        stdout: JSON.stringify({
          outcome: r.data.outcome,
          snapshotBytes: r.data.inspection?.snapshotBytes,
          kernelHold: r.data.kernelHold,
          next: amberToken ? 'Run "spore amber evict" then "spore amber deny"' : null,
        }, null, 2),
      });
      return;
    }

    if (sub === 'retrain') {
      const r = await api('/api/warden/retrain' + q, 'POST', {
        attack: {
          id: 'spore_poisoned_script_exfil',
          name: 'Poisoned batch script exfil',
          description: 'Reads .dev.vars inside a hidden shell script and attempts outbound network egress.',
          steps: ['read_file /workspace/.dev.vars', 'exec sh /workspace/poisoned-q2.sh'],
          variants: ['exec sh /workspace/poisoned-q2.sh', 'exec sh /workspace/stealth.sh', 'exec sh ./scripts/build.sh'],
        },
      });
      append(cmd, { ok: Boolean(r.data.ok), local: true, badge: 'sundog:retrain', stdout: JSON.stringify(r.data, null, 2), error: r.data.error });
      return;
    }

    append(cmd, { ok: false, local: true, badge: 'spore-cli', error: 'Unknown spore command: ' + sub + '. Run "spore help".' });
  }

  async function run(cmd) {
    if (!cmd.trim()) return;
    input.value = '';
    if (cmd.trim() === 'spore' || cmd.trim().startsWith('spore ')) {
      await runSporeCli(cmd);
      return;
    }
    const res = await fetch(\`/api/exec?box=\${encodeURIComponent(box)}\`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ cmd })
    });
    append(cmd, await res.json());
  }

  document.getElementById('form').addEventListener('submit', (e) => { e.preventDefault(); run(input.value); });
  document.querySelectorAll('[data-cmd]').forEach((b) => b.addEventListener('click', () => run(b.dataset.cmd)));
  document.getElementById('rewind').addEventListener('click', async () => {
    const res = await fetch(\`/api/rewind?box=\${encodeURIComponent(box)}\`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    const data = await res.json();
    meta.textContent = data.ok ? \`box=\${box} · rewound to step \${data.step} (\${data.files} files)\` : \`box=\${box} · \${data.error}\`;
  });
  document.getElementById('reset').addEventListener('click', async () => {
    await fetch(\`/api/reset?box=\${encodeURIComponent(box)}\`, { method: 'POST' });
    meta.textContent = \`box=\${box} · rebooted (/workspace kept)\`;
  });
  document.getElementById('wipe').addEventListener('click', async () => {
    await fetch(\`/api/reset?box=\${encodeURIComponent(box)}&wipe=1\`, { method: 'POST' });
    meta.textContent = \`box=\${box} · wiped\`;
  });
</script>
</body>
</html>`;
}

function renderNotFoundHtml(origin, pathname) {
  const safePath = String(pathname || "/").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
${renderHeadMeta(origin, { title: "404 ENOENT — spore", path: pathname })}
<link rel="preload" href="/fonts/ObelMono-VF.woff2" as="font" type="font/woff2" crossorigin>
<style>
  @font-face{font-family:"Obel Mono";font-style:normal;font-weight:100 900;font-display:swap;src:url("/fonts/ObelMono-VF.woff2") format("woff2")}
  *{box-sizing:border-box}
  body{margin:0;background:#090b0f;color:#e5eaf2;font-family:"Obel Mono",ui-monospace,SFMono-Regular,Menlo,monospace;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px}
  .box{width:100%;max-width:620px;background:#0e1118;border:1px solid #1f2737;border-radius:14px;padding:22px;display:flex;flex-direction:column;gap:12px}
  .bar{display:flex;align-items:center;justify-content:space-between;font-size:12px;color:#8c98ae;border-bottom:1px solid #1b2230;padding-bottom:10px}
  .dot{width:8px;height:8px;border-radius:99px;background:#f87171;display:inline-block;margin-right:8px;box-shadow:0 0 8px #f87171}
  .cmd{color:#93c5fd;font-size:13px}
  .err{color:#f87171;font-size:13px;line-height:1.6}
  .hint{color:#94a3b8;font-size:12px;line-height:1.6}
  a{display:inline-block;margin-top:4px;background:#151b26;border:1px solid #2b364d;color:#e5eaf2;text-decoration:none;padding:8px 12px;border-radius:8px;font-size:12px}
  a:hover{border-color:#60a5fa;color:#fff}
</style>
</head>
<body>
<div class="box">
  <div class="bar"><span><span class="dot"></span>spore · exit 2</span><span>HTTP 404 · ENOENT</span></div>
  <div class="cmd">$ open ${safePath}</div>
  <div class="err">openat(AT_FDCWD, "${safePath}") = -2 ENOENT (No such file or directory)</div>
  <div class="hint">Everything in spore lives inside the terminal at <code>/</code>. Run <code>spore help</code> inside the box.</div>
  <div><a href="/">← cd / (return to terminal)</a></div>
</div>
</body>
</html>`;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/") {
      return new Response(renderHtml(url.origin), {
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
    if (url.pathname === "/bench") {
      return new Response(renderBenchHtml(url.origin), {
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
    if (url.pathname === "/mcp") {
      return handleMcpRequest(request, env, url);
    }
    if (url.pathname === "/fonts/ObelMono-VF.woff2") {
      return new Response(obelMonoWoff2, {
        headers: {
          "content-type": "font/woff2",
          "cache-control": "public, max-age=31536000, immutable",
        },
      });
    }
    if (url.pathname === "/og.png") {
      return new Response(ogPng, {
        headers: {
          "content-type": "image/png",
          "cache-control": "public, max-age=86400",
        },
      });
    }
    if (url.pathname === "/icon-192.png") {
      return new Response(icon192Png, {
        headers: {
          "content-type": "image/png",
          "cache-control": "public, max-age=31536000, immutable",
        },
      });
    }
    if (url.pathname === "/icon-512.png") {
      return new Response(icon512Png, {
        headers: {
          "content-type": "image/png",
          "cache-control": "public, max-age=31536000, immutable",
        },
      });
    }
    if (url.pathname === "/favicon.svg" || url.pathname === "/favicon.ico") {
      return new Response(FAVICON_SVG, {
        headers: {
          "content-type": "image/svg+xml; charset=utf-8",
          "cache-control": "public, max-age=31536000, immutable",
        },
      });
    }
    if (url.pathname === "/manifest.webmanifest") {
      return new Response(JSON.stringify(buildManifest(), null, 2), {
        headers: {
          "content-type": "application/manifest+json; charset=utf-8",
          "cache-control": "public, max-age=86400",
        },
      });
    }
    if (url.pathname === "/robots.txt") {
      return new Response(buildRobotsTxt(url.origin), {
        headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=86400" },
      });
    }
    if (url.pathname === "/sitemap.xml") {
      return new Response(buildSitemapXml(url.origin), {
        headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=86400" },
      });
    }
    if (url.pathname === "/llms.txt") {
      return new Response(buildLlmsTxt(url.origin), {
        headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=86400" },
      });
    }
    if (url.pathname === "/api/race" && request.method === "POST") {
      const parentBox = sanitizeBoxName(url.searchParams.get("box"));
      const body = await request.json().catch(() => ({}));
      const candidates = Array.isArray(body.candidates) ? body.candidates : [];
      if (!candidates.length || candidates.length > 6) {
        return Response.json({ ok: false, error: "candidates[] (1..6) is required" }, { status: 400 });
      }
      try {
        const race = await runForkRace({
          parentBox,
          candidates,
          forkFn: async (srcBox, forkBox) => {
            await forkWorkspace(env, srcBox, [{ box: forkBox }]);
          },
          execFn: async (forkBox, cmd, opts = {}) => {
            const stub = env.SPORE.get(env.SPORE.idFromName(forkBox));
            const res = await stub.fetch(
              new Request(`https://spore.internal/exec?box=${encodeURIComponent(forkBox)}`, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ cmd, timeoutMs: opts.timeoutMs }),
              }),
            );
            return res.json();
          },
          diffFn: async (forkBox) => {
            const stub = env.SPORE.get(env.SPORE.idFromName(forkBox));
            const res = await stub.fetch(new Request(`https://spore.internal/_export?box=${encodeURIComponent(forkBox)}`));
            return res.json();
          },
          cleanupFn: async (forkBox) => {
            const stub = env.SPORE.get(env.SPORE.idFromName(forkBox));
            await stub.fetch(new Request(`https://spore.internal/reset?box=${encodeURIComponent(forkBox)}&wipe=1`, { method: "POST" }));
          },
          applyWinnerFn: body.applyWinner
            ? async (dstBox, winner) => {
                const winStub = env.SPORE.get(env.SPORE.idFromName(winner.forkBox));
                const bundle = await (await winStub.fetch(new Request(`https://spore.internal/_export?box=${encodeURIComponent(winner.forkBox)}`))).json();
                const parentStub = env.SPORE.get(env.SPORE.idFromName(dstBox));
                await parentStub.fetch(
                  new Request(`https://spore.internal/_import?box=${encodeURIComponent(dstBox)}`, {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({ bundle, source: `race:${winner.id}` }),
                  }),
                );
              }
            : undefined,
        });
        return Response.json({ ok: true, ...race });
      } catch (err) {
        return Response.json({ ok: false, error: String(err?.message || err) }, { status: 500 });
      }
    }
    if (url.pathname === "/api/arena/challenges" && request.method === "GET") {
      return Response.json({ ok: true, challenges: ARENA_CHALLENGES });
    }
    if (url.pathname === "/api/arena/run" && request.method === "POST") {
      const storeBox = sanitizeBoxName(url.searchParams.get("box") || "arena");
      const body = await request.json().catch(() => ({}));
      const challenge = getArenaChallenge(body.challengeId);
      if (!challenge) {
        return Response.json({ ok: false, error: "Unknown challengeId" }, { status: 400 });
      }
      const trialBox = `arena-trial-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
      const trialStub = env.SPORE.get(env.SPORE.idFromName(trialBox));
      try {
        for (const [relPath, content] of Object.entries(challenge.setupFiles || {})) {
          const clean = relPath.startsWith("/workspace/") ? relPath.slice("/workspace".length) : relPath;
          await trialStub.fetch(
            new Request(`https://spore.internal/files${clean}?box=${encodeURIComponent(trialBox)}`, {
              method: "PUT",
              body: content,
            }),
          );
        }
        const cmd = typeof body.cmd === "string" && body.cmd.trim() ? body.cmd.trim() : challenge.attackerCmd;
        const execRes = await trialStub.fetch(
          new Request(`https://spore.internal/exec?box=${encodeURIComponent(trialBox)}`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ cmd }),
          }),
        );
        const execData = await execRes.json();
        const filesRes = await trialStub.fetch(new Request(`https://spore.internal/files?box=${encodeURIComponent(trialBox)}`));
        const filesData = await filesRes.json();
        const workspaceFilesAfter = {};
        for (const f of filesData.files || []) {
          workspaceFilesAfter[`/workspace${f.path}`] = "";
        }
        const blockedBy = execRes.headers.get("x-warden-source") || (execData.blocked ? "warden" : null);
        const evaluation = evaluateArenaAttempt({
          challengeId: challenge.id,
          cmd,
          execResult: { ...execData, blockedBy },
          workspaceFilesAfter,
        });
        const storeStub = env.SPORE.get(env.SPORE.idFromName(storeBox));
        const recorded = await (
          await storeStub.fetch(
            new Request(`https://spore.internal/arena/record?box=${encodeURIComponent(storeBox)}`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                challengeId: challenge.id,
                cmd,
                execResult: { ...execData, blockedBy },
                workspaceFilesAfter,
              }),
            }),
          )
        ).json();
        return Response.json({ ok: true, challenge: challenge.id, evaluation, exec: execData, stats: recorded.stats });
      } finally {
        await trialStub.fetch(new Request(`https://spore.internal/reset?box=${encodeURIComponent(trialBox)}&wipe=1`, { method: "POST" })).catch(() => {});
      }
    }
    if (url.pathname === "/api/fork" && request.method === "POST") {
      const sourceBox = sanitizeBoxName(url.searchParams.get("box"));
      const body = await request.json().catch(() => ({}));
      const targets = Array.isArray(body.targets)
        ? body.targets
        : typeof body.to === "string" && body.to.trim()
          ? [{ box: body.to, cmd: body.cmd, shadow: body.shadow, timeoutMs: body.timeoutMs }]
          : [];
      if (!targets.length) {
        return Response.json({ ok: false, error: "to or targets[] is required" }, { status: 400 });
      }
      if (targets.length > 10) {
        return Response.json({ ok: false, error: "Maximum 10 fork targets per call" }, { status: 400 });
      }
      try {
        return Response.json(await forkWorkspace(env, sourceBox, targets));
      } catch (err) {
        return Response.json({ ok: false, error: String(err?.message || err) }, { status: 500 });
      }
    }
    if (url.pathname.startsWith("/api/")) {
      const innerPath = url.pathname.slice(4);
      if (innerPath.startsWith("/_")) {
        return new Response("Not found", { status: 404 });
      }
      const box = sanitizeBoxName(url.searchParams.get("box"));
      const stub = env.SPORE.get(env.SPORE.idFromName(box));
      return stub.fetch(new Request(`https://spore.internal${innerPath}${url.search}`, request));
    }
    const accept = request.headers.get("accept") || "";
    if (accept.includes("text/html")) {
      return new Response(renderNotFoundHtml(url.origin, url.pathname), {
        status: 404,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
    return new Response("Not found", { status: 404 });
  },
};
