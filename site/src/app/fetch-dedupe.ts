export interface DedupedJsonResult<T = unknown> {
  readonly ok: boolean;
  readonly status: number;
  readonly data: T | null;
}

export interface DedupedTextResult {
  readonly ok: boolean;
  readonly status: number;
  readonly text: string;
}

const inflight = new Map<string, Promise<DedupedJsonResult<unknown>>>();
const recent = new Map<string, { expiresAt: number; result: DedupedJsonResult<unknown> }>();
const inflightText = new Map<string, Promise<DedupedTextResult>>();
const recentText = new Map<string, { expiresAt: number; result: DedupedTextResult }>();

export function invalidateDedupedGet(prefix: string): void {
  for (const key of recent.keys()) {
    if (key.startsWith(prefix)) {recent.delete(key);}
  }
  for (const key of recentText.keys()) {
    if (key.startsWith(prefix)) {recentText.delete(key);}
  }
}

export function fetchTextDeduped(
  url: string,
  init: RequestInit = { credentials: "same-origin" },
  ttlMs = 3000
): Promise<DedupedTextResult> {
  const now = Date.now();
  const cached = recentText.get(url);
  if (cached && cached.expiresAt > now) {
    return Promise.resolve(cached.result);
  }
  const existing = inflightText.get(url);
  if (existing) {return existing;}
  const promise = fetch(url, init)
    .then(async (res): Promise<DedupedTextResult> => {
      const text = res.ok ? await res.text().catch(() => "") : "";
      const result: DedupedTextResult = { ok: res.ok, status: res.status, text };
      if (res.ok && ttlMs > 0) {
        recentText.set(url, { expiresAt: Date.now() + ttlMs, result });
      }
      return result;
    })
    .catch((): DedupedTextResult => ({ ok: false, status: 0, text: "" }))
    .finally(() => {
      inflightText.delete(url);
    });
  inflightText.set(url, promise);
  return promise;
}

export function fetchJsonDeduped<T = unknown>(
  url: string,
  init: RequestInit = { credentials: "same-origin" },
  ttlMs = 3000
): Promise<DedupedJsonResult<T>> {
  const now = Date.now();
  const cached = recent.get(url);
  if (cached && cached.expiresAt > now) {
    return Promise.resolve(cached.result as DedupedJsonResult<T>);
  }
  const existing = inflight.get(url);
  if (existing) {
    return existing as Promise<DedupedJsonResult<T>>;
  }
  const promise = fetch(url, init)
    .then(async (res): Promise<DedupedJsonResult<unknown>> => {
      const data = await res.json().catch(() => null);
      const result: DedupedJsonResult<unknown> = { ok: res.ok, status: res.status, data };
      if (res.ok && ttlMs > 0) {
        recent.set(url, { expiresAt: Date.now() + ttlMs, result });
      }
      return result;
    })
    .catch((): DedupedJsonResult<unknown> => ({ ok: false, status: 0, data: null }))
    .finally(() => {
      inflight.delete(url);
    });
  inflight.set(url, promise);
  return promise as Promise<DedupedJsonResult<T>>;
}
