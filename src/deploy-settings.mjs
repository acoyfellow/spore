import { sha256Hex } from "./preview-prebuilt.mjs";

const APPLIED_SETTINGS = new Set(["$schema", "main", "minify", "compatibility_date", "compatibility_flags", "assets", "rules"]);

function sortKeys(value) {
  if (Array.isArray(value)) {return value.map(sortKeys);}
  if (!value || typeof value !== "object") {return value;}
  return Object.fromEntries(Object.keys(value).sort((a, b) => (a < b ? -1 : 1)).map((key) => [key, sortKeys(value[key])]));
}

export async function hashSettings(config) {
  if (!config) {return null;}
  const keys = Object.keys(config).filter((key) => !APPLIED_SETTINGS.has(key)).sort((a, b) => (a < b ? -1 : 1));
  const encoder = new TextEncoder();
  return Object.fromEntries(await Promise.all(keys.map(async (key) => [key, await sha256Hex(encoder.encode(JSON.stringify(sortKeys(config[key]))))])));
}

export async function findChangedSettings(config, liveSettings) {
  if (!config || !liveSettings) {return null;}
  const next = await hashSettings(config);
  return [...new Set([...Object.keys(liveSettings), ...Object.keys(next)])].filter((key) => liveSettings[key] !== next[key]);
}
