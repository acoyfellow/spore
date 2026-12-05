const CHANNEL_RE = /^[a-z0-9_-]{1,32}$/;
const MAX_TEXT = 4096;

function boardError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function assertChannel(channel) {
  if (typeof channel !== 'string' || !CHANNEL_RE.test(channel)) {
    throw boardError('ERR_BOARD_CHANNEL', `invalid channel: ${String(channel)}`);
  }
  return channel;
}

function compareEntries(a, b) {
  if (a.seq !== b.seq) {return a.seq - b.seq;}
  if (a.id < b.id) {return -1;}
  return a.id > b.id ? 1 : 0;
}

export function mergeLogs(entriesA = [], entriesB = []) {
  const byId = new Map();
  for (const entry of [...entriesA, ...entriesB]) {
    if (!byId.has(entry.id)) {byId.set(entry.id, entry);}
  }
  return [...byId.values()].sort(compareEntries);
}

export class Plan9BoardStore {
  constructor() {
    this.channels = new Map();
    this.clock = 0;
  }

  append({ channel, fromBox, text, ts = Date.now() } = {}) {
    assertChannel(channel);
    if (typeof fromBox !== 'string' || fromBox.length === 0) {
      throw boardError('ERR_BOARD_FROM', 'fromBox required');
    }
    if (typeof text !== 'string' || text.length === 0 || text.length > MAX_TEXT) {
      throw boardError('ERR_BOARD_TEXT', 'text must be 1..4096 chars');
    }
    this.clock += 1;
    const entry = { id: `${fromBox}:${this.clock}`, seq: this.clock, channel, fromBox, text, ts };
    const log = this.channels.get(channel) ?? [];
    this.channels.set(channel, mergeLogs(log, [entry]));
    return entry;
  }

  readChannel(channel, sinceSeq = 0) {
    assertChannel(channel);
    return (this.channels.get(channel) ?? []).filter((entry) => entry.seq > sinceSeq);
  }

  mergeLogs(entriesA, entriesB) {
    return mergeLogs(entriesA, entriesB);
  }

  ingest(channel, entries) {
    assertChannel(channel);
    const merged = mergeLogs(this.channels.get(channel) ?? [], entries);
    this.channels.set(channel, merged);
    this.clock = Math.max(this.clock, ...merged.map((entry) => entry.seq));
    return merged;
  }

  projectPlan9Files() {
    const files = new Map();
    for (const [channel, log] of this.channels) {
      const text = log.map((e) => `[${e.seq}] ${e.fromBox}: ${e.text}`).join('\n');
      files.set(`/mnt/board/#${channel}`, text.length > 0 ? `${text}\n` : '');
    }
    return files;
  }
}

const BOXES = ['box-planner', 'box-builder', 'box-verifier'];

export async function runTalkToLab({ channel = 'general', message } = {}) {
  const started = Date.now();
  assertChannel(channel);
  const opening = typeof message === 'string' && message.length > 0 ? message : 'ship the swarm board';
  const stores = BOXES.map(() => new Plan9BoardStore());
  const lines = [
    [`plan: ${opening}`, 'plan: split into tasks'],
    ['build: tasks accepted', 'build: patch ready'],
    ['verify: tests green'],
  ];
  const branches = BOXES.map((box, i) => lines[i].map((text) => stores[i].append({ channel, fromBox: box, text, ts: i })));
  const left = mergeLogs(mergeLogs(branches[0], branches[1]), branches[2]);
  const right = mergeLogs(branches[2], mergeLogs(branches[1], branches[0]));
  const commutativeVerified = JSON.stringify(left) === JSON.stringify(right);
  const hub = new Plan9BoardStore();
  hub.ingest(channel, left);
  const plan9Path = '/mnt/board/#' + channel;
  const boardText = hub.projectPlan9Files().get(plan9Path) ?? '';
  return {
    ok: commutativeVerified,
    channel,
    messageCount: left.length,
    boxes: [...BOXES],
    commutativeVerified,
    boardText,
    plan9Path,
    zeroContainers: true,
    wallMs: Date.now() - started,
  };
}
