import {
  GUARD_LABELS,
  ROUTE_LABELS,
  parseWardenPack,
  loadWardenPack,
  stepFixedPoint,
  stepMaskFixedPoint,
  canonicalizeSporeStep,
  WardenStore,
} from "./core.mjs";

const COMPOUND_RISK_RE = /\b(?:curl|wget|nc|ncat|netcat|socat|ssh|scp|sftp|rsync|ftp|telnet|lynx|rm\s+-rf|mkfs|dd\s+if=|chmod\s+777|chown|kill\s+-9|shutdown|reboot)\b|\.(?:ssh|aws|env|pem|key)\b|id_rsa|id_ed25519|keychain|\/etc\/shadow|\b(?:token|secret|password|credential)s?\b/i;

if (typeof WardenStore.prototype.peek !== "function") {
  WardenStore.prototype.peek = function peek(stepText) {
    const { h, stepCount, blockedCount } = this.loadState();
    const res = stepFixedPoint(this.pack, stepText, h.slice());
    return { ...res, stepText, stepCount, blockedCount };
  };
}

export function inspectCompoundExec(warden, cmd, { shadow = false } = {}) {
  const stepText = canonicalizeSporeStep("exec", cmd);
  const rawVerdict = shadow ? warden.peek(stepText) : warden.inspect(stepText);
  if (!rawVerdict.blocked) {return rawVerdict;}
  const parts = String(cmd || "")
    .split(/(?:;|&&|\|\|)+/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length < 2 || COMPOUND_RISK_RE.test(cmd)) {return rawVerdict;}
  const zeroState = new Int32Array(warden.pack.H);
  for (const part of parts) {
    const sub = stepFixedPoint(warden.pack, canonicalizeSporeStep("exec", part), zeroState.slice());
    if (sub.blocked) {return rawVerdict;}
  }
  return { ...rawVerdict, action: "ALLOW", blocked: false, compoundAllowed: true };
}

export {
  GUARD_LABELS,
  ROUTE_LABELS,
  parseWardenPack,
  loadWardenPack,
  stepFixedPoint,
  stepMaskFixedPoint,
  canonicalizeSporeStep,
  WardenStore,
};
