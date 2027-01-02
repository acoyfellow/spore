const LIMITS = Object.freeze({ isolates: 512, sendMs: 3000, pollMs: 20, askMs: 60 });
const pause = (ms) => new Promise((resolve) => {setTimeout(resolve, ms);});

async function deliver({ target, host, code, askMs, now, wait }) {
  let openedAt = 0;
  const asked = host.needsPreviewCode(target).then((isNeeded) => {
    openedAt = now();
    return isNeeded;
  });
  const answer = await Promise.race([asked, wait(askMs).then(() => null)]);
  if (answer === null) {
    const received = host.receivePreviewCode(target, code);
    received.catch(() => null);
    await asked.then((isNeeded) => isNeeded && received);
  } else if (answer) {
    await host.receivePreviewCode(target, code);
  }
  return openedAt;
}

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
      const openedAt = await deliver({ target, host, code, askMs: limits.askMs, now, wait });
      entry.stages = { open: openedAt - entry.at, send: now() - openedAt };
      entry.done = true;
    } catch {
      if (sent.get(id) === entry) {sent.delete(id);}
    }
  };
  return Object.assign(send, { stages: (target) => sent.get(target?.isolateId)?.stages || {} });
}
