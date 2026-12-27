import { Effect, Schema } from "effect";
import { Component, Mount } from "effect/ui";
import type * as Html from "effect/ui/html/Html";

export type RichFileKind =
  | "video"
  | "audio"
  | "image"
  | "svg"
  | "pdf"
  | "wasm"
  | "font"
  | "csv"
  | "binary";

const VIDEO_EXT = new Set(["mp4", "m4v", "webm", "mov", "ogv"]);
const AUDIO_EXT = new Set(["mp3", "wav", "ogg", "m4a", "aac", "flac", "opus"]);
const IMAGE_EXT = new Set(["png", "jpg", "jpeg", "gif", "webp", "avif", "ico", "bmp"]);
const FONT_EXT = new Set(["woff2", "woff", "ttf", "otf"]);
const BINARY_EXT = new Set([
  "sqlite", "sqlite3", "db", "lobe", "gguf", "safetensors", "onnx", "pt", "pth",
  "bin", "dat", "zip", "tar", "gz", "tgz", "bz2", "xz", "zst", "7z", "cpio",
  "exe", "dll", "so", "dylib", "o", "a", "class", "jar", "pyc", "parquet", "arrow",
]);

function extOf(path: string): string {
  const clean = String(path || "").split("?")[0].split("#")[0];
  const base = clean.split("/").pop() || "";
  const idx = base.lastIndexOf(".");
  return idx >= 0 ? base.slice(idx + 1).toLowerCase() : "";
}

export function isBinaryRichPath(path: string): boolean {
  const ext = extOf(path);
  return (
    VIDEO_EXT.has(ext) ||
    AUDIO_EXT.has(ext) ||
    IMAGE_EXT.has(ext) ||
    FONT_EXT.has(ext) ||
    ext === "pdf" ||
    ext === "wasm" ||
    BINARY_EXT.has(ext)
  );
}

export function richFileKind(path: string, textContent?: string | null): RichFileKind | null {
  const ext = extOf(path);
  if (VIDEO_EXT.has(ext)) {return "video";}
  if (AUDIO_EXT.has(ext)) {return "audio";}
  if (IMAGE_EXT.has(ext)) {return "image";}
  if (ext === "svg") {return "svg";}
  if (ext === "pdf") {return "pdf";}
  if (ext === "wasm") {return "wasm";}
  if (FONT_EXT.has(ext)) {return "font";}
  if (ext === "csv" || ext === "tsv") {return "csv";}
  if (BINARY_EXT.has(ext)) {return "binary";}
  if (typeof textContent === "string" && textContent.includes("\u0000")) {return "binary";}
  return null;
}

export function rawFileUrl(boxName: string, ownerHandle: string | null | undefined, path: string): string {
  const clean = String(path || "").replace(/^\/+/, "");
  const encPath = clean.split("/").map(encodeURIComponent).join("/");
  const ownerQ = ownerHandle ? `&owner=${encodeURIComponent(ownerHandle)}` : "";
  return `/api/files/${encPath}?box=${encodeURIComponent(boxName)}${ownerQ}`;
}

function formatBytes(n: number | null | undefined): string {
  if (typeof n !== "number" || !Number.isFinite(n) || n < 0) {return "";}
  if (n < 1024) {return `${n} B`;}
  if (n < 1024 * 1024) {return `${(n / 1024).toFixed(1)} KB`;}
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function parseDelimited(text: string, delimiter: string, maxRows = 500): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === "\"") {
        if (text[i + 1] === "\"") {
          field += "\"";
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === "\"" && field.length === 0) {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") {i++;}
      row.push(field);
      if (row.some((cell) => cell.length > 0)) {
        rows.push(row);
        if (rows.length >= maxRows + 1) {break;}
      }
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  if ((field.length > 0 || row.length > 0) && rows.length < maxRows + 1) {
    row.push(field);
    if (row.some((cell) => cell.length > 0)) {rows.push(row);}
  }
  return rows;
}

const WasmInspectorMount = Mount.make(
  "WasmInspectorMount",
  { args: { url: Schema.String, path: Schema.String } },
  (host: HTMLElement, args: { readonly url: string; readonly path: string }) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        let alive = true;
        host.textContent = `Inspecting ${args.path}…`;
        void (async () => {
          try {
            const res = await fetch(args.url);
            if (!alive) {return;}
            if (!res.ok) {
              host.textContent = `Failed to load Wasm module (HTTP ${res.status})`;
              return;
            }
            const buf = await res.arrayBuffer();
            const mod = await WebAssembly.compile(buf);
            if (!alive) {return;}
            const imports = WebAssembly.Module.imports(mod);
            const exportsList = WebAssembly.Module.exports(mod);
            const esc = (s: string) =>
              String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
            const importHtml =
              imports.length === 0
                ? `<span style="color:var(--sp-accent);font-weight:600">0 imports (pure standalone Wasm)</span>`
                : imports
                    .map((im) => `<div>${esc(im.module)}.${esc(im.name)} <span style="opacity:.6">(${esc(im.kind)})</span></div>`)
                    .join("");
            const exportHtml =
              exportsList.length === 0
                ? `<span style="opacity:.6">none</span>`
                : exportsList
                    .map((ex) => `<div>${esc(ex.name)} <span style="opacity:.6">(${esc(ex.kind)})</span></div>`)
                    .join("");
            host.textContent = "";
            const wrap = document.createElement("div");
            wrap.className = "flex flex-col gap-3 text-xs font-mono";
            wrap.innerHTML =
              `<div style="display:flex;gap:12px;flex-wrap:wrap">` +
                `<div><strong>Size:</strong> ${esc(formatBytes(buf.byteLength))} (${buf.byteLength.toLocaleString("en")} B)</div>` +
                `<div><strong>Imports:</strong> ${imports.length}</div>` +
                `<div><strong>Exports:</strong> ${exportsList.length}</div>` +
              `</div>` +
              `<div><div style="opacity:.7;margin-bottom:4px">IMPORTS</div>${importHtml}</div>` +
              `<div><div style="opacity:.7;margin-bottom:4px">EXPORTS</div>${exportHtml}</div>`;
            host.append(wrap);
          } catch (err) {
            if (alive) {
              host.textContent = `Could not inspect Wasm: ${String((err as Error)?.message || err)}`;
            }
          }
        })();
        return () => {
          alive = false;
        };
      }),
      (stop) => Effect.sync(stop)
    ).pipe(Effect.as(Component.noop))
);

const FontSpecimenMount = Mount.make(
  "FontSpecimenMount",
  { args: { url: Schema.String, path: Schema.String } },
  (host: HTMLElement, args: { readonly url: string; readonly path: string }) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        let alive = true;
        host.textContent = `Loading font ${args.path}…`;
        const family = `spore-font-${Math.random().toString(36).slice(2, 9)}`;
        void (async () => {
          try {
            const face = new FontFace(family, `url(${args.url})`);
            const loaded = await face.load();
            if (!alive) {return;}
            document.fonts.add(loaded);
            host.textContent = "";
            const wrap = document.createElement("div");
            wrap.style.fontFamily = `"${family}", sans-serif`;
            wrap.className = "flex flex-col gap-4";
            for (const [size, sample] of [
              ["36px", "The quick brown fox jumps over the lazy dog."],
              ["22px", "ABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz"],
              ["20px", "0123456789 !@#$%^&*()_+-=[]{}|;:',.<>/?"],
            ]) {
              const p = document.createElement("p");
              p.style.fontSize = size;
              p.style.lineHeight = "1.25";
              p.style.margin = "0";
              p.textContent = sample;
              wrap.append(p);
            }
            host.append(wrap);
          } catch (err) {
            if (alive) {
              host.textContent = `Could not load font preview: ${String((err as Error)?.message || err)}`;
            }
          }
        })();
        return () => {
          alive = false;
        };
      }),
      (stop) => Effect.sync(stop)
    ).pipe(Effect.as(Component.noop))
);

export function renderRichFileView<M>(
  h: Html.H<M>,
  opts: {
    readonly kind: RichFileKind;
    readonly path: string;
    readonly boxName: string;
    readonly ownerHandle?: string | null;
    readonly fileContent?: string | null;
    readonly fileSize?: number | null;
  }
) {
  const url = rawFileUrl(opts.boxName, opts.ownerHandle, opts.path);
  const ext = extOf(opts.path).toUpperCase() || "FILE";
  const sizeLabel = formatBytes(opts.fileSize);
  const fileName = opts.path.split("/").pop() || opts.path;

  const metaBar = h.div
    .class(
      "px-4 py-2 border-b border-[var(--sp-border-subtle)] bg-[var(--sp-surface)] flex items-center justify-between gap-3 text-xs font-mono text-[var(--sp-text-muted)]"
    )
    .children(
      h.div.class("flex items-center gap-2 min-w-0").children(
        h.span
          .class("px-1.5 py-0.5 rounded border border-[var(--sp-border)] bg-[var(--sp-bg)] text-[10px] font-semibold text-[var(--sp-text)]")
          .children(ext),
        sizeLabel ? h.span.class("tabular-nums").children(sizeLabel) : h.span.class("hidden").children("")
      ),
      h.div.class("flex items-center gap-2 shrink-0").children(
        h.a
          .attr("href", url)
          .attr("target", "_blank")
          .attr("rel", "noopener noreferrer")
          .class("sp-btn sp-btn-ghost sp-btn-xs")
          .children("Open raw"),
        h.a
          .attr("href", url)
          .attr("download", fileName)
          .class("sp-btn sp-btn-ghost sp-btn-xs")
          .children("Download")
      )
    );

  if (opts.kind === "video") {
    return h.div
      .key(`rich-video-${opts.boxName}-${opts.path}`)
      .class("flex-1 min-h-0 flex flex-col bg-[var(--sp-bg)] overflow-auto")
      .children(
        metaBar,
        h.div.class("flex-1 flex items-center justify-center p-4 sm:p-6 bg-[#0b0d10]").children(
          h.video
            .key(`vid-${url}`)
            .attrs({
              src: url,
              controls: "true",
              playsinline: "true",
              preload: "metadata",
            })
            .class("max-w-full max-h-[72vh] rounded-lg shadow-lg bg-black outline-none")
            .children("Your browser cannot play this video inline.")
        )
      );
  }

  if (opts.kind === "audio") {
    return h.div
      .key(`rich-audio-${opts.boxName}-${opts.path}`)
      .class("flex-1 min-h-0 flex flex-col bg-[var(--sp-bg)] overflow-auto")
      .children(
        metaBar,
        h.div.class("flex-1 flex flex-col items-center justify-center gap-4 p-8").children(
          h.div.class("text-sm font-mono text-[var(--sp-text)]").children(fileName),
          h.audio
            .key(`aud-${url}`)
            .attrs({ src: url, controls: "true", preload: "metadata" })
            .class("w-full max-w-lg")
            .children("Your browser cannot play this audio inline.")
        )
      );
  }

  if (opts.kind === "image" || opts.kind === "svg") {
    return h.div
      .key(`rich-img-${opts.boxName}-${opts.path}`)
      .class("flex-1 min-h-0 flex flex-col bg-[var(--sp-bg)] overflow-auto")
      .children(
        metaBar,
        h.div.class("flex-1 flex items-center justify-center p-6 bg-[var(--sp-surface)]").children(
          h.img
            .key(`img-${url}`)
            .attrs({ src: url, alt: fileName })
            .class("max-w-full max-h-[72vh] object-contain rounded border border-[var(--sp-border-subtle)] bg-[var(--sp-bg)]")
        )
      );
  }

  if (opts.kind === "pdf") {
    return h.div
      .key(`rich-pdf-${opts.boxName}-${opts.path}`)
      .class("flex-1 min-h-0 flex flex-col bg-[var(--sp-bg)]")
      .children(
        metaBar,
        h.iframe
          .key(`pdf-${url}`)
          .attrs({ src: url, title: fileName })
          .class("flex-1 w-full min-h-[70vh] border-0 bg-white")
      );
  }

  if (opts.kind === "wasm") {
    return h.div
      .key(`rich-wasm-${opts.boxName}-${opts.path}`)
      .class("flex-1 min-h-0 flex flex-col bg-[var(--sp-bg)] overflow-auto")
      .children(
        metaBar,
        h.div
          .key(`wasm-host-${url}`)
          .class("p-6")
          .onMount(WasmInspectorMount({ url, path: opts.path }))
          .children("")
      );
  }

  if (opts.kind === "font") {
    return h.div
      .key(`rich-font-${opts.boxName}-${opts.path}`)
      .class("flex-1 min-h-0 flex flex-col bg-[var(--sp-bg)] overflow-auto")
      .children(
        metaBar,
        h.div
          .key(`font-host-${url}`)
          .class("p-6")
          .onMount(FontSpecimenMount({ url, path: opts.path }))
          .children("")
      );
  }

  if (opts.kind === "csv") {
    const delim = extOf(opts.path) === "tsv" ? "\t" : ",";
    const rows = parseDelimited(opts.fileContent || "", delim, 500);
    const header = rows[0] || [];
    const body = rows.slice(1);
    return h.div
      .key(`rich-csv-${opts.boxName}-${opts.path}`)
      .class("flex-1 min-h-0 flex flex-col bg-[var(--sp-bg)] overflow-hidden")
      .children(
        metaBar,
        h.div.class("flex-1 overflow-auto").children(
          rows.length === 0
            ? h.div.class("p-6 text-xs font-mono text-[var(--sp-text-muted)]").children("Empty table.")
            : h.table.class("w-full border-collapse text-xs font-mono").children(
                h.thead.class("sticky top-0 bg-[var(--sp-surface)] border-b border-[var(--sp-border)]").children(
                  h.tr.children(
                    ...header.map((col, idx) =>
                      h.th
                        .key(`h-${idx}`)
                        .class("px-3 py-2 text-left font-semibold text-[var(--sp-text)] whitespace-nowrap border-r border-[var(--sp-border-subtle)]")
                        .children(col)
                    )
                  )
                ),
                h.tbody.children(
                  ...body.map((r, rIdx) =>
                    h.tr.key(`r-${rIdx}`).class("border-b border-[var(--sp-border-subtle)] hover:bg-[var(--sp-surface)]").children(
                      ...header.map((_, cIdx) =>
                        h.td
                          .key(`c-${cIdx}`)
                          .class("px-3 py-1.5 text-[var(--sp-text)] whitespace-nowrap border-r border-[var(--sp-border-subtle)] tabular-nums")
                          .children(r[cIdx] ?? "")
                      )
                    )
                  )
                )
              )
        )
      );
  }

  return h.div
    .key(`rich-bin-${opts.boxName}-${opts.path}`)
    .class("flex-1 min-h-0 flex flex-col bg-[var(--sp-bg)] overflow-auto")
    .children(
      metaBar,
      h.div.class("flex-1 flex flex-col items-center justify-center gap-3 p-8 text-center").children(
        h.div.class("text-sm font-mono font-semibold text-[var(--sp-text)]").children(fileName),
        h.div.class("text-xs text-[var(--sp-text-muted)]").children(
          `Binary ${ext} file${sizeLabel ? ` · ${sizeLabel}` : ""}. Download or open raw to inspect.`
        ),
        h.a
          .attr("href", url)
          .attr("download", fileName)
          .class("sp-btn sp-btn-primary sp-btn-sm mt-1")
          .children(`Download ${fileName}`)
      )
    );
}
