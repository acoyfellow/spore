const OSC_PREFIX = "\u001b]7337;";

export function extractPtyUiOsc(
  chunk: string,
  prevTail: string,
  onUi: (ev: { action: "edit" | "preview"; path?: string; line?: number }) => void
): { clean: string; tail: string } {
  const combined = prevTail + chunk;
  let out = "";
  let pos = 0;
  while (pos < combined.length) {
    const start = combined.indexOf(OSC_PREFIX, pos);
    if (start === -1) {
      let hold = 0;
      for (let len = Math.min(OSC_PREFIX.length - 1, combined.length - pos); len > 0; len -= 1) {
        if (OSC_PREFIX.startsWith(combined.slice(combined.length - len))) {
          hold = len;
          break;
        }
      }
      out += combined.slice(pos, combined.length - hold);
      return { clean: out, tail: combined.slice(combined.length - hold) };
    }
    out += combined.slice(pos, start);
    const bel = combined.indexOf("\u0007", start + OSC_PREFIX.length);
    if (bel === -1) {
      if (combined.length - start > 2048) {
        pos = start + OSC_PREFIX.length;
        continue;
      }
      return { clean: out, tail: combined.slice(start) };
    }
    const body = combined.slice(start + OSC_PREFIX.length, bel);
    const semi = body.indexOf(";");
    const action = semi === -1 ? body : body.slice(0, semi);
    const jsonRaw = semi === -1 ? "{}" : body.slice(semi + 1);
    if (action === "edit" || action === "preview") {
      try {
        const parsed = JSON.parse(jsonRaw || "{}") as { path?: unknown; line?: unknown };
        onUi({
          action,
          path: typeof parsed.path === "string" ? parsed.path : undefined,
          line: typeof parsed.line === "number" && Number.isFinite(parsed.line) ? parsed.line : undefined,
        });
      } catch {}
    }
    pos = bel + 1;
  }
  return { clean: out, tail: "" };
}
