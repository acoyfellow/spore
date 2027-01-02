const LIMITS = Object.freeze({ isolates: 512, sendMs: 3000, pollMs: 20 });
const pause = (ms) => new Promise((resolve) => {setTimeout(resolve, ms);});

export function createPreviewCodeSender({ find, now = Date.now, wait = pause, limits = LIMITS }) {
  const sent = new Map();
  const isSending = (id) => {
    const entry = sent.get(id);
    return Boolean(entry) && !entry.done && now() - entry.at < limits.sendMs;
  };
  const send = async (target, host) => {
    const id = target.isolateId;
    while (isSending(id)) {await wait(limits.pollMs);}
    if (sent.get(id)?.done) {return;}
    const code = find(target);
    if (!code) {return;}
    const entry = { at: now(), done: false };
    sent.delete(id);
    if (sent.size >= limits.isolates) {sent.delete(sent.keys().next().value);}
    sent.set(id, entry);
    try {
      const isNeeded = await host.needsPreviewCode(target);
      const openedAt = now();
      if (isNeeded) {await host.receivePreviewCode(target, code);}
      entry.stages = { open: openedAt - entry.at, send: now() - openedAt };
      entry.done = true;
    } catch {
      if (sent.get(id) === entry) {sent.delete(id);}
    }
  };
  return Object.assign(send, { stages: (target) => sent.get(target?.isolateId)?.stages || {} });
}
