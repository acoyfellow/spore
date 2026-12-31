const BINDING = /^[A-Za-z_$][\w$]*$/;
const LIMITS = Object.freeze({ buckets: 64, keyBytes: 1024, metadataBytes: 8192, fileBytes: 8 * 1024 * 1024, totalBytes: 64 * 1024 * 1024, files: 1000, chunkBytes: 1024 * 1024 });
const COLUMNS = "key, size, etag, version, uploaded, metadata";

export function readBucketBindings(config) {
  const declared = config?.r2_buckets;
  if (!Array.isArray(declared)) {return [];}
  return declared
    .filter((item) => item && typeof item.binding === "string" && BINDING.test(item.binding))
    .slice(0, LIMITS.buckets)
    .map((item) => ({ binding: item.binding, bucket: String(item.bucket_name || item.binding).slice(0, 64) }));
}

function describe(row) {
  return { key: row.key, size: row.size, etag: row.etag, version: row.version, uploaded: row.uploaded, ...JSON.parse(row.metadata) };
}

function allows(row, conditions) {
  if (!conditions) {return true;}
  const { etagMatches, etagDoesNotMatch, uploadedBefore, uploadedAfter } = conditions;
  const same = (etag) => Boolean(row) && (etag === "*" || etag === row.etag);
  if (etagMatches !== undefined && ![etagMatches].flat().some(same)) {return false;}
  if (etagDoesNotMatch !== undefined && [etagDoesNotMatch].flat().some(same)) {return false;}
  if (uploadedBefore !== undefined && !(row && row.uploaded < uploadedBefore)) {return false;}
  return uploadedAfter === undefined || Boolean(row && row.uploaded > uploadedAfter);
}

function resolveRange(range, size) {
  if (!range) {return { offset: 0, length: size };}
  if (range.suffix !== undefined) {
    const length = Math.min(range.suffix, size);
    return { offset: size - length, length };
  }
  const offset = range.offset ?? 0;
  const length = Math.min(range.length ?? size - offset, size - offset);
  if (!(offset >= 0) || !(length > 0)) {throw new RangeError("get: The requested range is not satisfiable (10039)");}
  return { offset, length };
}

export function createPreviewBuckets({ storage, now = Date.now, limits = LIMITS }) {
  const { sql } = storage;
  sql.exec("CREATE TABLE IF NOT EXISTS preview_files (bucket TEXT NOT NULL, key TEXT NOT NULL, size INTEGER NOT NULL, etag TEXT NOT NULL, version TEXT NOT NULL, uploaded INTEGER NOT NULL, metadata TEXT NOT NULL, PRIMARY KEY (bucket, key))");
  sql.exec("CREATE TABLE IF NOT EXISTS preview_chunks (bucket TEXT NOT NULL, key TEXT NOT NULL, part INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (bucket, key, part))");
  const find = (bucket, key) => sql.exec(`SELECT ${COLUMNS} FROM preview_files WHERE bucket = ? AND key = ?`, bucket, key).toArray()[0];
  const remove = (bucket, key) => {
    sql.exec("DELETE FROM preview_chunks WHERE bucket = ? AND key = ?", bucket, key);
    sql.exec("DELETE FROM preview_files WHERE bucket = ? AND key = ?", bucket, key);
  };
  const checkKey = (key) => {
    if (typeof key !== "string" || !key || new TextEncoder().encode(key).byteLength > limits.keyBytes) {throw new TypeError("Invalid preview bucket key");}
  };

  return {
    head(bucket, key) {
      const row = find(bucket, key);
      return row ? describe(row) : null;
    },

    get(bucket, key, { range, onlyIf } = {}) {
      const row = find(bucket, key);
      if (!row) {return null;}
      if (!allows(row, onlyIf)) {return { object: describe(row) };}
      const { offset, length } = resolveRange(range, row.size);
      const bytes = new Uint8Array(length);
      if (length > 0) {
        const first = Math.floor(offset / limits.chunkBytes);
        const last = Math.floor((offset + length - 1) / limits.chunkBytes);
        for (const { part, data } of sql.exec("SELECT part, data FROM preview_chunks WHERE bucket = ? AND key = ? AND part BETWEEN ? AND ?", bucket, key, first, last).toArray()) {
          const start = part * limits.chunkBytes;
          const from = Math.max(offset - start, 0);
          const piece = new Uint8Array(data).subarray(from, offset + length - start);
          bytes.set(piece, start + from - offset);
        }
      }
      return { object: { ...describe(row), range: { offset, length } }, bytes };
    },

    async put(bucket, key, bytes, { httpMetadata = {}, customMetadata = {}, onlyIf } = {}) {
      checkKey(key);
      if (bytes.byteLength > limits.fileBytes) {throw new Error(`Preview bucket files are limited to ${limits.fileBytes} bytes`);}
      const metadata = JSON.stringify({ httpMetadata, customMetadata });
      if (metadata.length > limits.metadataBytes) {throw new Error("Preview bucket metadata is too large");}
      const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
      const etag = Array.from(digest.subarray(0, 16), (byte) => byte.toString(16).padStart(2, "0")).join("");
      return storage.transactionSync(() => {
        const previous = find(bucket, key);
        if (!allows(previous, onlyIf)) {return null;}
        const { total, files } = sql.exec("SELECT COALESCE(SUM(size), 0) AS total, COUNT(*) AS files FROM preview_files").toArray()[0];
        if (total - (previous?.size || 0) + bytes.byteLength > limits.totalBytes || (!previous && files >= limits.files)) {
          throw new Error("The preview's scratch storage is full; delete files first");
        }
        remove(bucket, key);
        sql.exec("INSERT INTO preview_files (bucket, key, size, etag, version, uploaded, metadata) VALUES (?, ?, ?, ?, ?, ?, ?)", bucket, key, bytes.byteLength, etag, crypto.randomUUID(), now(), metadata);
        for (let part = 0; part * limits.chunkBytes < bytes.byteLength; part += 1) {
          sql.exec("INSERT INTO preview_chunks (bucket, key, part, data) VALUES (?, ?, ?, ?)", bucket, key, part, bytes.slice(part * limits.chunkBytes, (part + 1) * limits.chunkBytes));
        }
        return describe(find(bucket, key));
      });
    },

    delete(bucket, keys) {
      storage.transactionSync(() => {for (const key of keys) {remove(bucket, key);}});
    },

    list(bucket, { prefix = "", delimiter = "", cursor, startAfter = "", limit = 1000 } = {}) {
      const max = Math.min(Math.max(Math.trunc(limit) || 1000, 1), 1000);
      const after = cursor === undefined ? startAfter : JSON.parse(cursor);
      const objects = [];
      const prefixes = new Set();
      let last = after;
      let truncated = false;
      for (const row of sql.exec(`SELECT ${COLUMNS} FROM preview_files WHERE bucket = ? AND key > ? AND substr(key, 1, length(?)) = ? ORDER BY key`, bucket, after, prefix, prefix).toArray()) {
        const end = delimiter ? row.key.indexOf(delimiter, prefix.length) : -1;
        const group = end >= 0 ? row.key.slice(0, end + delimiter.length) : "";
        if (!(group && prefixes.has(group))) {
          if (objects.length + prefixes.size >= max) {truncated = true; break;}
          if (group) {prefixes.add(group);} else {objects.push(describe(row));}
        }
        last = row.key;
      }
      return { objects, delimitedPrefixes: [...prefixes], truncated, ...(truncated ? { cursor: JSON.stringify(last) } : {}) };
    },
  };
}

export const BUCKET_RUNTIME = String.raw`
const HTTP_FIELDS = { contentType: "content-type", contentLanguage: "content-language", contentDisposition: "content-disposition", contentEncoding: "content-encoding", cacheControl: "cache-control", cacheExpiry: "expires" };

function readHttpMetadata(value) {
  if (!(value instanceof Headers)) {
    return value?.cacheExpiry ? { ...value, cacheExpiry: new Date(value.cacheExpiry).toISOString() } : value;
  }
  return Object.fromEntries(Object.entries(HTTP_FIELDS).map(([field, header]) => [field, value.get(header)]).filter(([, text]) => text !== null));
}

function readRange(value) {
  if (!(value instanceof Headers)) {return value;}
  const match = /^bytes=(\d*)-(\d*)$/.exec(value.get("range") || "");
  if (!match || (!match[1] && !match[2])) {return undefined;}
  if (!match[1]) {return { suffix: Number(match[2]) };}
  return { offset: Number(match[1]), ...(match[2] ? { length: Number(match[2]) - Number(match[1]) + 1 } : {}) };
}

function readConditions(value) {
  if (!value) {return undefined;}
  const etags = (text) => text.split(",").map((item) => item.trim().replace(/^W\//, "").replace(/^"|"$/g, ""));
  if (value instanceof Headers) {
    const out = {};
    if (value.has("if-match")) {out.etagMatches = etags(value.get("if-match"));}
    if (value.has("if-none-match")) {out.etagDoesNotMatch = etags(value.get("if-none-match"));}
    return out;
  }
  const out = { ...value };
  for (const field of ["uploadedBefore", "uploadedAfter"]) {if (out[field] !== undefined) {out[field] = new Date(out[field]).getTime();}}
  return out;
}

function makeObject(data) {
  const httpMetadata = { ...data.httpMetadata };
  if (httpMetadata.cacheExpiry) {httpMetadata.cacheExpiry = new Date(httpMetadata.cacheExpiry);}
  return {
    ...data,
    httpMetadata,
    uploaded: new Date(data.uploaded),
    httpEtag: JSON.stringify(data.etag),
    checksums: { toJSON: () => ({}) },
    storageClass: "Standard",
    writeHttpMetadata(headers) {
      for (const [field, header] of Object.entries(HTTP_FIELDS)) {
        const text = httpMetadata[field];
        if (text) {headers.set(header, text instanceof Date ? text.toUTCString() : text);}
      }
    },
  };
}

export function createPreviewBucket(stub, bucket, seeds = []) {
  const pinned = new Map(seeds);
  const describeSeed = (key) => {
    const seed = pinned.get(key);
    return seed ? { key, size: seed.size, etag: seed.sha256.slice(0, 32), version: seed.sha256, uploaded: 0, httpMetadata: {}, customMetadata: {} } : null;
  };
  const call = (operation, ...args) => stub.bucketCall(bucket, operation, args);
  return {
    async head(key) {
      const data = (await call("head", String(key))) || describeSeed(String(key));
      return data && makeObject(data);
    },
    async get(key, options = {}) {
      const range = readRange(options.range);
      let found = await call("get", String(key), { range, onlyIf: readConditions(options.onlyIf) });
      const seed = found ? null : pinned.get(String(key));
      if (seed) {
        const file = await stub.seedFile(seed.sha256, range);
        found = { object: { ...describeSeed(String(key)), range: file.range }, bytes: file.bytes };
      }
      if (!found) {return null;}
      const object = makeObject(found.object);
      if (!found.bytes) {return object;}
      const response = new Response(found.bytes);
      Object.defineProperties(object, { body: { get: () => response.body, enumerable: true }, bodyUsed: { get: () => response.bodyUsed, enumerable: true } });
      return Object.assign(object, {
        arrayBuffer: () => response.arrayBuffer(),
        bytes: async () => new Uint8Array(await response.arrayBuffer()),
        text: () => response.text(),
        json: () => response.json(),
        blob: async () => new Blob([await response.arrayBuffer()], { type: object.httpMetadata.contentType || "" }),
      });
    },
    async put(key, value, options = {}) {
      if (["md5", "sha1", "sha256", "sha384", "sha512", "ssecKey"].some((field) => options[field])) {throw new Error("Preview buckets do not support checksum or encryption options");}
      const bytes = new Uint8Array(await new Response(value).arrayBuffer());
      const data = await call("put", String(key), bytes, { httpMetadata: readHttpMetadata(options.httpMetadata), customMetadata: options.customMetadata, onlyIf: readConditions(options.onlyIf) });
      return data && makeObject(data);
    },
    delete: (keys) => call("delete", [keys].flat().map(String)),
    async list({ prefix, delimiter, cursor, startAfter, limit } = {}) {
      const page = await call("list", { prefix, delimiter, cursor, startAfter, limit });
      return { ...page, objects: page.objects.map(makeObject) };
    },
    async createMultipartUpload() {throw new Error("Preview buckets do not support multipart uploads");},
    resumeMultipartUpload() {throw new Error("Preview buckets do not support multipart uploads");},
  };
}
`;
