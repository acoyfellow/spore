const STORAGE_KEY = "preview-secret-key";
const MIN_KEY_LENGTH = 64;
const encoder = new TextEncoder();

export async function readPreviewSecretKey(storage) {
  const saved = await storage.get(STORAGE_KEY);
  if (typeof saved === "string" && saved.length >= MIN_KEY_LENGTH) {return saved;}
  const key = [...crypto.getRandomValues(new Uint8Array(32))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  await storage.put(STORAGE_KEY, key);
  return key;
}

export function createPreviewSecretReader({ key, visitor }) {
  if (typeof key !== "string" || key.length < MIN_KEY_LENGTH || !visitor) {return undefined;}
  return async (names) => {
    const signer = await crypto.subtle.importKey("raw", encoder.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    return Object.fromEntries(await Promise.all(names.map(async (name) => {
      const digest = await crypto.subtle.sign("HMAC", signer, encoder.encode(JSON.stringify(["preview-secret", visitor, name])));
      return [name, [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("")];
    })));
  };
}
