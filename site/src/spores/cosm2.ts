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

export function renderCosm2StatusElement(wire: string): HTMLElement {
  const ast = parseCOSM(wire);
  const byteLen = new TextEncoder().encode(wire).length;
  const wrap = document.createElement("div");
  wrap.className = "rounded-lg border border-[var(--sp-hairline)] bg-[var(--sp-recessed)] p-2.5 flex flex-col gap-2 min-w-0";
  wrap.setAttribute("data-cosm2-card", "1");

  const header = document.createElement("div");
  header.className = "flex items-center justify-between gap-2 text-[11px] font-mono text-[var(--sp-text-muted)] min-w-0";
  const tag = document.createElement("span");
  tag.className = "font-semibold text-[var(--sp-text)]";
  tag.textContent = "COSM/2";
  const size = document.createElement("span");
  size.className = "tabular-nums shrink-0";
  size.textContent = `${byteLen} B / ${MAX_COSM_CARD_BYTES} B`;
  header.append(tag, size);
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
  return wrap;
}
