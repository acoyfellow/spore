class Headers {
  constructor(init) {
    this._map = new Map();
    if (!init) return;
    if (init instanceof Headers) {
      for (const [k, v] of init._map.entries()) this._map.set(k, v);
      return;
    }
    if (Array.isArray(init)) {
      for (const [k, v] of init) this.set(k, v);
      return;
    }
    if (typeof init === "object") {
      for (const [k, v] of Object.entries(init)) this.set(k, v);
    }
  }
  get(name) {
    const v = this._map.get(String(name).toLowerCase());
    return v === undefined ? null : v;
  }
  set(name, value) {
    this._map.set(String(name).toLowerCase(), String(value));
  }
  append(name, value) {
    const key = String(name).toLowerCase();
    const prev = this._map.get(key);
    this._map.set(key, prev ? `${prev}, ${value}` : String(value));
  }
  has(name) {
    return this._map.has(String(name).toLowerCase());
  }
  delete(name) {
    this._map.delete(String(name).toLowerCase());
  }
  entries() {
    return this._map.entries();
  }
  keys() {
    return this._map.keys();
  }
  values() {
    return this._map.values();
  }
  forEach(cb, thisArg) {
    for (const [k, v] of this._map.entries()) cb.call(thisArg, v, k, this);
  }
  [Symbol.iterator]() {
    return this._map.entries();
  }
  toObject() {
    return Object.fromEntries(this._map.entries());
  }
}

class URLSearchParams {
  constructor(init = "") {
    this._pairs = [];
    if (typeof init === "string") {
      const clean = init.startsWith("?") ? init.slice(1) : init;
      if (clean) {
        for (const part of clean.split("&")) {
          const idx = part.indexOf("=");
          const k = idx === -1 ? part : part.slice(0, idx);
          const v = idx === -1 ? "" : part.slice(idx + 1);
          this._pairs.push([decodeURIComponent(k.replace(/\+/g, " ")), decodeURIComponent(v.replace(/\+/g, " "))]);
        }
      }
    } else if (init && typeof init === "object") {
      for (const [k, v] of Object.entries(init)) this._pairs.push([String(k), String(v)]);
    }
  }
  get(name) {
    const hit = this._pairs.find(([k]) => k === name);
    return hit ? hit[1] : null;
  }
  getAll(name) {
    return this._pairs.filter(([k]) => k === name).map(([, v]) => v);
  }
  has(name) {
    return this._pairs.some(([k]) => k === name);
  }
  set(name, value) {
    this._pairs = this._pairs.filter(([k]) => k !== name);
    this._pairs.push([String(name), String(value)]);
  }
  append(name, value) {
    this._pairs.push([String(name), String(value)]);
  }
  delete(name) {
    this._pairs = this._pairs.filter(([k]) => k !== name);
  }
  entries() {
    return this._pairs[Symbol.iterator]();
  }
  [Symbol.iterator]() {
    return this._pairs[Symbol.iterator]();
  }
  toString() {
    return this._pairs.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");
  }
}

class URL {
  constructor(input, base) {
    const raw = base && !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(input)
      ? `${String(base).replace(/\/+$/, "")}/${String(input).replace(/^\/+/, "")}`
      : String(input);
    const m = /^([a-zA-Z][a-zA-Z0-9+.-]*:)\/\/([^/?#]*)([^?#]*)(\?[^#]*)?(#.*)?$/.exec(raw);
    if (!m) throw new TypeError(`Invalid URL: ${raw}`);
    this.protocol = m[1];
    this.host = m[2];
    const colon = this.host.lastIndexOf(":");
    this.hostname = colon === -1 ? this.host : this.host.slice(0, colon);
    this.port = colon === -1 ? "" : this.host.slice(colon + 1);
    this.origin = `${this.protocol}//${this.host}`;
    this.pathname = m[3] || "/";
    this.search = m[4] || "";
    this.hash = m[5] || "";
    this.searchParams = new URLSearchParams(this.search);
    this.href = `${this.origin}${this.pathname}${this.search}${this.hash}`;
  }
  toString() {
    const qs = this.searchParams.toString();
    const s = qs ? `?${qs}` : "";
    return `${this.origin}${this.pathname}${s}${this.hash}`;
  }
}

class Request {
  constructor(input, init = {}) {
    if (input instanceof Request) {
      this.url = input.url;
      this.method = (init.method || input.method || "GET").toUpperCase();
      this.headers = new Headers(init.headers || input.headers);
      this._body = init.body !== undefined ? String(init.body) : input._body;
      return;
    }
    this.url = String(input);
    this.method = (init.method || "GET").toUpperCase();
    this.headers = new Headers(init.headers);
    this._body = init.body !== undefined && init.body !== null ? String(init.body) : "";
  }
  async text() {
    return this._body;
  }
  async json() {
    return JSON.parse(this._body || "null");
  }
  async arrayBuffer() {
    return new TextEncoder().encode(this._body).buffer;
  }
  clone() {
    return new Request(this.url, { method: this.method, headers: this.headers, body: this._body });
  }
}

class Response {
  constructor(body = "", init = {}) {
    this.status = typeof init.status === "number" ? init.status : 200;
    this.statusText = init.statusText || (this.status === 200 ? "OK" : "");
    this.ok = this.status >= 200 && this.status < 300;
    this.headers = new Headers(init.headers);
    if (body === null || body === undefined) {
      this._body = "";
    } else if (body instanceof Uint8Array) {
      this._body = new TextDecoder().decode(body);
    } else if (body instanceof ArrayBuffer) {
      this._body = new TextDecoder().decode(new Uint8Array(body));
    } else {
      this._body = String(body);
    }
  }
  async text() {
    return this._body;
  }
  async json() {
    return JSON.parse(this._body || "null");
  }
  async arrayBuffer() {
    return new TextEncoder().encode(this._body).buffer;
  }
  clone() {
    return new Response(this._body, { status: this.status, statusText: this.statusText, headers: this.headers });
  }
  static json(data, init = {}) {
    const headers = new Headers(init.headers);
    if (!headers.has("content-type")) headers.set("content-type", "application/json; charset=utf-8");
    return new Response(JSON.stringify(data), { ...init, headers });
  }
  static redirect(url, status = 302) {
    return new Response("", { status, headers: { location: String(url) } });
  }
}

class TextEncoder {
  encode(str = "") {
    const s = String(str);
    const out = [];
    for (let i = 0; i < s.length; i++) {
      let c = s.charCodeAt(i);
      if (c < 0x80) {
        out.push(c);
      } else if (c < 0x800) {
        out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      } else {
        out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
      }
    }
    return new Uint8Array(out);
  }
}

class TextDecoder {
  decode(buf) {
    const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf || 0);
    let out = "";
    let i = 0;
    while (i < bytes.length) {
      const b0 = bytes[i++];
      if (b0 < 0x80) {
        out += String.fromCharCode(b0);
      } else if ((b0 & 0xe0) === 0xc0) {
        const b1 = bytes[i++] & 0x3f;
        out += String.fromCharCode(((b0 & 0x1f) << 6) | b1);
      } else {
        const b1 = bytes[i++] & 0x3f;
        const b2 = bytes[i++] & 0x3f;
        out += String.fromCharCode(((b0 & 0x0f) << 12) | (b1 << 6) | b2);
      }
    }
    return out;
  }
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function btoa(input) {
  const s = String(input);
  let out = "";
  for (let i = 0; i < s.length; i += 3) {
    const a = s.charCodeAt(i);
    const b = i + 1 < s.length ? s.charCodeAt(i + 1) : 0;
    const c = i + 2 < s.length ? s.charCodeAt(i + 2) : 0;
    const triple = (a << 16) | (b << 8) | c;
    out += B64[(triple >> 18) & 63];
    out += B64[(triple >> 12) & 63];
    out += i + 1 < s.length ? B64[(triple >> 6) & 63] : "=";
    out += i + 2 < s.length ? B64[triple & 63] : "=";
  }
  return out;
}

function atob(input) {
  const clean = String(input).replace(/[\s=]+/g, "");
  let out = "";
  for (let i = 0; i < clean.length; i += 4) {
    const a = B64.indexOf(clean[i]);
    const b = B64.indexOf(clean[i + 1]);
    const c = i + 2 < clean.length ? B64.indexOf(clean[i + 2]) : 0;
    const d = i + 3 < clean.length ? B64.indexOf(clean[i + 3]) : 0;
    const triple = (a << 18) | (b << 12) | (c << 6) | d;
    out += String.fromCharCode((triple >> 16) & 255);
    if (i + 2 < clean.length) out += String.fromCharCode((triple >> 8) & 255);
    if (i + 3 < clean.length) out += String.fromCharCode(triple & 255);
  }
  return out;
}

globalThis.__sporedLogs = [];
globalThis.console = {
  log: (...args) => globalThis.__sporedLogs.push({ level: "log", text: args.map(String).join(" ") }),
  info: (...args) => globalThis.__sporedLogs.push({ level: "info", text: args.map(String).join(" ") }),
  warn: (...args) => globalThis.__sporedLogs.push({ level: "warn", text: args.map(String).join(" ") }),
  error: (...args) => globalThis.__sporedLogs.push({ level: "error", text: args.map(String).join(" ") }),
};

globalThis.Headers = Headers;
globalThis.URLSearchParams = URLSearchParams;
globalThis.URL = URL;
globalThis.Request = Request;
globalThis.Response = Response;
globalThis.TextEncoder = TextEncoder;
globalThis.TextDecoder = TextDecoder;
globalThis.btoa = btoa;
globalThis.atob = atob;
globalThis.crypto = {
  randomUUID: () => __host_uuid(),
};

class DurableObject {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }
}
globalThis.DurableObject = DurableObject;

globalThis.__buildSporedEnv = (cfg) => {
  const kvDir = cfg.kvDir;
  const r2Dir = cfg.r2Dir;
  const safeKey = (k) => encodeURIComponent(String(k));
  const kvPath = (k) => `${kvDir}/${safeKey(k)}`;
  const r2Path = (k) => `${r2Dir}/${String(k).replace(/^\/+/, "")}`;

  return {
    KV: {
      async get(key, type = "text") {
        const val = __host_read_opt(kvPath(key));
        if (val === null) return null;
        return type === "json" ? JSON.parse(val) : val;
      },
      async put(key, value) {
        const text = typeof value === "string" ? value : JSON.stringify(value);
        __host_write(kvPath(key), text);
      },
      async delete(key) {
        __host_remove(kvPath(key));
      },
      async list() {
        const names = JSON.parse(__host_list(kvDir));
        return { keys: names.map((n) => ({ name: decodeURIComponent(n) })) };
      },
    },
    R2: {
      async get(key) {
        const val = __host_read_opt(r2Path(key));
        if (val === null) return null;
        return {
          key,
          size: val.length,
          async text() { return val; },
          async json() { return JSON.parse(val); },
        };
      },
      async put(key, value) {
        const text = typeof value === "string" ? value : JSON.stringify(value);
        __host_write(r2Path(key), text);
        return { key, size: text.length };
      },
      async delete(key) {
        __host_remove(r2Path(key));
      },
      async list() {
        const names = JSON.parse(__host_list(r2Dir));
        return { objects: names.map((n) => ({ key: n })) };
      },
    },
    AI: {
      async run(model, input) {
        const prompt = typeof input === "string"
          ? input
          : (input?.prompt || (Array.isArray(input?.messages) ? input.messages.map((m) => m.content).join("\n") : JSON.stringify(input)));
        __host_write("/mnt/llm/prompt", prompt);
        const reply = __host_read_opt("/mnt/llm/reply") || "";
        return { model, response: reply.trim() };
      },
    },
    MCP: {
      async call(server, tool, args = {}) {
        const callPath = `/mnt/mcp/${server}/tools/${tool}/call`;
        const lastPath = `/mnt/mcp/${server}/tools/${tool}/last.txt`;
        __host_write(callPath, JSON.stringify(args));
        const raw = __host_read_opt(lastPath) || "";
        try { return JSON.parse(raw); } catch { return { raw }; }
      },
    },
    FS: {
      async readText(p) {
        return __host_read_opt(String(p));
      },
      async list(dir) {
        return JSON.parse(__host_list(String(dir)));
      },
    },
  };
};

globalThis.__sporedRun = async (reqInit, envCfg) => {
  const mod = globalThis.__sporedWorkerModule;
  const env = globalThis.__buildSporedEnv(envCfg);
  const waitPromises = [];
  const doDir = `${envCfg.kvDir}/__do`;
  const kvStore = {
    get(key) {
      const raw = __host_read_opt(`${doDir}/${encodeURIComponent(String(key))}`);
      if (raw === null) return undefined;
      try { return JSON.parse(raw); } catch { return raw; }
    },
    put(key, value) {
      __host_write(`${doDir}/${encodeURIComponent(String(key))}`, JSON.stringify(value));
    },
    delete(key) {
      return __host_remove(`${doDir}/${encodeURIComponent(String(key))}`);
    },
    list() {
      const names = JSON.parse(__host_list(doDir));
      const m = new Map();
      for (const n of names) {
        const k = decodeURIComponent(n);
        m.set(k, kvStore.get(k));
      }
      return m;
    },
  };
  const ctx = {
    waitUntil(p) {
      waitPromises.push(Promise.resolve(p));
    },
    passThroughOnException() {},
    storage: {
      kv: kvStore,
      async get(k) { return kvStore.get(k); },
      async put(k, v) { kvStore.put(k, v); },
      async delete(k) { return kvStore.delete(k); },
      async list() { return kvStore.list(); },
    },
  };
  const req = new Request(reqInit.url, {
    method: reqInit.method,
    headers: reqInit.headers,
    body: reqInit.body,
  });

  let handler = mod?.default?.fetch || mod?.fetch;
  if (typeof handler !== "function" && mod) {
    for (const val of Object.values(mod)) {
      if (typeof val === "function" && val.prototype instanceof DurableObject) {
        const inst = new val(ctx, env);
        if (typeof inst.fetch === "function") {
          handler = (r, e, c) => inst.fetch(r, e, c);
          break;
        }
      }
    }
  }
  if (typeof handler !== "function") {
    throw new Error("Module must export default { fetch(req, env, ctx) } or a DurableObject subclass");
  }
  const res = await handler(req, env, ctx);
  if (waitPromises.length > 0) await Promise.all(waitPromises);
  const bodyText = res && typeof res.text === "function" ? await res.text() : String(res ?? "");
  const headers = res && res.headers && typeof res.headers.toObject === "function"
    ? res.headers.toObject()
    : {};
  return JSON.stringify({
    status: res?.status ?? 200,
    headers,
    body: bodyText,
    logs: globalThis.__sporedLogs,
  });
};
