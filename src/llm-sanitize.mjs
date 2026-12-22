const SINGLE_HIDDEN_CODEPOINTS = new Set([
  0x00ad, 0x034f, 0x061c, 0x115f, 0x1160, 0x17b4, 0x17b5, 0x180e, 0x3164, 0xfeff, 0xffa0,
]);

function isHiddenCodePoint(cp) {
  if (SINGLE_HIDDEN_CODEPOINTS.has(cp)) {return true;}
  if (cp >= 0x200b && cp <= 0x200f) {return true;}
  if (cp >= 0x202a && cp <= 0x202e) {return true;}
  if (cp >= 0x2060 && cp <= 0x206f) {return true;}
  if (cp >= 0xfe00 && cp <= 0xfe0f) {return true;}
  if (cp >= 0xe0000 && cp <= 0xe007f) {return true;}
  if (cp >= 0xe0100 && cp <= 0xe01ef) {return true;}
  return false;
}

export function countHiddenUnicode(text) {
  const input = String(text ?? "");
  let count = 0;
  for (let i = 0; i < input.length; ) {
    const cp = input.codePointAt(i);
    if (isHiddenCodePoint(cp)) {
      count += 1;
    }
    i += cp > 0xffff ? 2 : 1;
  }
  return count;
}

export function sanitizeLlmPipePayload(raw) {
  const input = String(raw ?? "");
  let hiddenUnicodeRemoved = 0;
  let out = "";
  let last = 0;
  for (let i = 0; i < input.length; ) {
    const cp = input.codePointAt(i);
    const step = cp > 0xffff ? 2 : 1;
    if (isHiddenCodePoint(cp)) {
      if (i > last) {
        out += input.slice(last, i);
      }
      hiddenUnicodeRemoved += 1;
      last = i + step;
    }
    i += step;
  }
  if (hiddenUnicodeRemoved === 0) {
    return { text: input, hiddenUnicodeRemoved: 0, modified: false };
  }
  if (last < input.length) {
    out += input.slice(last);
  }
  return {
    text: out,
    hiddenUnicodeRemoved,
    modified: true,
  };
}
