const LIMITS = Object.freeze({ entries: 8, bytes: 24 * 1024 * 1024 });
const WIDE_CHARACTER = /[^\0-\xff]/;

function measure(value) {
  if (typeof value === "string") {return value.length * (WIDE_CHARACTER.test(value) ? 2 : 1);}
  if (typeof value?.byteLength === "number") {return value.byteLength;}
  return JSON.stringify(value)?.length || 0;
}

function measureModule(module) {
  return typeof module === "string" ? measure(module) : Object.values(module).reduce((sum, value) => sum + measure(value), 0);
}

export function createPreviewCodeCache(limits = LIMITS) {
  const entries = new Map();
  let total = 0;
  const remove = (key) => {
    total -= entries.get(key)?.bytes || 0;
    entries.delete(key);
  };
  return {
    get(key) {
      const entry = entries.get(key);
      if (!entry) {return null;}
      entries.delete(key);
      entries.set(key, entry);
      return entry.code;
    },
    set(key, code) {
      const bytes = Object.values(code.modules).reduce((sum, module) => sum + measureModule(module), 0);
      remove(key);
      if (bytes > limits.bytes) {return;}
      while (entries.size >= limits.entries || total + bytes > limits.bytes) {remove(entries.keys().next().value);}
      entries.set(key, { code, bytes });
      total += bytes;
    },
  };
}
