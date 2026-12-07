import type * as Html from "effect/ui/html/Html";

export interface V8SidecarState {
  readonly preset: string;
  readonly code: string;
  readonly running: boolean;
  readonly error: string | null;
  readonly wallMs: number | null;
  readonly speedupX: number | null;
  readonly v8: {
    readonly ok: boolean;
    readonly loaderBound?: boolean;
    readonly isolateId?: string;
    readonly isolateMs?: number;
    readonly hostWallMs?: number;
    readonly value?: unknown;
    readonly error?: string;
  } | null;
  readonly qjs: {
    readonly ok: boolean;
    readonly guestWallMs?: number;
    readonly qjsMs?: number | null;
    readonly value?: unknown;
  } | null;
}

const DEFAULT_V8_CODE = `const N = 250000;
const flags = new Uint8Array(N + 1);
let count = 0;
for (let i = 2; i <= N; i++) {
  if (!flags[i]) {
    count++;
    for (let j = i * 2; j <= N; j += i) flags[j] = 1;
  }
}
return { n: N, primes: count };`;

export const INITIAL_V8SIDECAR_STATE: V8SidecarState = {
  preset: "sieve",
  code: DEFAULT_V8_CODE,
  running: false,
  error: null,
  wallMs: null,
  speedupX: null,
  v8: null,
  qjs: null,
};

const PRESETS: ReadonlyArray<{ id: string; label: string; code: string }> = [
  { id: "sieve", label: "Prime Sieve (N=250k)", code: DEFAULT_V8_CODE },
  {
    id: "json",
    label: "10k JSON Aggregation",
    code: `let sum = 0;
const groups = Object.create(null);
for (let i = 0; i < 10000; i++) {
  const k = "k" + (i % 16);
  const v = (i * 31) % 997;
  groups[k] = (groups[k] || 0) + v;
  sum += v;
}
return { rows: 10000, sum, buckets: Object.keys(groups).length };`,
  },
  {
    id: "egress",
    label: "Zero-Egress Isolation Test",
    code: `try {
  const httpsPrefix = "https:" + String.fromCharCode(47, 47);
  await fetch(httpsPrefix + "example.com");
  return { networkBlocked: false };
} catch (err) {
  return { networkBlocked: true, error: String(err && err.message ? err.message : err) };
}`,
  },
];

export function renderV8SidecarStage<M>(
  h: Html.H<M>,
  st: V8SidecarState,
  opts: {
    onPreset: (preset: string, code: string) => M;
    onCodeChange: (value: string) => M;
    onRun: () => M;
  }
) {
  return h.div.class("flex flex-col gap-4").children(
    h.div
      .class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-4 flex flex-col gap-3")
      .children(
        h.div.class("flex flex-wrap items-center justify-between gap-2").children(
          h.div.class("flex flex-wrap items-center gap-1.5").children(
            ...PRESETS.map((pr) =>
              h.button
                .key(`v8p-${pr.id}`)
                .attr("type", "button")
                .class(
                  st.preset === pr.id
                    ? "px-2.5 py-1 text-xs font-mono font-semibold bg-[#15803d] dark:bg-[#84ff4e] text-white dark:text-[#070b08] cursor-pointer"
                    : "px-2.5 py-1 text-xs font-mono border border-[#cdd7c9] dark:border-[#1e3024] hover:border-[#16a34a] cursor-pointer"
                )
                .on("click", opts.onPreset(pr.id, pr.code))
                .children(pr.label)
            )
          ),
          h.button
            .id("btn-v8-run")
            .attr("type", "button")
            .attr("disabled", st.running ? "true" : undefined)
            .class("px-4 py-1.5 text-xs font-semibold bg-[#15803d] dark:bg-[#84ff4e] text-white dark:text-[#070b08] disabled:opacity-50 cursor-pointer")
            .on("click", opts.onRun())
            .children(st.running ? "Running V8 + QuickJS…" : "Run in /mnt/v8 Sidecar →")
        ),
        h.textarea
          .attr("aria-label", "v8 code input")
          .id("v8-code-input")
          .attr("rows", "6")
          .prop("value", st.code)
          .on("input", (ev) => opts.onCodeChange(ev.value))
          .class(
            "w-full p-3 text-xs font-mono bg-[#f5f7f3] dark:bg-[#070b08] border border-[#cdd7c9] dark:border-[#1e3024] focus:outline-none focus:border-[#16a34a]"
          ),
        st.error
          ? h.div.class("p-2.5 text-xs font-mono bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-300").children(st.error)
          : h.span.class("hidden").children("")
      ),

    st.v8
      ? h.div.class("grid grid-cols-1 md:grid-cols-2 gap-3 font-mono text-xs").children(
          h.div.class("border border-[#16a34a]/50 bg-[#070b08] text-[#ecfdf2] p-4 flex flex-col gap-2").children(
            h.div.class("flex items-center justify-between text-[11px]").children(
              h.span.class("font-bold text-[#84ff4e]").children("V8 JIT SIDECAR (env.LOADER)"),
              h.span.class("text-[#8aa391]").children(
                `${st.v8.isolateMs ?? 0}ms isolate · globalOutbound: null`
              )
            ),
            h.pre.class("text-[11px] text-[#dcfce7] overflow-x-auto m-0").children(
              JSON.stringify(st.v8.value ?? { error: st.v8.error }, null, 2)
            )
          ),
          st.qjs
            ? h.div.class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-4 flex flex-col gap-2").children(
                h.div.class("flex items-center justify-between text-[11px]").children(
                  h.span.class("font-bold").children("GUEST LINUX 7.3 QUICKJS (jit: false)"),
                  h.span.class("text-[#15803d] dark:text-[#84ff4e] font-bold").children(
                    st.speedupX !== null ? `${st.qjs.qjsMs ?? 0}ms (${st.speedupX}× slower)` : `${st.qjs.qjsMs ?? 0}ms`
                  )
                ),
                h.pre.class("text-[11px] text-[#4e6154] dark:text-[#8aa391] overflow-x-auto m-0").children(
                  JSON.stringify(st.qjs.value, null, 2)
                )
              )
            : h.div.class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-4 flex flex-col gap-1.5").children(
                h.span.class("font-bold text-[11px]").children("ISOLATION GUARANTEE"),
                h.span.class("text-[11px] text-[#4e6154] dark:text-[#8aa391]").children(
                  "Dynamic Worker Loader isolates run with globalOutbound: null — zero network egress, zero containers, 0 extra OAuth scopes."
                )
              )
        )
      : h.div
          .class("border border-dashed border-[#cdd7c9] dark:border-[#1e3024] p-6 text-center text-xs font-mono text-[#556158] dark:text-[#8aa391]")
          .children("Offload CPU-heavy JS directly from a 64 MiB jit:false Linux guest into an ephemeral Cloudflare Dynamic V8 Isolate (env.LOADER) with globalOutbound: null.")
  );
}
