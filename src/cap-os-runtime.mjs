import { createBoundKeyring } from "cap-os/keyring";
import { createWardenSlot } from "cap-os/warden-slot";
import { createTarpitWarden } from "cap-os/tarpit-warden";
import {
  createCapBrokerRegistry,
  runInCfLoaderRoom,
} from "cap-os/cf-loader-room";
import {
  createBoundRoomBroker,
  createLinearCapability,
} from "cap-os/zero-ambient-loader";

const ENC = new TextEncoder();
const DEC = new TextDecoder();

function fsErr(code, message) {
  const err = new Error(message || code);
  err.code = code;
  return err;
}

function normalizePath(raw) {
  const parts = String(raw || "/")
    .replaceAll("\\", "/")
    .split("/")
    .filter((p) => p && p !== ".");
  return "/" + parts.join("/");
}

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", ENC.encode(String(text ?? "")));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const sporeCapBrokerRegistry = createCapBrokerRegistry();

export async function createSporeBoundKeyring({
  boxName = "default",
  ownerNamedTargets = [],
} = {}) {
  const defaults = [
    `box:${boxName}`,
    `receipt:${boxName}`,
    ...ownerNamedTargets,
  ];
  return createBoundKeyring({
    keyId: `spore:${boxName}`,
    ownerNamedTargets: [...new Set(defaults)],
  });
}

// Plan 9 /mnt/keyring VFS backed by cap-os non-extractable Ed25519 keyring.
// Enforces:
//   - /mnt/keyring/private  -> always throws EPERM
//   - /mnt/keyring/pub      -> returns 32-byte public key without tainting
//   - /mnt/keyring/sign     -> signs payload and latches sticky egress taint
//   - /mnt/keyring/mint     -> mints owner-named subject or refuses TargetNotNamed
//   - /mnt/keyring/receipts -> unbroken SHA-256 receipt chain (zero key material)
//   - /mnt/keyring/status   -> keyring fingerprint, taint latch, receipt count
export class CapOsKeyringVfs {
  constructor({ boxName = "default", ownerNamedTargets = [], keyring = null } = {}) {
    this.boxName = boxName;
    this.ownerNamedTargets = ownerNamedTargets;
    this.keyring = keyring;
    this.keyringPromise = keyring ? Promise.resolve(keyring) : null;
    this.lastSignResult = null;
    this.lastMintResult = null;
    this.version = 1;
  }

  async ensureKeyring() {
    if (this.keyring) {
      return this.keyring;
    }
    if (!this.keyringPromise) {
      this.keyringPromise = createSporeBoundKeyring({
        boxName: this.boxName,
        ownerNamedTargets: this.ownerNamedTargets,
      }).then((kr) => {
        this.keyring = kr;
        return kr;
      });
    }
    return this.keyringPromise;
  }

  isTainted() {
    return Boolean(this.keyring && this.keyring.isTainted());
  }

  readmeText() {
    return [
      "cap-os Bound-Key File Server (/mnt/keyring)",
      "Nodes:",
      "  /mnt/keyring/private  - always refuses with -EPERM (non-extractable Ed25519)",
      "  /mnt/keyring/pub      - 32-byte Ed25519 public key (does not taint)",
      "  /mnt/keyring/sign     - write message to sign; latches sticky egress taint",
      "  /mnt/keyring/mint     - write owner-named subject to mint; latches sticky taint",
      "  /mnt/keyring/status   - fingerprint, taint latch, and receipt count JSON",
      "  /mnt/keyring/receipts - SHA-256 hash-chained receipt log JSON",
      "",
    ].join("\n");
  }

  readTextFor(p) {
    if (p === "/README") {
      return this.readmeText();
    }
    if (p === "/pub") {
      if (!this.keyring) {
        return JSON.stringify({ ready: false, note: "open /api/keyring or initialize keyring" }) + "\n";
      }
      return `${this.keyring.publicKeyHex}\n`;
    }
    if (p === "/status") {
      const kr = this.keyring;
      return `${JSON.stringify({
        keyId: kr ? kr.keyId : `spore:${this.boxName}`,
        fingerprint: kr ? kr.fingerprint : null,
        publicKeyHex: kr ? kr.publicKeyHex : null,
        tainted: this.isTainted(),
        receiptCount: kr ? kr.getReceipts().length : 0,
      }, null, 2)}\n`;
    }
    if (p === "/receipts") {
      const receipts = this.keyring ? this.keyring.getReceipts() : [];
      return `${JSON.stringify(receipts, null, 2)}\n`;
    }
    if (p === "/sign") {
      return this.lastSignResult ? `${JSON.stringify(this.lastSignResult)}\n` : "";
    }
    if (p === "/mint") {
      return this.lastMintResult ? `${JSON.stringify(this.lastMintResult)}\n` : "";
    }
    return null;
  }

  getattr(rawPath) {
    const p = normalizePath(rawPath);
    if (p === "/") {
      return { type: "dir", mode: 0o755, size: 0, mtimeMs: Date.now() };
    }
    if (p === "/private") {
      return { type: "file", mode: 0o000, size: 0, mtimeMs: Date.now(), version: this.version };
    }
    if (p === "/sign" || p === "/mint") {
      const txt = this.readTextFor(p) || "";
      return { type: "file", mode: 0o666, size: ENC.encode(txt).byteLength, mtimeMs: Date.now(), version: this.version };
    }
    const txt = this.readTextFor(p);
    if (txt !== null) {
      return { type: "file", mode: 0o444, size: ENC.encode(txt).byteLength, mtimeMs: Date.now(), version: this.version };
    }
    throw fsErr("ENOENT", p);
  }

  readdir(rawPath) {
    const p = normalizePath(rawPath);
    if (p !== "/") {
      throw fsErr("ENOTDIR", p);
    }
    return [
      { name: "README", type: "file" },
      { name: "private", type: "file" },
      { name: "pub", type: "file" },
      { name: "sign", type: "file" },
      { name: "mint", type: "file" },
      { name: "status", type: "file" },
      { name: "receipts", type: "file" },
    ];
  }

  open(rawPath, flags = {}) {
    const p = normalizePath(rawPath);
    if (p === "/") {
      throw fsErr("EISDIR", p);
    }
    if (p === "/private") {
      throw fsErr("EPERM", "/mnt/keyring/private is non-extractable (-EPERM)");
    }
    if (p === "/sign" || p === "/mint") {
      const readSnapshot = ENC.encode(this.readTextFor(p) || "");
      const writeBuf = { bytes: new Uint8Array(0), wrote: false };
      const self = this;
      return {
        read(offset, length) {
          if (offset >= readSnapshot.byteLength) {
            return new Uint8Array(0);
          }
          return readSnapshot.subarray(offset, Math.min(readSnapshot.byteLength, offset + length));
        },
        write(offset, data) {
          const chunk = data instanceof Uint8Array ? data : new Uint8Array(data);
          const end = offset + chunk.byteLength;
          if (end > writeBuf.bytes.byteLength) {
            const grown = new Uint8Array(end);
            grown.set(writeBuf.bytes, 0);
            writeBuf.bytes = grown;
          }
          writeBuf.bytes.set(chunk, offset);
          writeBuf.wrote = true;
          return chunk.byteLength;
        },
        getattr() {
          const sz = flags.write ? writeBuf.bytes.byteLength : readSnapshot.byteLength;
          return { type: "file", mode: 0o666, size: sz, mtimeMs: Date.now(), version: self.version };
        },
        setattr() {},
        async close() {
          if (!writeBuf.wrote) {
            return;
          }
          const kr = await self.ensureKeyring();
          const text = DEC.decode(writeBuf.bytes).trim();
          if (p === "/sign") {
            const out = await kr.open("/mnt/keyring/sign", text);
            self.lastSignResult = {
              ok: out.ok,
              signatureHex: out.signatureHex,
              domain: out.domain,
              tainted: kr.isTainted(),
              receipt: out.receipt,
            };
          } else {
            const out = await kr.open("/mnt/keyring/mint", { subject: text });
            self.lastMintResult = {
              ok: out.ok,
              errno: out.errno || null,
              subject: out.subject || text,
              signatureHex: out.signatureHex || null,
              tainted: kr.isTainted(),
              receipt: out.receipt,
            };
          }
          self.version += 1;
        },
      };
    }

    const txt = this.readTextFor(p);
    if (txt === null) {
      throw fsErr("ENOENT", p);
    }
    if (flags.write) {
      throw fsErr("EACCES", `read-only file ${p}`);
    }
    const bytes = ENC.encode(txt);
    const self = this;
    return {
      read(offset, length) {
        if (offset >= bytes.byteLength) {
          return new Uint8Array(0);
        }
        return bytes.subarray(offset, Math.min(bytes.byteLength, offset + length));
      },
      write() {
        throw fsErr("EACCES", `read-only file ${p}`);
      },
      getattr() {
        return { type: "file", mode: 0o444, size: bytes.byteLength, mtimeMs: Date.now(), version: self.version };
      },
      setattr() {},
      close() {},
    };
  }

  async callNode(nodePath, payload) {
    const kr = await this.ensureKeyring();
    return kr.open(nodePath, payload);
  }
}

// Active cap-os Warden + Tarpit admission guard for Spore tool/command execution.
// Combines cap-os/warden-slot (destructive & exfil gate) + cap-os/tarpit-warden
// (loop / token-burn / captcha tarpit detector) and emits a SHA-256 hash-chained
// verifiable receipt for every admission decision.
export function createSporeCapOsGuard({
  boxName = "default",
  tarpitOptions = {},
  wardenOptions = {},
} = {}) {
  const slot = createWardenSlot({
    id: `spore:${boxName}`,
    ...wardenOptions,
  });
  const trips = [];
  const tarpit = createTarpitWarden({
    ...tarpitOptions,
    onTrip: (telemetry) => {
      trips.push(telemetry);
    },
  });

  const receipts = [];
  let prevHash = "0".repeat(64);

  async function appendReceipt({ command, verdict, codes, reason, epoch, tarpitTripped }) {
    const seq = receipts.length;
    const commandDigest = await sha256Hex(command);
    const body = {
      seq,
      boxName,
      commandDigest,
      verdict,
      codes: Array.isArray(codes) ? codes : [],
      reason: reason || null,
      epoch: epoch ?? null,
      tarpitTripped: Boolean(tarpitTripped),
      prevHash,
    };
    const entryHash = await sha256Hex(JSON.stringify(body));
    const entry = { ...body, entryHash };
    receipts.push(entry);
    prevHash = entryHash;
    return entry;
  }

  return {
    slot,
    tarpit,
    getTrips: () => trips.map((t) => ({ ...t })),
    getReceipts: () => receipts.map((r) => ({ ...r })),
    isTripped: () => tarpit.signal.aborted,

    async admitCommand({
      command = "",
      cwd = "/workspace",
      env = {},
      action = null,
      state = null,
      tokens = 0,
      progress = null,
      gate = null,
      wait = false,
    } = {}) {
      const cmd = String(command || "").trim();

      if (tarpit.signal.aborted) {
        const receipt = await appendReceipt({
          command: cmd,
          verdict: "TARPIT_TRIPPED",
          codes: ["TARPIT_ABORT_LATCHED"],
          reason: trips[trips.length - 1]?.reason || "tarpit_aborted",
          epoch: null,
          tarpitTripped: true,
        });
        return {
          allowed: false,
          blocked: true,
          source: "cap-os/tarpit-warden",
          errno: "EPERM",
          codes: ["TARPIT_ABORT_LATCHED"],
          tarpit: trips[trips.length - 1] || { tripped: true },
          receipt,
        };
      }

      const wardenDecision = await slot.evaluate({ command: cmd, cwd, env });
      if (wardenDecision.blocked) {
        const receipt = await appendReceipt({
          command: cmd,
          verdict: "WARDEN_BLOCK",
          codes: wardenDecision.codes,
          reason: wardenDecision.codes.join(", "),
          epoch: wardenDecision.epoch,
          tarpitTripped: false,
        });
        return {
          allowed: false,
          blocked: true,
          source: "cap-os/warden-slot",
          errno: "EPERM",
          codes: wardenDecision.codes,
          warden: wardenDecision,
          receipt,
        };
      }

      const shouldObserveTarpit =
        action !== null ||
        state !== null ||
        Number(tokens) > 0 ||
        progress !== null ||
        gate !== null;

      let tarpitStep = null;
      if (shouldObserveTarpit) {
        tarpitStep = tarpit.observe({
          action: action ?? cmd,
          state: state ?? cmd,
          tokens: Number(tokens) || 0,
          ...(progress !== null ? { progress } : {}),
          ...(gate ? { gate } : {}),
          wait: Boolean(wait),
        });
        if (tarpitStep.tripped) {
          const receipt = await appendReceipt({
            command: cmd,
            verdict: "TARPIT_TRIPPED",
            codes: [`TARPIT_${String(tarpitStep.reason || "LOOP").toUpperCase()}`],
            reason: tarpitStep.reason,
            epoch: wardenDecision.epoch,
            tarpitTripped: true,
          });
          return {
            allowed: false,
            blocked: true,
            source: "cap-os/tarpit-warden",
            errno: "EPERM",
            codes: receipt.codes,
            tarpit: tarpitStep,
            receipt,
          };
        }
      }

      const receipt = await appendReceipt({
        command: cmd,
        verdict: "ALLOW",
        codes: [],
        reason: null,
        epoch: wardenDecision.epoch,
        tarpitTripped: false,
      });
      return {
        allowed: true,
        blocked: false,
        source: "cap-os",
        codes: [],
        warden: wardenDecision,
        tarpit: tarpitStep,
        receipt,
      };
    },
  };
}

// Execute untrusted user/agent code inside a real Cloudflare env.LOADER V8 isolate
// with globalOutbound: null and optional linear RPC capability stubs via CapOsBrokerEntrypoint.
export async function runInSporeZeroAmbientRoom({
  env,
  ctx = null,
  artifactSource,
  target = null,
  ownerNamedTargets = [],
  capabilities = {},
  verifySnippet = null,
  isolateId = "",
  makeCapBrokerStub = null,
} = {}) {
  const loader = env?.LOADER || null;
  const stubFactory =
    typeof makeCapBrokerStub === "function"
      ? makeCapBrokerStub
      : ctx?.exports?.CapOsBrokerEntrypoint
        ? ({ roomId, token }) =>
            ctx.exports.CapOsBrokerEntrypoint({ props: { roomId, token } })
        : null;

  if (target) {
    const broker = await createBoundRoomBroker({
      ownerNamedTargets,
      loader,
      capRegistry: sporeCapBrokerRegistry,
      makeCapBrokerStub: stubFactory,
    });
    const receipt = await broker.verifyArtifact({
      target,
      artifactSource: String(artifactSource ?? ""),
      testRunner: (src) => !verifySnippet || src.includes(verifySnippet),
    });
    const exec = await broker.executeVerified({
      target,
      artifactSource: String(artifactSource ?? ""),
      receipt,
      makeCapabilities: () => capabilities,
    });
    return {
      ...exec,
      verified: receipt.passed,
      artifactHash: receipt.artifactHash,
    };
  }

  return runInCfLoaderRoom({
    loader,
    artifactSource: String(artifactSource ?? ""),
    capabilities,
    capRegistry: sporeCapBrokerRegistry,
    makeCapBrokerStub: stubFactory,
    isolateId,
  });
}

export { createLinearCapability };
