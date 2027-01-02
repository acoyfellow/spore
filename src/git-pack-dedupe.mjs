import { createHash } from "node:crypto";

const OFS_DELTA = 6;
const HEADER_BYTES = 12;
const HASH_BYTES = 20;

function encodeDistance(distance) {
  const bytes = [distance % 128];
  let left = Math.floor(distance / 128);
  while (left > 0) {
    left -= 1;
    bytes.unshift((left % 128) | 0x80);
    left = Math.floor(left / 128);
  }
  return bytes;
}

function readSizeHeader(pack, start) {
  let end = start;
  while (pack[end] & 0x80) {end += 1;}
  return pack.slice(start, end + 1);
}

function planLayout(pack, entries) {
  const firstCopy = new Map(entries.map((entry) => [entry.at, entry.sameAs === -1 ? entry.at : entry.sameAs]));
  const moved = new Map();
  const moves = [];
  let to = HEADER_BYTES;
  for (const entry of entries) {
    if (entry.sameAs !== -1) {continue;}
    const sizeHeader = readSizeHeader(pack, entry.at);
    const isOffset = ((sizeHeader[0] >>> 4) & 7) === OFS_DELTA;
    const distance = isOffset ? encodeDistance(to - moved.get(firstCopy.get(entry.base))) : [];
    const from = isOffset ? entry.dataStart : entry.at + sizeHeader.length;
    const header = Uint8Array.of(...sizeHeader, ...distance);
    moves.push({ to, header, from, end: entry.end });
    moved.set(entry.at, to);
    to += header.length + entry.end - from;
  }
  return { moves, size: to };
}

export function removeDuplicateObjects(pack, entries) {
  if (entries.every((entry) => entry.sameAs === -1)) {return pack;}
  const { moves, size } = planLayout(pack, entries);
  const fits = moves.every(({ to, header, from }) => to + header.length <= from);
  const out = fits ? pack : new Uint8Array(size + HASH_BYTES);
  if (!fits) {out.set(pack.subarray(0, HEADER_BYTES));}
  for (const { to, header, from, end } of moves) {
    if (fits) {out.copyWithin(to + header.length, from, end);}
    else {out.set(pack.subarray(from, end), to + header.length);}
    out.set(header, to);
  }
  new DataView(out.buffer, out.byteOffset, out.byteLength).setUint32(8, moves.length);
  out.set(createHash("sha1").update(out.subarray(0, size)).digest(), size);
  return out.subarray(0, size + HASH_BYTES);
}
