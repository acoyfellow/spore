export interface CosmNode {
  type: "col" | "row" | "win" | "h" | "t" | "m" | "tgl" | "btn";
  id?: string;
  title?: string;
  size?: string;
  text?: string;
  label?: string;
  value?: string;
  on?: boolean;
  variant?: "primary" | "danger" | "secondary" | "ghost";
  children?: CosmNode[];
}

export interface CosmAst {
  v: 1;
  root: CosmNode;
}

export const MAX_COSM_CARD_BYTES = 220;

export function parseCOSM(s: string): CosmAst {
  let ln = 1;
  const F = (m: string): never => {
    throw SyntaxError("L" + ln + ":" + m);
  };
  if (typeof s !== "string") {
    F("ty");
  }
  const K = "col row win h t m tgl btn".split(" ");
  const VK = "primary danger secondary ghost".split(" ");
  const C = new Set(K.slice(0, 3));
  const q: Array<[CosmNode, number, number]> = [];
  let i = 0;
  const n = s.length;
  let rt: CosmNode | 0 = 0;
  const sk = () => q[q.length - 1];
  const ws = (c: string) => c === " " || c === "\t";
  const nl = (c: string) => c === "\r" || c === "\n";
  const skw = () => {
    while (ws(s[i])) {
      i++;
    }
  };
  const sknl = () => {
    i += s[i] + s[i + 1] === "\r\n" ? 2 : 1;
    ln++;
  };
  const u = (a: [string, number]) => (a[1] ? "" : a[0]);
  while (i < n) {
    const ib = q.length && sk()[2];
    let ind = 0;
    let t0 = "";
    if ((!i || s[i - 1] === "\n") && !ib) {
      while (ws(s[i])) {
        t0 = t0 || s[i];
        if (s[i] !== t0) {
          F("tb");
        }
        ind++;
        i++;
      }
    } else {
      skw();
    }
    if (i >= n) {
      break;
    }
    if (nl(s[i])) {
      sknl();
      continue;
    }
    if (s[i] === "]") {
      if (!ib) {
        F("]");
      }
      i++;
      q.pop();
      skw();
      if (s[i] === ";") {
        i++;
      }
      continue;
    }
    if (s[i] === ";") {
      F(";");
    }
    const tk: Array<[string, number]> = [];
    let op = 0;
    while (i < n) {
      const c = s[i];
      if (nl(c) || c === ";" || c === "]") {
        break;
      }
      if (ws(c)) {
        i++;
        continue;
      }
      if (c === "[") {
        op = 1;
        i++;
        break;
      }
      if (c === '"') {
        i++;
        let v = "";
        while (i < n && s[i] !== '"') {
          if (nl(s[i])) {
            F("s");
          }
          if (s[i] === "\\") {
            i++;
            const e = s[i];
            v += e === "n" ? "\n" : e === "t" ? "\t" : e === '"' || e === "\\" ? e : F("e");
          } else {
            v += s[i];
          }
          i++;
        }
        if (s[i] !== '"') {
          F("s");
        }
        i++;
        tk.push([v, 1]);
      } else {
        let v = "";
        while (s[i] && !' \t\r\n[];"'.includes(s[i])) {
          v += s[i++];
        }
        tk.push([v, 0]);
      }
    }
    if (op) {
      skw();
    }
    if (!tk.length) {
      F("em");
    }
    if (tk[0][1]) {
      F("op");
    }
    const k = tk[0][0];
    const ty = K.find((v, j) => v === k || "crwhtmgb"[j] === k) as CosmNode["type"] | undefined;
    if (!ty) {
      F(k);
    }
    const ic = C.has(ty as string);
    if (op && !ic) {
      F("l[");
    }
    let p = 1;
    const nd: CosmNode = { type: ty as CosmNode["type"] };
    if (ic) {
      nd.children = [];
    }
    if (p < tk.length && u(tk[p])[0] === "#") {
      if (!/^#[A-Za-z_][A-Za-z0-9_-]*$/.test(tk[p][0])) {
        F("id");
      }
      nd.id = tk[p++][0].slice(1);
    }
    const r = tk.slice(p);
    if (ty === "col" || ty === "row") {
      if (r.length) {
        F("ar");
      }
    } else if (ty === "win") {
      if (r.length < 1 || r.length > 2) {
        F("wn");
      }
      nd.title = r[0][0];
      if (r[1]) {
        if (!/^\d+x\d+$/.test(u(r[1]))) {
          F("sz");
        }
        nd.size = r[1][0];
      }
    } else if (ty === "h" || ty === "t") {
      if (r.length - 1) {
        F("ar");
      }
      nd.text = r[0][0];
    } else if (ty === "m") {
      if (r.length - 2) {
        F("ar");
      }
      nd.label = r[0][0];
      nd.value = r[1][0];
    } else if (ty === "tgl") {
      if (!nd.id || r.length - 2) {
        F("tg");
      }
      nd.label = r[0][0];
      const st = u(r[1]);
      if (st === "on" || st === "1") {
        nd.on = true;
      } else if (st === "off" || st === "0") {
        nd.on = false;
      } else {
        F("st");
      }
    } else {
      if (!nd.id || r.length < 1 || r.length > 2) {
        F("bt");
      }
      nd.label = r[0][0];
      if (r[1]) {
        const x = u(r[1]);
        const vr = VK.find((v) => v === x || v[0] === x) as CosmNode["variant"] | undefined;
        if (!vr) {
          F("vr");
        }
        nd.variant = vr;
      }
    }
    if (!ib) {
      while (q.length && !sk()[2] && ind <= sk()[1]) {
        q.pop();
      }
      if (q.length && !sk()[2] && ind > sk()[1] && !C.has(sk()[0].type)) {
        F("lf");
      }
    }
    if (!q.length) {
      if (rt) {
        F("rt");
      }
      rt = nd;
    } else {
      const pr = sk()[0];
      if (!C.has(pr.type)) {
        F("lf");
      }
      pr.children?.push(nd);
    }
    if (!ib || op) {
      q.push([nd, ind, op]);
    }
    if (s[i] === ";") {
      if (!ib && !op) {
        F(";");
      }
      i++;
    } else if (nl(s[i])) {
      sknl();
    }
  }
  for (const f of q) {
    if (f[2]) {
      F("[");
    }
  }
  if (!rt) {
    F("em");
  }
  return { v: 1, root: rt as CosmNode };
}

function sanitizeToken(raw: string, maxLen: number): string {
  const clean = String(raw || "")
    .replace(/[\r\n\t";[\]]+/g, " ")
    .trim()
    .replace(/\s+/g, "-")
    .slice(0, maxLen);
  return clean || "none";
}

export function buildRepoCosm2Wire(opts: {
  visibility: string;
  branch: string;
  headSha?: string;
  lastPush?: string;
  verifyStatus: string;
}): string {
  const vis = sanitizeToken(opts.visibility || "private", 12);
  const br = sanitizeToken(opts.branch || "main", 20);
  const sha = opts.headSha ? sanitizeToken(opts.headSha, 7) : "";
  const headVal = sha ? `${br}@${sha}` : br;
  const pushVal = sanitizeToken(opts.lastPush || "unpushed", 16);
  const proveVal = sanitizeToken(opts.verifyStatus || "none", 16);
  const wire = `r [\n m vis ${vis}\n m head ${headVal}\n m push ${pushVal}\n m prove ${proveVal}\n]`;
  const bytes = new TextEncoder().encode(wire).length;
  if (bytes > MAX_COSM_CARD_BYTES) {
    throw new RangeError(`COSM/2 card exceeds ${MAX_COSM_CARD_BYTES} B (${bytes} B)`);
  }
  parseCOSM(wire);
  return wire;
}

export interface RenderCosm2StatusOptions {
  readonly hasProveReceipt?: boolean;
}

let cosm2PanelSeq = 0;

export function renderCosm2StatusElement(wire: string, opts?: RenderCosm2StatusOptions): HTMLElement {
  const ast = parseCOSM(wire);
  const byteLen = new TextEncoder().encode(wire).length;
  const wrap = document.createElement("div");
  wrap.className = "rounded-lg border border-[var(--sp-hairline)] bg-[var(--sp-recessed)] p-2.5 flex flex-col gap-2 min-w-0";
  wrap.setAttribute("data-cosm2-card", "1");

  const panelId = `cosm2-info-panel-${++cosm2PanelSeq}`;

  const header = document.createElement("div");
  header.className = "flex items-center justify-between gap-2 text-[11px] font-mono text-[var(--sp-text-muted)] min-w-0";

  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className =
    "inline-flex items-center gap-1 px-1.5 py-0.5 -ml-1 rounded border border-transparent hover:border-[var(--sp-hairline)] hover:bg-[var(--sp-surface)] font-semibold text-[var(--sp-text)] cursor-pointer transition-colors focus:outline-none focus:ring-1 focus:ring-[var(--sp-accent)]";
  trigger.title = "~200 B text wire that renders live cards across Spore, chat, and terminal";
  trigger.setAttribute("aria-expanded", "false");
  trigger.setAttribute("aria-controls", panelId);
  trigger.setAttribute("data-cosm2-trigger", "1");

  const tagLabel = document.createElement("span");
  tagLabel.textContent = "COSM/2";
  const tagHint = document.createElement("span");
  tagHint.className = "text-[10px] text-[var(--sp-text-muted)]";
  tagHint.setAttribute("aria-hidden", "true");
  tagHint.textContent = "?";
  trigger.append(tagLabel, tagHint);

  const size = document.createElement("span");
  size.className = "tabular-nums shrink-0";
  size.textContent = `${byteLen} B / ${MAX_COSM_CARD_BYTES} B`;
  header.append(trigger, size);
  wrap.append(header);

  const grid = document.createElement("div");
  grid.className = "grid grid-cols-2 gap-1.5 min-w-0";
  const metrics = (ast.root.children || []).filter((n) => n.type === "m");
  for (const m of metrics) {
    const cell = document.createElement("div");
    cell.className = "rounded border border-[var(--sp-hairline)] bg-[var(--sp-surface)] px-2 py-1 min-w-0";
    const lbl = document.createElement("div");
    lbl.className = "text-[10px] font-mono uppercase tracking-wide text-[var(--sp-text-muted)] truncate";
    lbl.textContent = m.label || "";
    const val = document.createElement("div");
    val.className = "text-[11.5px] font-mono font-medium text-[var(--sp-text)] tabular-nums truncate";
    if (m.label === "prove") {
      if (m.value === "PASS") {
        val.className = "text-[11.5px] font-mono font-semibold text-emerald-500 tabular-nums truncate";
      } else if (m.value === "FAIL" || m.value === "BAD_SIG") {
        val.className = "text-[11.5px] font-mono font-semibold text-rose-500 tabular-nums truncate";
      }
    }
    val.textContent = m.value || "";
    val.title = m.value || "";
    cell.append(lbl, val);
    grid.append(cell);
  }
  wrap.append(grid);

  const panel = document.createElement("div");
  panel.id = panelId;
  panel.hidden = true;
  panel.setAttribute("role", "region");
  panel.setAttribute("aria-label", "What is COSM/2?");
  panel.setAttribute("data-cosm2-panel", "1");
  panel.className =
    "rounded-md border border-[var(--sp-hairline)] bg-[var(--sp-surface)] p-2.5 flex flex-col gap-2 text-xs min-w-0 overflow-hidden";

  const panelTop = document.createElement("div");
  panelTop.className = "flex items-center justify-between gap-2 min-w-0";
  const panelTitle = document.createElement("span");
  panelTitle.className = "font-semibold text-[var(--sp-text)] text-[11.5px]";
  panelTitle.textContent = "What is COSM/2?";
  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className =
    "text-[11px] font-mono text-[var(--sp-text-muted)] hover:text-[var(--sp-text)] px-1 rounded cursor-pointer";
  closeBtn.setAttribute("aria-label", "Close COSM/2 info");
  closeBtn.textContent = "×";
  panelTop.append(panelTitle, closeBtn);

  const desc = document.createElement("p");
  desc.className = "m-0 text-[11.5px] leading-relaxed text-[var(--sp-text-subtle)]";
  desc.textContent =
    "This card is drawn from a ~200-byte COSM/2 wire — no HTML or JS inside the card, and the exact same wire renders in chat, terminal, and browser.";

  const wireBox = document.createElement("div");
  wireBox.className = "rounded border border-[var(--sp-hairline)] bg-[var(--sp-recessed)] p-2 flex flex-col gap-1.5 min-w-0";
  const wireHead = document.createElement("div");
  wireHead.className = "flex items-center justify-between gap-2 text-[10.5px] font-mono text-[var(--sp-text-muted)]";
  const wireMeta = document.createElement("span");
  wireMeta.className = "tabular-nums";
  wireMeta.textContent = `Raw wire (${byteLen} B)`;
  const copyBtn = document.createElement("button");
  copyBtn.type = "button";
  copyBtn.className =
    "px-1.5 py-0.5 rounded border border-[var(--sp-hairline)] bg-[var(--sp-surface)] text-[10.5px] font-mono text-[var(--sp-text)] hover:border-[var(--sp-control-hover)] cursor-pointer shrink-0";
  copyBtn.setAttribute("data-cosm2-copy", "1");
  copyBtn.textContent = "Copy";
  copyBtn.addEventListener("click", () => {
    const clip = globalThis.navigator?.clipboard;
    if (clip && typeof clip.writeText === "function") {
      void clip.writeText(wire).then(
        () => {
          copyBtn.textContent = "Copied ✓";
          globalThis.setTimeout(() => {
            copyBtn.textContent = "Copy";
          }, 1500);
        },
        () => {
          copyBtn.textContent = "Copy failed";
        }
      );
    }
  });
  wireHead.append(wireMeta, copyBtn);

  const wirePre = document.createElement("pre");
  wirePre.className =
    "m-0 text-[11px] font-mono leading-snug text-[var(--sp-text)] whitespace-pre-wrap break-all overflow-x-auto";
  wirePre.setAttribute("data-cosm2-wire", "1");
  wirePre.textContent = wire;
  wireBox.append(wireHead, wirePre);

  const links = document.createElement("div");
  links.className = "flex flex-col gap-1 pt-0.5 text-[11.5px]";
  const linkItems: Array<readonly [string, string]> = [
    ["Try the COSM Lab →", "https://cosmic.customer0.dev/cosm"],
    ["Read the overview →", "https://coey.dev/cosm"],
  ];
  if (opts?.hasProveReceipt) {
    linkItems.push(["How verification works →", "https://prove.customer0.dev"]);
  }
  for (const [label, href] of linkItems) {
    const a = document.createElement("a");
    a.href = href;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.className = "text-[var(--sp-accent)] hover:underline underline-offset-2 font-mono text-[11px] truncate";
    a.textContent = label;
    links.append(a);
  }

  panel.append(panelTop, desc, wireBox, links);
  wrap.append(panel);

  const setOpen = (open: boolean) => {
    panel.hidden = !open;
    trigger.setAttribute("aria-expanded", open ? "true" : "false");
  };
  trigger.addEventListener("click", () => {
    setOpen(Boolean(panel.hidden));
  });
  closeBtn.addEventListener("click", () => {
    setOpen(false);
    trigger.focus();
  });
  wrap.addEventListener("keydown", (ev: KeyboardEvent) => {
    if (ev.key === "Escape" && !panel.hidden) {
      ev.stopPropagation();
      setOpen(false);
      trigger.focus();
    }
  });

  return wrap;
}
