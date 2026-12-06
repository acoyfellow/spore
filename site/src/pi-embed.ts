import {
  Box,
  CombinedAutocompleteProvider,
  Container,
  Editor,
  Loader,
  Markdown,
  Spacer,
  Text as TuiText,
  TuiMainScreen,
  visibleWidth,
} from "@earendil-works/pi-tui";
import type { Component, EditorTheme, MarkdownTheme, SlashCommand } from "@earendil-works/pi-tui";
import { mount } from "cloudterm";
import type { Terminal } from "cloudterm";
import { CloudtermTerminal } from "./cloudterm-terminal";

export type PiSkinId = "spore" | "paper" | "dusk" | "phosphor";
export type PiFontId = "mono" | "sans" | "serif";

export interface PiTurnCheckpoint {
  readonly turnIndex: number;
  readonly boxName: string;
  readonly model: string;
  readonly prompt: string;
  readonly answerPreview: string;
  readonly workspaceStep: number;
  readonly snapshotGen: number | null;
  readonly parentBox: string | null;
  readonly parentTurn: number | null;
  readonly createdAt: number;
}

export interface PiPeerInfo {
  readonly peerId: string;
  readonly label: string;
  readonly color: string;
  readonly slot: number;
  readonly lineIdx?: number;
  readonly startOff?: number;
  readonly endOff?: number;
}

export interface PiPeerTagRect {
  readonly peerId: string;
  readonly label: string;
  readonly color: string;
  readonly left: number;
  readonly top: number;
}

export interface PiSelectionState {
  readonly open: boolean;
  readonly text: string;
  readonly blockId: string | null;
  readonly left: number;
  readonly top: number;
}

export interface PiUiSnapshot {
  readonly connected: boolean;
  readonly busy: boolean;
  readonly model: string;
  readonly peerId: string;
  readonly peerLabel: string;
  readonly peerColor: string;
  readonly peerCount: number;
  readonly peers: ReadonlyArray<PiPeerInfo>;
  readonly peerTags: ReadonlyArray<PiPeerTagRect>;
  readonly turns: ReadonlyArray<PiTurnCheckpoint>;
  readonly selection: PiSelectionState;
  readonly statusNote: string;
  readonly restoredFromHash: boolean;
}

interface PiController {
  readonly sendPrompt: (text: string) => void;
  readonly steer: (text: string) => void;
  readonly abort: () => void;
  readonly setModel: (model: string) => void;
  readonly setSkin: (skin: PiSkinId) => void;
  readonly setFont: (font: PiFontId) => void;
  readonly setFontSize: (size: number) => void;
  readonly shareUrl: () => Promise<string>;
  readonly copyDeepLink: (kind: "text" | "block") => Promise<string>;
  readonly jumpToBlock: (blockId: string) => void;
  readonly clear: () => void;
  readonly destroy: () => void;
}

interface CssHighlightEntry {
  readonly size?: number;
}
interface CssHighlightRegistry {
  delete(name: string): boolean;
  set(name: string, highlight: CssHighlightEntry): void;
}
type HighlightConstructor = new (...ranges: Range[]) => CssHighlightEntry;

const SLASH2 = String.fromCharCode(47, 47);
const DEFAULT_MODEL = "@cf/ibm-granite/granite-4.0-h-micro";
const PEER_COLORS = ["#34d399", "#60a5fa", "#e29d63", "#a78bfa"] as const;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

const SKINS: Record<
  PiSkinId,
  {
    readonly dark: boolean;
    readonly bg: string;
    readonly fg: string;
    readonly cursor: string;
    readonly palette: ReadonlyArray<string>;
  }
> = {
  spore: {
    dark: true,
    bg: "#070b08",
    fg: "#e4f2e8",
    cursor: "#4ade80",
    palette: [
      "#0b120d", "#f87171", "#4ade80", "#facc15", "#60a5fa", "#c084fc", "#22d3ee", "#cbd5e1",
      "#526658", "#fca5a5", "#86efac", "#fde047", "#93c5fd", "#d8b4fe", "#67e8f9", "#f8fafc",
    ],
  },
  paper: {
    dark: false,
    bg: "#faf8f4",
    fg: "#1f1b16",
    cursor: "#15803d",
    palette: [
      "#1f1b16", "#b83c24", "#15803d", "#996515", "#2a568f", "#783c6b", "#1e6e70", "#696055",
      "#4f463d", "#cf482e", "#16a34a", "#b2781c", "#3668a8", "#8f4980", "#278487", "#14110d",
    ],
  },
  dusk: {
    dark: true,
    bg: "#121629",
    fg: "#eef1fb",
    cursor: "#e29d63",
    palette: [
      "#121629", "#f28b82", "#81c995", "#f6c177", "#8ab4f8", "#d7aefb", "#78d9ec", "#cbd3e8",
      "#7884a6", "#f6a19a", "#9ad9ab", "#fad196", "#a4c6fa", "#e4c5fc", "#97e4f2", "#ffffff",
    ],
  },
  phosphor: {
    dark: true,
    bg: "#090e12",
    fg: "#dcebf7",
    cursor: "#7cc4ff",
    palette: [
      "#090e12", "#ff7b72", "#7ee787", "#f2cc60", "#79c0ff", "#d2a8ff", "#76e3ea", "#c9d1d9",
      "#6e7681", "#ffa198", "#a5f2ac", "#f8df8c", "#a5d6ff", "#e2c5ff", "#a2eff5", "#f0f6fc",
    ],
  },
};

const FONTS: Record<PiFontId, string> = {
  mono: "'Google Sans Code', 'Obel Mono', ui-monospace, monospace",
  sans: "'Google Sans Flex', -apple-system, sans-serif",
  serif: "Georgia, 'Times New Roman', serif",
};

const controllers = new Map<string, PiController>();

export function getPiController(id: string): PiController | undefined {
  return controllers.get(id);
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function fromBase64Url(encoded: string): Uint8Array {
  const pad = encoded.length % 4 === 0 ? "" : "=".repeat(4 - (encoded.length % 4));
  const bin = atob(encoded.replaceAll("-", "+").replaceAll("_", "/") + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export async function deflateSnapshotToHash(text: string): Promise<string> {
  const cs = new CompressionStream("deflate-raw");
  const writer = cs.writable.getWriter();
  void writer.write(encoder.encode(text));
  void writer.close();
  const buf = await new Response(cs.readable).arrayBuffer();
  return toBase64Url(new Uint8Array(buf));
}

export async function inflateSnapshotFromHash(encoded: string): Promise<string> {
  const bytes = fromBase64Url(encoded);
  const ds = new DecompressionStream("deflate-raw");
  const writer = ds.writable.getWriter();
  void writer.write(new Uint8Array(bytes));
  void writer.close();
  const buf = await new Response(ds.readable).arrayBuffer();
  return decoder.decode(buf);
}

function findTextPos(el: Node, targetOffset: number): { node: Text; offset: number } | null {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let seen = 0;
  let cur = walker.nextNode() as Text | null;
  while (cur) {
    const len = cur.data.length;
    if (seen + len >= targetOffset) {
      return { node: cur, offset: Math.max(0, targetOffset - seen) };
    }
    seen += len;
    cur = walker.nextNode() as Text | null;
  }
  return null;
}

function getLineOffset(lineEl: HTMLElement, node: Node, offset: number): number {
  const walker = document.createTreeWalker(lineEl, NodeFilter.SHOW_TEXT);
  let total = 0;
  let cur = walker.nextNode() as Text | null;
  while (cur) {
    if (cur === node) {return total + offset;}
    total += cur.data.length;
    cur = walker.nextNode() as Text | null;
  }
  return total;
}

function extractTextBlocks(content: unknown): string {
  if (typeof content === "string") {return content;}
  if (!Array.isArray(content)) {return "";}
  const parts: Array<string> = [];
  for (const b of content) {
    if (b && typeof b === "object" && (b as { type?: string }).type === "text") {
      const t = (b as { text?: unknown }).text;
      if (typeof t === "string" && t) {parts.push(t);}
    }
  }
  return parts.join("\n");
}

const mdTheme: MarkdownTheme = {
  heading: (s) => `\u001b[1;36m${s}\u001b[0m`,
  link: (s) => `\u001b[4;34m${s}\u001b[0m`,
  linkUrl: (s) => `\u001b[90m${s}\u001b[0m`,
  code: (s) => `\u001b[33m${s}\u001b[0m`,
  codeBlock: (s) => `\u001b[32m${s}\u001b[0m`,
  codeBlockBorder: (s) => `\u001b[90m${s}\u001b[0m`,
  quote: (s) => `\u001b[3;90m${s}\u001b[0m`,
  quoteBorder: (s) => `\u001b[90m${s}\u001b[0m`,
  hr: (s) => `\u001b[90m${s}\u001b[0m`,
  listBullet: (s) => `\u001b[36m${s}\u001b[0m`,
  bold: (s) => `\u001b[1m${s}\u001b[0m`,
  italic: (s) => `\u001b[3m${s}\u001b[0m`,
  strikethrough: (s) => `\u001b[9m${s}\u001b[0m`,
  underline: (s) => `\u001b[4m${s}\u001b[0m`,
};

export function attachPiTerminal(
  host: HTMLElement,
  opts: {
    readonly id: string;
    readonly box: string;
    readonly room: string;
    readonly initialSkin: PiSkinId;
    readonly initialFont: PiFontId;
    readonly initialFontSize: number;
    readonly onSnapshot: (snap: PiUiSnapshot) => void;
    readonly onForkRequest?: (turnIndex: number) => void;
  }
): () => void {
  let destroyed = false;
  let term: Terminal | null = null;
  let ctTerm: CloudtermTerminal | null = null;
  let tui: TuiMainScreen | null = null;
  let editor: Editor | null = null;
  let chatContainer: Container | null = null;
  let statusSlot: Container | null = null;
  let activeLoader: Loader | null = null;
  let activeMd: Markdown | null = null;
  let activeStreamText = "";
  let observer: ResizeObserver | null = null;
  let ws: WebSocket | null = null;
  let reconnectTimer: number | null = null;
  let statusTimer: number | null = null;

  const peerId = crypto.randomUUID().slice(0, 6);
  const peerSlot = Number.parseInt(peerId.slice(0, 2), 16) % PEER_COLORS.length;
  const peerColor = PEER_COLORS[peerSlot] || PEER_COLORS[0];
  const peerLabel = `peer-${peerId.slice(0, 3)}`;

  let connected = false;
  let busy = false;
  let model = DEFAULT_MODEL;
  let skin: PiSkinId = opts.initialSkin;
  let font: PiFontId = opts.initialFont;
  let fontSize = opts.initialFontSize;
  let statusNote = "";
  let restoredFromHash = false;
  let turns: ReadonlyArray<PiTurnCheckpoint> = [];
  let historyReplayed = false;
  let selection: PiSelectionState = { open: false, text: "", blockId: null, left: 0, top: 0 };
  const remotePeers = new Map<string, PiPeerInfo>();
  let peerTags: ReadonlyArray<PiPeerTagRect> = [];

  const bc = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(`spore-pi:${opts.box}:${opts.room}`) : null;

  const ansi = {
    dim: (s: string) => `\u001b[90m${s}\u001b[0m`,
    bold: (s: string) => `\u001b[1m${s}\u001b[0m`,
    cyan: (s: string) => `\u001b[36m${s}\u001b[0m`,
    green: (s: string) => `\u001b[32m${s}\u001b[0m`,
    yellow: (s: string) => `\u001b[33m${s}\u001b[0m`,
    blue: (s: string) => `\u001b[34m${s}\u001b[0m`,
    magenta: (s: string) => `\u001b[35m${s}\u001b[0m`,
    red: (s: string) => `\u001b[31m${s}\u001b[0m`,
    accent: (s: string) => (SKINS[skin].dark ? `\u001b[38;2;74;222;128m${s}\u001b[0m` : `\u001b[38;2;21;128;61m${s}\u001b[0m`),
    border: (s: string) => (SKINS[skin].dark ? `\u001b[38;2;52;92;64m${s}\u001b[0m` : `\u001b[38;2;160;174;162m${s}\u001b[0m`),
    userBg: (s: string) => (SKINS[skin].dark ? `\u001b[48;2;16;30;20m${s}\u001b[49m` : `\u001b[48;2;234;244;236m${s}\u001b[49m`),
    toolBg: (s: string) => (SKINS[skin].dark ? `\u001b[48;2;14;26;32m${s}\u001b[49m` : `\u001b[48;2;232;242;246m${s}\u001b[49m`),
    errBg: (s: string) => (SKINS[skin].dark ? `\u001b[48;2;48;20;24m${s}\u001b[49m` : `\u001b[48;2;252;236;236m${s}\u001b[49m`),
  };

  const editorTheme: EditorTheme = {
    borderColor: (s) => ansi.border(s),
    selectList: {
      selectedPrefix: (s) => ansi.accent(s),
      selectedText: (s) => `\u001b[1m${ansi.accent(s)}`,
      description: (s) => ansi.dim(s),
      scrollInfo: (s) => ansi.dim(s),
      noMatch: (s) => ansi.dim(s),
    },
  };

  const emitSnapshot = () => {
    if (destroyed) {return;}
    opts.onSnapshot({
      connected,
      busy,
      model,
      peerId,
      peerLabel,
      peerColor,
      peerCount: 1 + remotePeers.size,
      peers: [...remotePeers.values()],
      peerTags,
      turns,
      selection,
      statusNote,
      restoredFromHash,
    });
  };

  const flashStatus = (msg: string) => {
    statusNote = msg;
    emitSnapshot();
    if (statusTimer !== null) {window.clearTimeout(statusTimer);}
    statusTimer = window.setTimeout(() => {
      if (statusNote === msg) {
        statusNote = "";
        emitSnapshot();
      }
    }, 3800);
  };

  const addUserCard = (author: string, text: string) => {
    if (!chatContainer) {return;}
    const card = new Box(1, 0, (s) => ansi.userBg(s));
    const prefix = author === "you" ? "" : `${ansi.magenta(author)} ${ansi.dim("›")} `;
    card.addChild(new TuiText(`\u001b]133;A\u0007${prefix}${text}\u001b]133;B\u0007`, 0, 0));
    chatContainer.addChild(card);
    chatContainer.addChild(new Spacer(1));
    tui?.requestRender();
  };

  const addToolCard = (name: string, argsText: string, result: string, isError = false) => {
    if (!chatContainer) {return;}
    const card = new Box(1, 0, (s) => (isError ? ansi.errBg(s) : ansi.toolBg(s)));
    const head = `${ansi.bold(ansi.cyan(name))}${argsText ? ` ${ansi.dim(argsText.slice(0, 120))}` : ""}`;
    const body = isError ? ansi.red(result.slice(0, 320)) : ansi.dim(result.slice(0, 320));
    card.addChild(new TuiText(`${head}${body ? `\n${body}` : ""}`, 0, 0));
    chatContainer.addChild(card);
    chatContainer.addChild(new Spacer(1));
    tui?.requestRender();
  };

  const startLoader = (message = "Working...") => {
    if (!tui || !statusSlot) {return;}
    if (activeLoader) {
      activeLoader.setMessage(message);
      tui.requestRender();
      return;
    }
    const loader = new Loader(tui, (s) => ansi.accent(s), (s) => ansi.dim(s), message);
    activeLoader = loader;
    statusSlot.clear();
    statusSlot.addChild(loader);
    statusSlot.addChild(new Spacer(1));
    loader.start();
    tui.requestRender();
  };

  const stopLoader = () => {
    if (activeLoader) {
      activeLoader.stop();
      activeLoader = null;
    }
    statusSlot?.clear();
    tui?.requestRender();
  };

  const applyTheme = () => {
    if (!term) {return;}
    const s = SKINS[skin];
    term.setTheme({
      background: s.bg,
      foreground: s.fg,
      cursor: s.cursor,
      fontFamily: FONTS[font],
      fontSize,
      lineHeight: 1.42,
      palette: s.palette,
    });
    term.fit();
    ctTerm?.notifyResize();
    tui?.requestRender(true);
  };

  const broadcastPresence = (payload: Record<string, unknown>) => {
    if (bc) {
      try {
        bc.postMessage(payload);
      } catch {}
    }
    if (ws && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify(payload));
      } catch {}
    }
  };

  const renderPeerHighlights = () => {
    const cssHl = (CSS as unknown as { highlights?: CssHighlightRegistry }).highlights;
    const HighlightCtor = (window as unknown as { Highlight?: HighlightConstructor }).Highlight;
    if (cssHl) {
      for (let s = 0; s < PEER_COLORS.length; s++) {
        cssHl.delete(`pi-peer-${s}`);
      }
    }
    const nextTags: Array<PiPeerTagRect> = [];
    const lines = host.querySelectorAll<HTMLDivElement>(".cloudterm-line");
    for (const [, p] of remotePeers) {
      if (p.lineIdx === undefined || p.startOff === undefined || p.endOff === undefined) {continue;}
      const lineEl = lines[p.lineIdx];
      if (!lineEl) {continue;}
      const a = findTextPos(lineEl, Math.min(p.startOff, p.endOff));
      const b = findTextPos(lineEl, Math.max(p.startOff, p.endOff));
      if (!a || !b) {continue;}
      const range = document.createRange();
      try {
        range.setStart(a.node, a.offset);
        range.setEnd(b.node, b.offset);
      } catch {
        continue;
      }
      if (cssHl && HighlightCtor) {
        cssHl.set(`pi-peer-${p.slot}`, new HighlightCtor(range));
      }
      const rect = range.getBoundingClientRect();
      if (rect.width > 0 || rect.height > 0) {
        nextTags.push({
          peerId: p.peerId,
          label: p.label,
          color: p.color,
          left: Math.max(8, Math.round(rect.left)),
          top: Math.max(24, Math.round(rect.top - 22)),
        });
      }
    }
    peerTags = nextTags;
    emitSnapshot();
  };

  const jumpToBlock = (blockId: string) => {
    const clean = String(blockId || "").replace(/^block-/, "");
    const rows = host.querySelectorAll<HTMLDivElement>(`.cloudterm-line[data-block-id="${CSS.escape(clean)}"]`);
    if (rows.length === 0) {return;}
    rows[0].scrollIntoView({ block: "center", behavior: "smooth" });
    for (const r of rows) {r.classList.add("pi-block-flash");}
    window.setTimeout(() => {
      for (const r of rows) {r.classList.remove("pi-block-flash");}
    }, 2400);
  };

  const shareUrl = async (): Promise<string> => {
    if (!term) {return location.href;}
    const snap = term.serialize();
    const encoded = await deflateSnapshotToHash(snap);
    const target = new URL(location.href);
    target.hash = `s=${encoded}`;
    window.history.replaceState(null, "", target.toString());
    try {
      await navigator.clipboard.writeText(target.toString());
    } catch {}
    flashStatus(`C23 snapshot URL copied (${encoded.length} chars)`);
    return target.toString();
  };

  const copyDeepLink = async (kind: "text" | "block"): Promise<string> => {
    const target = new URL(location.href);
    if (kind === "block" && selection.blockId) {
      target.hash = `block-${selection.blockId}`;
    } else {
      target.hash = `:~:text=${encodeURIComponent(selection.text.slice(0, 120))}`;
    }
    try {
      await navigator.clipboard.writeText(target.toString());
    } catch {}
    flashStatus(kind === "block" ? `Copied #block-${selection.blockId}` : "Copied #:~:text= link");
    return target.toString();
  };

  const handleAgentEvents = (events: ReadonlyArray<Record<string, unknown>>) => {
    for (const ev of events) {
      const type = String(ev?.type || "");
      if (type === "message_update") {
        const ae = ev.assistantMessageEvent as Record<string, unknown> | undefined;
        if (ae?.type === "text_delta" && typeof ae.delta === "string") {
          activeStreamText += ae.delta;
          if (!activeMd && chatContainer) {
            activeMd = new Markdown(activeStreamText, 1, 0, mdTheme);
            chatContainer.addChild(activeMd);
            chatContainer.addChild(new Spacer(1));
          } else if (activeMd) {
            activeMd.setText(activeStreamText);
          }
          tui?.requestRender();
        }
      } else if (type === "tool_execution_start") {
        const name = String(ev.toolName || "tool");
        startLoader(`Running ${name}...`);
      } else if (type === "tool_execution_end") {
        const name = String(ev.toolName || "tool");
        const isErr = Boolean(ev.isError);
        const rawText = extractTextBlocks((ev.result as { content?: unknown } | undefined)?.content);
        addToolCard(name, "", rawText.trim(), isErr);
        activeMd = null;
        activeStreamText = "";
        startLoader("Working...");
      }
    }
  };

  const handleServerMsg = (msg: Record<string, unknown>) => {
    const type = String(msg?.type || "");
    if (type === "history") {
      if (typeof msg.model === "string") {model = msg.model;}
      if (Array.isArray(msg.turns)) {turns = msg.turns as ReadonlyArray<PiTurnCheckpoint>;}
      if (!historyReplayed && !restoredFromHash && Array.isArray(msg.entries) && msg.entries.length > 0 && chatContainer) {
        historyReplayed = true;
        const ordered = [...msg.entries].reverse() as Array<{ model?: Array<{ role?: string; content?: unknown }> }>;
        for (const entry of ordered) {
          for (const m of entry.model || []) {
            const text = extractTextBlocks(m.content).trim();
            if (!text) {continue;}
            if (m.role === "user") {
              addUserCard("you", text);
            } else if (m.role === "assistant") {
              chatContainer.addChild(new Markdown(text, 1, 0, mdTheme));
              chatContainer.addChild(new Spacer(1));
            }
          }
        }
        tui?.requestRender(true);
      }
      emitSnapshot();
      return;
    }
    if (type === "agent" && Array.isArray(msg.events)) {
      handleAgentEvents(msg.events as ReadonlyArray<Record<string, unknown>>);
      return;
    }
    if (type === "turn_user" && msg.peerId !== peerId && typeof msg.text === "string") {
      addUserCard(String(msg.label || "peer"), msg.text);
      return;
    }
    if (type === "turn_checkpoint" && msg.checkpoint) {
      const cp = msg.checkpoint as PiTurnCheckpoint;
      turns = [...turns.filter((t) => t.turnIndex !== cp.turnIndex), cp];
      tui?.requestRender();
      emitSnapshot();
      return;
    }
    if (type === "turn_done") {
      stopLoader();
      busy = false;
      activeMd = null;
      activeStreamText = "";
      if (typeof msg.error === "string" && msg.error) {
        addToolCard("error", "", msg.error, true);
      }
      tui?.requestRender();
      emitSnapshot();
      return;
    }
    if (type === "model" && typeof msg.model === "string") {
      model = msg.model;
      flashStatus(`Model: ${model}`);
      tui?.requestRender();
      return;
    }
    if (type === "peers" && Array.isArray(msg.peers)) {
      const nextIds = new Set<string>();
      for (const raw of msg.peers as Array<PiPeerInfo>) {
        if (!raw.peerId || raw.peerId === peerId) {continue;}
        nextIds.add(raw.peerId);
        const existing = remotePeers.get(raw.peerId);
        remotePeers.set(raw.peerId, {
          peerId: raw.peerId,
          label: raw.label || raw.peerId,
          color: raw.color || PEER_COLORS[0],
          slot: typeof raw.slot === "number" ? raw.slot : Number.parseInt(raw.peerId.slice(0, 2), 16) % PEER_COLORS.length,
          lineIdx: existing?.lineIdx,
          startOff: existing?.startOff,
          endOff: existing?.endOff,
        });
      }
      for (const id of [...remotePeers.keys()]) {
        if (!nextIds.has(id)) {remotePeers.delete(id);}
      }
      renderPeerHighlights();
      return;
    }
    if (type === "presence" && typeof msg.peerId === "string" && msg.peerId !== peerId) {
      remotePeers.set(msg.peerId, {
        peerId: msg.peerId,
        label: String(msg.label || msg.peerId),
        color: String(msg.color || PEER_COLORS[0]),
        slot: typeof msg.slot === "number" ? msg.slot : 0,
        lineIdx: typeof msg.lineIdx === "number" ? msg.lineIdx : undefined,
        startOff: typeof msg.startOff === "number" ? msg.startOff : undefined,
        endOff: typeof msg.endOff === "number" ? msg.endOff : undefined,
      });
      renderPeerHighlights();
      return;
    }
    if (type === "leave" && typeof msg.peerId === "string") {
      remotePeers.delete(msg.peerId);
      renderPeerHighlights();
      return;
    }
    if (type === "error" && typeof msg.message === "string") {
      stopLoader();
      busy = false;
      activeMd = null;
      activeStreamText = "";
      addToolCard("error", "", msg.message, true);
      emitSnapshot();
    }
  };

  if (bc) {
    bc.onmessage = (ev) => {
      if (ev.data && typeof ev.data === "object") {
        handleServerMsg(ev.data as Record<string, unknown>);
      }
    };
  }

  const submitPrompt = (rawText: string) => {
    const trimmed = String(rawText || "").trim();
    if (!trimmed) {return;}
    editor?.addToHistory(trimmed);

    if (trimmed === "/help") {
      if (chatContainer) {
        chatContainer.addChild(
          new Markdown(
            "**Commands:** `/share` (C23 `#s=` snapshot) · `/fork` (fork universe into sibling DO) · `/font mono|sans|serif` · `/skin spore|paper|dusk|phosphor` · `/clear`\n\n" +
              "**Keys:** `Shift+Enter` newline · `Tab` / `/` autocomplete · `Esc` or `Ctrl+C` abort.",
            1,
            0,
            mdTheme
          )
        );
        chatContainer.addChild(new Spacer(1));
        tui?.requestRender();
      }
      return;
    }
    if (trimmed === "/share") {
      void shareUrl().then((shared) => {
        if (chatContainer) {
          chatContainer.addChild(new TuiText(`${ansi.green("Shared URL copied:")} ${ansi.dim(`${shared.slice(0, 82)}…`)}`, 1, 0));
          chatContainer.addChild(new Spacer(1));
          tui?.requestRender();
        }
      });
      return;
    }
    if (trimmed === "/fork") {
      const latestTurn = turns.at(-1)?.turnIndex ?? 0;
      opts.onForkRequest?.(latestTurn);
      return;
    }
    if (trimmed.startsWith("/font ")) {
      const f = trimmed.slice(6).trim() as PiFontId;
      if (f in FONTS) {
        font = f;
        applyTheme();
        emitSnapshot();
      }
      return;
    }
    if (trimmed.startsWith("/skin ")) {
      const s = trimmed.slice(6).trim() as PiSkinId;
      if (s in SKINS) {
        skin = s;
        applyTheme();
        emitSnapshot();
      }
      return;
    }
    if (trimmed === "/clear") {
      chatContainer?.clear();
      tui?.requestRender(true);
      return;
    }

    if (busy) {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "steer", content: trimmed }));
        addUserCard("steer", trimmed);
        flashStatus("Steered active turn");
      }
      return;
    }

    busy = true;
    activeMd = null;
    activeStreamText = "";
    addUserCard("you", trimmed);
    startLoader("Working...");
    emitSnapshot();

    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: "input", content: trimmed, model }));
      return;
    }

    void fetch(`/api/boxes/${encodeURIComponent(opts.box)}/pi/turn`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ prompt: trimmed, model }),
    })
      .then((res) => res.json())
      .then((data: Record<string, unknown>) => {
        stopLoader();
        busy = false;
        if (data?.ok) {
          const answer = String(data.answer || "");
          if (answer && chatContainer) {
            chatContainer.addChild(new Markdown(answer, 1, 0, mdTheme));
            chatContainer.addChild(new Spacer(1));
          }
        } else {
          addToolCard("error", "", String(data?.error || "Turn failed"), true);
        }
        tui?.requestRender();
        emitSnapshot();
      })
      .catch((err) => {
        stopLoader();
        busy = false;
        addToolCard("error", "", String(err), true);
        emitSnapshot();
      });
  };

  const onSelectionChange = () => {
    if (destroyed) {return;}
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) {
      if (selection.open) {
        selection = { open: false, text: "", blockId: null, left: 0, top: 0 };
        emitSnapshot();
      }
      broadcastPresence({ type: "presence", peerId, label: peerLabel, color: peerColor, slot: peerSlot });
      return;
    }
    const range = sel.getRangeAt(0);
    if (!host.contains(range.commonAncestorContainer)) {
      if (selection.open) {
        selection = { open: false, text: "", blockId: null, left: 0, top: 0 };
        emitSnapshot();
      }
      return;
    }
    const text = sel.toString().trim();
    if (!text) {return;}
    const startNode =
      range.startContainer.nodeType === 3
        ? range.startContainer.parentElement
        : (range.startContainer as HTMLElement);
    const lineEl = startNode?.closest<HTMLDivElement>(".cloudterm-line") ?? null;
    const rect = range.getBoundingClientRect();
    selection = {
      open: true,
      text: text.slice(0, 160),
      blockId: lineEl?.dataset.blockId ?? null,
      left: Math.max(12, Math.min(window.innerWidth - 300, Math.round(rect.left))),
      top: Math.max(12, Math.round(rect.top - 44)),
    };
    emitSnapshot();

    if (lineEl) {
      const lines = [...host.querySelectorAll<HTMLDivElement>(".cloudterm-line")];
      const lineIdx = lines.indexOf(lineEl);
      if (lineIdx >= 0) {
        const startOff = getLineOffset(lineEl, range.startContainer, range.startOffset);
        const endOff = lineEl.contains(range.endContainer)
          ? getLineOffset(lineEl, range.endContainer, range.endOffset)
          : (lineEl.textContent?.length ?? startOff);
        broadcastPresence({
          type: "presence",
          peerId,
          label: peerLabel,
          color: peerColor,
          slot: peerSlot,
          lineIdx,
          startOff,
          endOff,
        });
      }
    }
  };

  const connectWs = () => {
    if (destroyed || typeof WebSocket === "undefined") {return;}
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    const qs = new URLSearchParams({
      box: opts.box,
      room: opts.room,
      peer: peerId,
      label: peerLabel,
      color: peerColor,
    });
    const sock = new WebSocket(`${proto}${SLASH2}${location.host}/ws/pi?${qs.toString()}`);
    ws = sock;
    sock.onopen = () => {
      if (destroyed || ws !== sock) {return;}
      connected = true;
      broadcastPresence({ type: "presence", peerId, label: peerLabel, color: peerColor, slot: peerSlot });
      emitSnapshot();
    };
    sock.onmessage = (ev) => {
      if (destroyed || ws !== sock) {return;}
      try {
        handleServerMsg(JSON.parse(String(ev.data)) as Record<string, unknown>);
      } catch {}
    };
    sock.onclose = () => {
      if (destroyed || ws !== sock) {return;}
      connected = false;
      emitSnapshot();
      reconnectTimer = window.setTimeout(connectWs, 2500);
    };
  };

  const onBeforeUnload = () => {
    broadcastPresence({ type: "leave", peerId });
  };

  document.addEventListener("selectionchange", onSelectionChange);
  window.addEventListener("beforeunload", onBeforeUnload);

  const controller: PiController = {
    sendPrompt: (text) => submitPrompt(text),
    steer: (text) => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "steer", content: text }));
        flashStatus("Steered running turn");
      }
    },
    abort: () => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "abort" }));
      }
      stopLoader();
      busy = false;
      activeMd = null;
      activeStreamText = "";
      emitSnapshot();
    },
    setModel: (nextModel) => {
      model = nextModel;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "model", model: nextModel }));
      }
      tui?.requestRender();
      emitSnapshot();
    },
    setSkin: (nextSkin) => {
      skin = nextSkin;
      applyTheme();
      emitSnapshot();
    },
    setFont: (nextFont) => {
      font = nextFont;
      applyTheme();
      emitSnapshot();
    },
    setFontSize: (nextSize) => {
      fontSize = Math.max(10, Math.min(22, nextSize));
      applyTheme();
      emitSnapshot();
    },
    shareUrl,
    copyDeepLink,
    jumpToBlock,
    clear: () => {
      chatContainer?.clear();
      tui?.requestRender(true);
    },
    destroy: () => {
      destroyed = true;
      controllers.delete(opts.id);
      if (reconnectTimer !== null) {window.clearTimeout(reconnectTimer);}
      if (statusTimer !== null) {window.clearTimeout(statusTimer);}
      document.removeEventListener("selectionchange", onSelectionChange);
      window.removeEventListener("beforeunload", onBeforeUnload);
      broadcastPresence({ type: "leave", peerId });
      stopLoader();
      try {
        tui?.stop();
      } catch {}
      try {
        bc?.close();
      } catch {}
      try {
        ws?.close();
      } catch {}
      observer?.disconnect();
      term?.destroy();
    },
  };

  controllers.set(opts.id, controller);

  void mount(host, {
    theme: {
      fontFamily: FONTS[font],
      fontSize,
      lineHeight: 1.42,
      background: SKINS[skin].bg,
      foreground: SKINS[skin].fg,
      cursor: SKINS[skin].cursor,
      palette: SKINS[skin].palette,
    },
    onData: (bytes) => {
      const s = decoder.decode(bytes);
      if ((s === "\u0003" || s === "\u001b[99;5u" || s === "\u001b") && busy) {
        controller.abort();
        if (chatContainer) {
          chatContainer.addChild(new TuiText(ansi.yellow("Interrupted (Esc / Ctrl+C)"), 1, 0));
          chatContainer.addChild(new Spacer(1));
          tui?.requestRender();
        }
        return;
      }
      ctTerm?.feedInput(s);
    },
    onResize: () => {
      ctTerm?.notifyResize();
    },
  }).then(async (mounted) => {
    if (destroyed) {
      mounted.destroy();
      return;
    }
    term = mounted;
    ctTerm = new CloudtermTerminal(mounted);
    tui = new TuiMainScreen(ctTerm, true);

    const headerBox = new Container();
    headerBox.addChild(
      new TuiText(
        `${ansi.bold(ansi.accent("pi"))} ${ansi.dim("v1.8.0")} ${ansi.dim("· literal @earendil-works/pi-tui inside cloudterm (0 <canvas>, Linux 7.3 DO)")}\n` +
          `${ansi.dim("escape")} ${ansi.dim("to interrupt")} · ${ansi.dim("shift+enter")} ${ansi.dim("newline")} · ${ansi.dim("/")} ${ansi.dim("commands")} · ${ansi.dim("select text → deep link")}\n\n` +
          `${ansi.dim("[Tools]")} ${ansi.cyan("read")} ${ansi.dim("·")} ${ansi.cyan("write")} ${ansi.dim("·")} ${ansi.cyan("edit")} ${ansi.dim("·")} ${ansi.cyan("bash")} ${ansi.dim("(Warden + DO SQLite)")}\n` +
          `${ansi.dim("[Web]")}   ${ansi.blue("C23")} ${ansi.dim("#s= URL snapshot")} · ${ansi.blue("C24")} ${ansi.dim("#:~:text= deep link")} · ${ansi.blue("C25")} ${ansi.dim("CSS.highlights presence")}`,
        1,
        0
      )
    );

    chatContainer = new Container();
    statusSlot = new Container();

    const slashCommands: Array<SlashCommand> = [
      { name: "share", description: "C23: compress full session into location.hash (#s=)" },
      { name: "fork", description: "Forkable universe: clone workspace + turn into sibling DO" },
      { name: "font", description: "Switch typography live (mono | sans | serif)", argumentHint: "mono|sans|serif" },
      { name: "skin", description: "Switch skin live (spore | paper | dusk | phosphor)", argumentHint: "spore|paper|dusk|phosphor" },
      { name: "clear", description: "Clear terminal transcript" },
      { name: "help", description: "Show keyboard shortcuts & web features" },
    ];

    editor = new Editor(tui, editorTheme, { paddingX: 1, autocompleteMaxVisible: 6 });
    editor.setAutocompleteProvider(new CombinedAutocompleteProvider(slashCommands, "/"));
    editor.onSubmit = (text: string) => {
      submitPrompt(text);
    };

    const footer: Component = {
      invalidate() {},
      render(width: number): Array<string> {
        const latestStep = turns.at(-1)?.workspaceStep ?? 0;
        const topLeft = ansi.dim(`/workspace (${opts.box}) • pi · room:${opts.room}`);
        const leftStats = ansi.dim(`turns:${turns.length}  step:#${latestStep}  ($0.017/1M)`);
        const rightModel = ansi.dim(model);
        const gap = Math.max(1, width - visibleWidth(leftStats) - visibleWidth(rightModel));
        return [topLeft, `${leftStats}${" ".repeat(gap)}${rightModel}`];
      },
    };

    tui.addChild(headerBox);
    tui.addChild(new Spacer(1));
    tui.addChild(chatContainer);
    tui.addChild(statusSlot);
    tui.addChild(editor);
    tui.addChild(footer);
    tui.setFocus(editor);

    observer = new ResizeObserver(() => {
      if (!destroyed) {
        term?.fit();
        ctTerm?.notifyResize();
      }
    });
    observer.observe(host);

    const hash = location.hash || "";
    if (hash.startsWith("#s=")) {
      try {
        const encoded = hash.slice(3).split("&")[0];
        const snap = await inflateSnapshotFromHash(encoded);
        term.restore(snap);
        restoredFromHash = true;
        flashStatus("Restored C23 snapshot from URL #s=");
        term.focus();
        emitSnapshot();
        connectWs();
        return;
      } catch {
        flashStatus("Invalid #s= snapshot — started fresh pi-tui");
      }
    }

    tui.start();
    tui.requestRender(true);
    if (hash.startsWith("#block-")) {
      window.setTimeout(() => jumpToBlock(hash.slice("#block-".length)), 250);
    }
    term.focus();
    emitSnapshot();
    connectWs();
  });

  return () => controller.destroy();
}
