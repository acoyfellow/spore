const HIDDEN_UNICODE_RE =
  /[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\u3164\uFE00-\uFE0F\uFEFF\uFFA0]|[\u{E0000}-\u{E007F}]|[\u{E0100}-\u{E01EF}]/gu;

export function countHiddenUnicode(text) {
  const matches = String(text ?? "").match(HIDDEN_UNICODE_RE);
  return matches ? matches.length : 0;
}

export function sanitizeLlmPipePayload(raw) {
  const input = String(raw ?? "");
  const hiddenUnicodeRemoved = countHiddenUnicode(input);
  const text = hiddenUnicodeRemoved > 0 ? input.replace(HIDDEN_UNICODE_RE, "") : input;
  return {
    text,
    hiddenUnicodeRemoved,
    modified: hiddenUnicodeRemoved > 0,
  };
}
