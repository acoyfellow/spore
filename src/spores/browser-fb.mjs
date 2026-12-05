const ORIGIN = 'https:' + String.fromCharCode(47, 47) + 'spore.internal';

function safe(value, max) {
  return String(value ?? "")
    .replaceAll(/[^\u0020-\u007E]/g, " ")
    .replaceAll(/["\\%]/g, "'")
    .replaceAll(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function textLine(x, y, text, color) {
  return `  sfb_text(${x}, ${y}, "${text}", ${color});`;
}

export function buildBrowserFbC({ title, host, status, words, links, bitboardHex, previewLines }) {
  const lines = (Array.isArray(previewLines) ? previewLines : []).slice(0, 8);
  const body = lines.map((l, i) => textLine(24, 112 + i * 16, safe(l, 56), "0xD1D5DB"));
  return `#include "spore_fb.h"

int main(void) {
  if (sfb_init() < 0) return 1;
  for (int frame = 0; frame < 2; frame++) {
    sfb_rect(0, 0, sfb_w, sfb_h, 0x0F172A);
    sfb_rect(8, 8, sfb_w - 16, sfb_h - 16, 0x1E293B);
    sfb_rect(8, 8, sfb_w - 16, 24, 0x334155);
${textLine(18, 16, safe(title, 40) || "UNTITLED", "0xF8FAFC")}
    sfb_rect(16, 38, sfb_w - 32, 18, 0x0F172A);
${textLine(22, 43, safe(host, 48), "0x60A5FA")}
    sfb_rect(16, 62, sfb_w - 32, 18, 0xB91C1C);
${textLine(22, 67, "UNTRUSTED_WEB TAINTED " + safe(status, 20), "0xFFFFFF")}
${textLine(24, 88, `WORDS ${Number(words) || 0}  LINKS ${Number(links) || 0}`, "0xFBBF24")}
${textLine(24, 100, "BITBOARD " + safe(bitboardHex, 20), "0xF87171")}
${body.join("\n")}
    sfb_present();
    sfb_sleep_ms(100);
  }
  return 0;
}
`;
}

export async function blitBrowserPageToFb0({ env, box, title, host, status, words, links, bitboardHex, textPreview }) {
  const previewLines = String(textPreview ?? "")
    .split(/\r?\n/)
    .filter(Boolean)
    .slice(0, 8);
  const customSource = buildBrowserFbC({ title, host, status, words, links, bitboardHex, previewLines });
  const stub = env.SPORE.get(env.SPORE.idFromName(box));
  const res = await stub.fetch(
    new Request(`${ORIGIN}/display/evolve?box=${encodeURIComponent(box)}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ customSource, appId: "custom", summary: `Browser wireframe ${safe(host, 40)}` }),
    })
  );
  const data = await res.json().catch(() => ({}));
  return { ...data, box, zeroContainers: true };
}
