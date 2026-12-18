import { Effect, Schema } from "effect";
import { Component, Mount } from "effect/ui";

export interface SporeScoutFinding {
  readonly severity: "high" | "medium";
  readonly category: string;
  readonly rule: string;
  readonly title: string;
  readonly selector: string;
  readonly detail: string;
  readonly fix: string;
  readonly viewport?: string;
}

export interface SporeScoutReport {
  readonly ok: boolean;
  readonly zeroInference: boolean;
  readonly box: string;
  readonly engine: string;
  readonly grade: "A" | "B" | "C" | "D" | "F";
  readonly score: number;
  readonly summary: {
    readonly grade: string;
    readonly score: number;
    readonly high: number;
    readonly medium: number;
    readonly total: number;
  };
  readonly findings: ReadonlyArray<SporeScoutFinding>;
  readonly durationMs?: number;
  readonly scoutVersion?: string;
  readonly scoutLayers?: number;
  readonly scoutGrade?: string;
  readonly reportUrl?: string;
  readonly shotUrl?: string;
  readonly badgeUrl?: string;
  readonly cached?: boolean;
  readonly targetUrl?: string;
}

function cssSelector(el: Element): string {
  const tag = el.tagName.toLowerCase();
  if (el.id) {return `${tag}#${el.id}`;}
  const cls =
    typeof el.className === "string"
      ? el.className
          .trim()
          .split(/\s+/)
          .filter(Boolean)
          .slice(0, 2)
          .join(".")
      : "";
  return cls ? `${tag}.${cls}` : tag;
}

function isElementVisible(el: Element): boolean {
  const st = getComputedStyle(el);
  if (st.display === "none" || st.visibility === "hidden" || Number.parseFloat(st.opacity) === 0) {
    return false;
  }
  const r = el.getBoundingClientRect();
  return r.width > 0.5 && r.height > 0.5;
}

function parseRgbColor(value: string): [number, number, number, number] | null {
  const m = String(value || "").match(
    /rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)(?:\s*,\s*(\d+(?:\.\d+)?))?/i
  );
  if (!m) {return null;}
  return [
    Number.parseFloat(m[1]),
    Number.parseFloat(m[2]),
    Number.parseFloat(m[3]),
    m[4] === undefined ? 1 : Number.parseFloat(m[4]),
  ];
}

function relLum(rgb: [number, number, number, number]): number {
  const ch = [rgb[0], rgb[1], rgb[2]].map((v) => {
    const n = v / 255;
    return n <= 0.03928 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

function resolvedBgColor(el: Element): [number, number, number, number] {
  let cur: Element | null = el;
  while (cur) {
    const bg = parseRgbColor(getComputedStyle(cur).backgroundColor);
    if (bg && bg[3] > 0.85) {return bg;}
    cur = cur.parentElement;
  }
  return [255, 255, 255, 1];
}

export function runLocalDomScout(root: HTMLElement, box: string): SporeScoutReport {
  const startedAt = performance.now();
  const findings: Array<SporeScoutFinding> = [];
  const seen = new Set<string>();
  const add = (f: SporeScoutFinding) => {
    const key = `${f.rule}|${f.selector}|${f.title}`;
    if (seen.has(key) || findings.length >= 25) {return;}
    seen.add(key);
    findings.push(f);
  };

  if (root.scrollWidth - root.clientWidth > 2) {
    add({
      severity: "high",
      category: "layout",
      rule: "horizontal-overflow",
      title: `Horizontal overflow (${Math.round(root.scrollWidth - root.clientWidth)}px)`,
      selector: cssSelector(root),
      detail: `scrollWidth (${root.scrollWidth}px) exceeds clientWidth (${root.clientWidth}px).`,
      fix: "Add min-w-0, max-w-full, or overflow-x-auto to wide elements.",
    });
  }

  for (const c of Array.from(root.querySelectorAll<HTMLElement>("input,textarea,select"))) {
    if (c.closest("#shell-scout-modal")) {continue;}
    if ((c as HTMLInputElement).type === "hidden" || !isElementVisible(c)) {continue;}
    const id = c.id;
    const hasLabel = Boolean(
      c.getAttribute("aria-label") ||
        c.getAttribute("aria-labelledby") ||
        c.closest("label") ||
        (id && document.querySelector(`label[for="${id.replaceAll('"', "")}"]`))
    );
    if (!hasLabel) {
      const sel = cssSelector(c);
      add({
        severity: "high",
        category: "a11y",
        rule: "wcag-1.3.1-form-label",
        title: `Form control missing label (${sel})`,
        selector: sel,
        detail: "Visible form input lacks <label>, aria-label, or aria-labelledby.",
        fix: "Add aria-label or a linked <label for>.",
      });
    }
  }

  for (const img of Array.from(root.querySelectorAll<HTMLImageElement>("img"))) {
    if (img.closest("#shell-scout-modal") || !isElementVisible(img)) {continue;}
    if (img.complete && img.naturalWidth === 0) {
      add({
        severity: "high",
        category: "runtime",
        rule: "broken-image",
        title: "Broken image failed to load",
        selector: cssSelector(img),
        detail: `naturalWidth is 0 for ${img.getAttribute("src") || "(empty src)"}`,
        fix: "Fix the image src URL or remove the broken <img>.",
      });
    } else if (!img.hasAttribute("alt") && img.getAttribute("aria-hidden") !== "true") {
      add({
        severity: "high",
        category: "a11y",
        rule: "wcag-1.1.1-img-alt",
        title: "Image missing alt attribute",
        selector: cssSelector(img),
        detail: "Informative images require an alt attribute.",
        fix: 'Add alt="..." to the <img> element.',
      });
    }
  }

  for (const el of Array.from(root.querySelectorAll<HTMLElement>("button,a[href]"))) {
    if (el.closest("#shell-scout-modal") || !isElementVisible(el)) {continue;}
    const r = el.getBoundingClientRect();
    const txt = (el.innerText || el.textContent || "").trim();
    const name = txt || el.getAttribute("aria-label") || el.getAttribute("title") || "";
    if (!name) {
      add({
        severity: "high",
        category: "a11y",
        rule: "wcag-4.1.2-empty-control",
        title: "Interactive control missing accessible name",
        selector: cssSelector(el),
        detail: "Visible button or link has no text, title, or aria-label.",
        fix: "Add visible text or aria-label.",
      });
    }
    if (r.width < 24 || r.height < 24) {
      add({
        severity: "medium",
        category: "a11y",
        rule: "wcag-2.5.8-target-size",
        title: `Undersized touch target (${Math.round(r.width)}x${Math.round(r.height)}px < 24px)`,
        selector: cssSelector(el),
        detail: `Control '${name.slice(0, 32)}' is below 24x24px WCAG 2.2 AA minimum.`,
        fix: "Add min-h-6 / min-w-6 or padding to reach >= 24x24px.",
      });
    }
    if (txt) {
      const fg = parseRgbColor(getComputedStyle(el).color);
      const bg = resolvedBgColor(el);
      if (fg && bg) {
        const l1 = Math.max(relLum(fg), relLum(bg));
        const l2 = Math.min(relLum(fg), relLum(bg));
        const ratio = (l1 + 0.05) / (l2 + 0.05);
        if (ratio < 4.5) {
          add({
            severity: "medium",
            category: "a11y",
            rule: "wcag-1.4.3-contrast",
            title: `Low contrast ${ratio.toFixed(2)}:1 (min 4.5:1)`,
            selector: cssSelector(el),
            detail: `'${txt.slice(0, 28)}' measured ${ratio.toFixed(2)}:1.`,
            fix: "Adjust text or background color to reach >= 4.5:1.",
          });
        }
      }
    }
  }

  let high = 0;
  let medium = 0;
  let crash = false;
  for (const f of findings) {
    if (f.category === "runtime" || f.category === "network") {crash = true;}
    if (f.severity === "high") {high += 1;}
    else {medium += 1;}
  }
  const score = Math.max(0, Math.min(100, 100 - high * 25 - medium * 8));
  const grade: SporeScoutReport["grade"] =
    crash || score < 50 ? "F" : high > 0 || medium > 5 ? "D" : medium > 2 ? "C" : medium > 0 ? "B" : "A";

  return {
    ok: true,
    zeroInference: true,
    box,
    engine: "workbench-dom-sensor",
    grade,
    score,
    summary: { grade, score, high, medium, total: findings.length },
    findings,
    durationMs: Math.max(0, Math.round(performance.now() - startedAt)),
  };
}

function escapeText(v: string): string {
  return String(v || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export const SporeScoutMount = Mount.make(
  "SporeScoutMount",
  { args: { box: Schema.String, owner: Schema.String } },
  (node: HTMLElement, args) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const shellRoot = node.closest<HTMLElement>("[data-spore-shell]") || document.documentElement;
        let latestReport: SporeScoutReport | null = null;
        let iframeReport: SporeScoutReport | null = null;
        let serverReport: SporeScoutReport | null = null;
        let serverLoading = false;

        const updateBadge = (rep: SporeScoutReport) => {
          const btn = shellRoot.querySelector<HTMLButtonElement>("#btn-shell-scout");
          if (!btn) {return;}
          const dot = btn.querySelector<HTMLElement>("[data-scout-dot]");
          const lbl = btn.querySelector<HTMLElement>("[data-scout-label]");
          if (lbl) {
            lbl.textContent = `Scout ${rep.grade} · ${rep.summary.total}`;
          }
          if (dot) {
            dot.className =
              rep.grade === "A"
                ? "w-1.5 h-1.5 rounded-full bg-[var(--sp-accent-dot)]"
                : rep.grade === "B" || rep.grade === "C"
                  ? "w-1.5 h-1.5 rounded-full bg-amber-500"
                  : "w-1.5 h-1.5 rounded-full bg-[var(--sp-danger)]";
          }
        };

        const activeReport = (): SporeScoutReport =>
          serverReport ||
          iframeReport ||
          latestReport ||
          runLocalDomScout(shellRoot.querySelector<HTMLElement>("[data-spore-stage]") || shellRoot, args.box);

        const renderModalContent = () => {
          const body = shellRoot.querySelector<HTMLElement>("#shell-scout-modal-body");
          if (!body) {return;}
          const rep = activeReport();
          const gradeTone =
            rep.grade === "A"
              ? "text-[var(--sp-accent)] border-[var(--sp-accent-border)] bg-[var(--sp-accent-tint)]"
              : rep.grade === "B" || rep.grade === "C"
                ? "text-amber-700 dark:text-amber-300 border-amber-500/35 bg-amber-500/10"
                : "text-[var(--sp-danger)] border-[var(--sp-danger-border)] bg-[var(--sp-danger-tint)]";

          const rows =
            rep.findings.length === 0
              ? `<div class="p-4 rounded-xl border border-[var(--sp-accent-border)] bg-[var(--sp-accent-tint)] text-xs text-[var(--sp-text)]">All deterministic checks passed — 0 runtime, layout, network, or WCAG 2.2 AA findings detected.</div>`
              : rep.findings
                  .map(
                    (f) =>
                      `<div class="p-3 rounded-lg border border-[var(--sp-hairline)] bg-[var(--sp-surface)] flex flex-col gap-1 text-xs">
                        <div class="flex items-center justify-between gap-2">
                          <span class="font-medium text-[var(--sp-text)]">${escapeText(f.title)}</span>
                          <span class="font-mono text-[10px] uppercase px-1.5 py-0.5 rounded border ${
                            f.severity === "high"
                              ? "border-[var(--sp-danger-border)] bg-[var(--sp-danger-tint)] text-[var(--sp-danger)]"
                              : "border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                          }">${escapeText(f.severity)} · ${escapeText(f.category)}</span>
                        </div>
                        <code class="text-[11px] font-mono text-[var(--sp-text-subtle)] break-all">${escapeText(f.selector)}</code>
                        <span class="text-[var(--sp-text-subtle)]">${escapeText(f.fix || f.detail)}</span>
                      </div>`
                  )
                  .join("");

          const scoutMeta = rep.scoutVersion
            ? ` · v${escapeText(rep.scoutVersion)}${rep.scoutLayers ? ` · ${rep.scoutLayers} layers` : ""}`
            : "";
          const reportLink = rep.reportUrl
            ? `<a id="link-scout-report" href="${escapeText(rep.reportUrl)}" target="_blank" rel="noopener noreferrer" class="sp-btn sp-btn-secondary sp-btn-xs">View Live Report ↗</a>`
            : `<span class="text-[11px] font-mono text-[var(--sp-accent)]">zero-inference</span>`;

          body.innerHTML = `<div class="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)]">
            <div class="flex items-center gap-3">
              <span class="inline-flex items-center justify-center w-9 h-9 rounded-lg border font-mono text-base font-semibold ${gradeTone}">${escapeText(rep.scoutGrade || rep.grade)}</span>
              <div class="flex flex-col">
                <span class="text-xs font-semibold text-[var(--sp-text)]">Score ${rep.score}/100 · ${rep.summary.total} issue${rep.summary.total === 1 ? "" : "s"}</span>
                <span class="text-[11px] font-mono text-[var(--sp-text-subtle)]">engine: ${escapeText(rep.engine)}${scoutMeta} · 0 LLM calls · ${rep.durationMs ?? 0}ms</span>
              </div>
            </div>
            ${reportLink}
          </div>
          <div class="flex flex-col gap-2 max-h-[300px] overflow-y-auto">${rows}</div>
          ${serverLoading ? `<div class="text-xs font-mono text-[var(--sp-text-subtle)]">Running live Scout scan POST /api/boxes/${escapeText(args.box)}/scout…</div>` : ""}`;
        };

        const runScan = () => {
          const target = shellRoot.querySelector<HTMLElement>("[data-spore-stage]") || shellRoot;
          latestReport = runLocalDomScout(target, args.box);
          updateBadge(iframeReport || latestReport);
          const modal = shellRoot.querySelector<HTMLElement>("#shell-scout-modal");
          if (modal && !modal.classList.contains("hidden")) {
            renderModalContent();
          }
        };

        const openModal = () => {
          runScan();
          const modal = shellRoot.querySelector<HTMLElement>("#shell-scout-modal");
          if (modal) {
            modal.classList.remove("hidden");
            renderModalContent();
          }
        };

        const closeModal = () => {
          const modal = shellRoot.querySelector<HTMLElement>("#shell-scout-modal");
          if (modal) {modal.classList.add("hidden");}
        };

        const onClick = (ev: MouseEvent) => {
          const el = ev.target as HTMLElement | null;
          if (!el) {return;}
          if (el.closest("#btn-shell-scout")) {
            const modal = shellRoot.querySelector<HTMLElement>("#shell-scout-modal");
            if (modal && !modal.classList.contains("hidden")) {closeModal();}
            else {openModal();}
            return;
          }
          if (el.closest("[data-scout-close]")) {
            closeModal();
            return;
          }
          if (el.closest("#btn-scout-rescan")) {
            serverReport = null;
            runScan();
            const iframe = shellRoot.querySelector<HTMLIFrameElement>("iframe[src*='scout=1']");
            if (iframe?.contentWindow) {
              iframe.contentWindow.postMessage({ type: "spore:scout:rescan" }, "*");
            }
            return;
          }
          if (el.closest("#btn-scout-server")) {
            if (serverLoading) {return;}
            serverLoading = true;
            renderModalContent();
            const ownerQuery = args.owner ? `?owner=${encodeURIComponent(args.owner)}` : "";
            void fetch(`/api/boxes/${encodeURIComponent(args.box)}/scout${ownerQuery}`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ box: args.box, owner: args.owner, refresh: true }),
            })
              .then((r) => r.json())
              .then((data) => {
                if (data && typeof data === "object" && "grade" in data) {
                  serverReport = data as SporeScoutReport;
                  updateBadge(serverReport);
                }
              })
              .catch(() => {})
              .finally(() => {
                serverLoading = false;
                renderModalContent();
              });
            return;
          }
          if (el.closest("#btn-scout-copy")) {
            const btn = shellRoot.querySelector<HTMLButtonElement>("#btn-scout-copy");
            const payload = JSON.stringify(activeReport(), null, 2);
            void navigator.clipboard?.writeText(payload).catch(() => {});
            if (btn) {
              btn.textContent = "Copied ✓";
              setTimeout(() => {
                btn.textContent = "Copy JSON";
              }, 1400);
            }
          }
        };

        const onMessage = (ev: MessageEvent) => {
          const d = ev.data as {
            type?: string;
            box?: string;
            reqId?: string;
            cmd?: string;
            timeoutMs?: number;
            report?: SporeScoutReport;
          } | null;
          if (!d) {return;}
          if (d.type === "spore:preview:exec" && typeof d.reqId === "string" && d.reqId) {
            const iframe = shellRoot.querySelector<HTMLIFrameElement>("iframe[src*='scout=1']");
            if (!iframe?.contentWindow || ev.source !== iframe.contentWindow) {return;}
            const reqId = d.reqId;
            const cmd = typeof d.cmd === "string" ? d.cmd.trim() : "";
            const timeoutMs = typeof d.timeoutMs === "number" ? d.timeoutMs : undefined;
            const targetWin = iframe.contentWindow;
            const reply = (status: number, body: unknown) => {
              targetWin.postMessage({ type: "spore:preview:exec:result", reqId, status, body }, "*");
            };
            if (!cmd) {
              reply(400, { ok: false, error: "cmd is required" });
              return;
            }
            const qs = new URLSearchParams({ box: args.box });
            if (args.owner) {qs.set("owner", args.owner);}
            void fetch(`/api/exec?${qs.toString()}`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ cmd, ...(timeoutMs ? { timeoutMs } : {}) }),
            })
              .then(async (res) => {
                if (res.status === 401) {
                  const demoRes = await fetch("/api/preview/demo-exec", {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({
                      box: args.box,
                      owner: args.owner,
                      cmd,
                      ...(timeoutMs ? { timeoutMs } : {}),
                    }),
                  });
                  const demoBody = await demoRes.json().catch(() => ({ ok: false, error: `HTTP ${demoRes.status}` }));
                  reply(demoRes.status, demoBody);
                  return;
                }
                const body = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
                reply(res.status, body);
              })
              .catch((err) => {
                reply(502, { ok: false, error: err instanceof Error ? err.message : String(err) });
              });
            return;
          }
          if (d.type !== "spore:scout" || !d.report) {return;}
          if (d.box && d.box !== args.box) {return;}
          iframeReport = d.report;
          updateBadge(d.report);
          const modal = shellRoot.querySelector<HTMLElement>("#shell-scout-modal");
          if (modal && !modal.classList.contains("hidden")) {
            renderModalContent();
          }
        };

        const onKey = (ev: KeyboardEvent) => {
          if (ev.key === "Escape") {closeModal();}
        };

        shellRoot.addEventListener("click", onClick);
        window.addEventListener("message", onMessage);
        window.addEventListener("keydown", onKey);
        const initialTimer = window.setTimeout(runScan, 550);

        return () => {
          window.clearTimeout(initialTimer);
          shellRoot.removeEventListener("click", onClick);
          window.removeEventListener("message", onMessage);
          window.removeEventListener("keydown", onKey);
        };
      }),
      (stop) => Effect.sync(stop)
    ).pipe(Effect.as(Component.noop))
);
