export const ANALYTICS_DATASET = "spore_events";

export const ANALYTICS_SCHEMA = {
  dataset: ANALYTICS_DATASET,
  binding: "ANALYTICS",
  indexes: ["event"],
  blobs: ["event", "target", "outcome", "actor", "detail"],
  doubles: ["durationMs", "bytes", "count"],
};

function clipBlob(value, max = 128) {
  return String(value ?? "").trim().slice(0, max);
}

function safeDouble(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

export function recordSporeEvent(env, evt = {}) {
  const binding = env?.ANALYTICS;
  if (!binding || typeof binding.writeDataPoint !== "function") return false;
  const event = clipBlob(evt.event || "unknown", 64);
  const target = clipBlob(evt.target || "", 96);
  const outcome = clipBlob(evt.outcome || "ok", 32);
  const actor = clipBlob(evt.actor || "anon", 32);
  const detail = clipBlob(evt.detail || "", 128);
  const durationMs = safeDouble(evt.durationMs);
  const bytes = safeDouble(evt.bytes);
  const count = safeDouble(evt.count ?? 1);
  try {
    binding.writeDataPoint({
      indexes: [event.slice(0, 64)],
      blobs: [event, target, outcome, actor, detail],
      doubles: [durationMs, bytes, count],
    });
    return true;
  } catch {
    return false;
  }
}
