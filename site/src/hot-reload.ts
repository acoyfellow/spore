export interface HotReloadVersionEvent {
  readonly from: string;
  readonly to: string;
}

export interface HotReloadWatcherOptions {
  readonly onNewVersion: (event: HotReloadVersionEvent) => void;
  readonly pollIntervalMs?: number;
}

export interface ReloadState {
  readonly [key: string]: unknown;
}

export const RELOAD_STATE_KEY = "spore_hot_reload_state";
export const VERSION_PATH = "/api/version";
export const VERSION_HEADER = "x-spore-version";

const DEFAULT_POLL_INTERVAL_MS = 30_000;

type FetchLike = typeof globalThis.fetch;

function sessionStore(): Storage | null {
  try {
    if (typeof sessionStorage === "undefined") {return null;}
    return sessionStorage;
  } catch {
    return null;
  }
}

function isPlainRecord(value: unknown): value is ReloadState {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readVersionHeader(response: Response): string {
  try {
    const raw = response.headers.get(VERSION_HEADER);
    return typeof raw === "string" ? raw.trim() : "";
  } catch {
    return "";
  }
}

async function readVersionBody(response: Response): Promise<string> {
  try {
    const text = await response.clone().text();
    if (text === "") {return "";}
    const parsed: unknown = JSON.parse(text);
    if (!isPlainRecord(parsed)) {return "";}
    const version = typeof parsed.version === "string" ? parsed.version : typeof parsed.id === "string" ? parsed.id : "";
    return version.trim();
  } catch {
    return "";
  }
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") {return input;}
  if (input instanceof URL) {return input.href;}
  if (input && typeof input === "object" && typeof input.url === "string") {return input.url;}
  return "";
}

function sameOrigin(input: RequestInfo | URL): boolean {
  const raw = requestUrl(input);
  if (raw === "") {return true;}
  try {
    return new URL(raw, window.location.href).origin === window.location.origin;
  } catch {
    return false;
  }
}

export function saveReloadState(state: ReloadState): boolean {
  const store = sessionStore();
  if (!store) {return false;}
  if (!isPlainRecord(state)) {return false;}
  try {
    store.setItem(RELOAD_STATE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function consumeReloadState(): ReloadState | null {
  const store = sessionStore();
  if (!store) {return null;}
  try {
    const raw = store.getItem(RELOAD_STATE_KEY);
    if (raw === null) {return null;}
    store.removeItem(RELOAD_STATE_KEY);
    const parsed: unknown = JSON.parse(raw);
    return isPlainRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function startProdHotReloadWatcher(options: HotReloadWatcherOptions): () => void {
  const noop = () => {};
  if (typeof window === "undefined") {return noop;}
  const declared = options.pollIntervalMs;
  const intervalMs = typeof declared === "number" && Number.isFinite(declared) && declared > 0 ? declared : DEFAULT_POLL_INTERVAL_MS;
  const originalFetch: FetchLike = window.fetch;
  let current = "";
  let announced = false;
  let stopped = false;
  let timer: ReturnType<typeof setInterval> | null = null;
  let bootTimer: ReturnType<typeof setTimeout> | null = null;

  const adopt = (raw: string) => {
    const next = raw.trim();
    if (stopped || next === "") {return;}
    if (current === "") {
      current = next;
      return;
    }
    if (next === current || announced) {return;}
    const from = current;
    current = next;
    announced = true;
    try {
      options.onNewVersion({ from, to: next });
    } catch {}
  };

  const patched = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const response = await originalFetch.call(window, input, init);
    if (sameOrigin(input)) {adopt(readVersionHeader(response));}
    return response;
  };

  window.fetch = patched;

  const probe = async () => {
    try {
      const response = await patched(VERSION_PATH, { cache: "no-store" });
      if (readVersionHeader(response) === "") {adopt(await readVersionBody(response));}
    } catch {}
  };

  const onVisibility = () => {
    try {
      if (document.visibilityState === "visible") {void probe();}
    } catch {}
  };

  try {
    document.addEventListener("visibilitychange", onVisibility);
  } catch {}

  timer = setInterval(() => {
    bootTimer = setTimeout(() => {
    bootTimer = null;
    if (!stopped && document.visibilityState !== "hidden") {void probe();}
  }, 5_000);
  }, intervalMs);
  const handle = timer as unknown as { unref?: () => void };
  if (typeof handle.unref === "function") {handle.unref();}

  void probe();

  return () => {
    if (stopped) {return;}
    stopped = true;
    try {
      window.fetch = originalFetch;
    } catch {}
    try {
      document.removeEventListener("visibilitychange", onVisibility);
    } catch {}
    if (bootTimer !== null) {
      clearTimeout(bootTimer);
      bootTimer = null;
    }
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  };
}
