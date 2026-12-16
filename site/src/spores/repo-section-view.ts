import type { Html } from "effect/ui/html";
import type { RepoSectionRoute } from "../../../shared/canonical-route.mjs";
import { buildFileRoute, repoPath, repoSectionPath } from "../../../shared/canonical-route.mjs";

export interface RepoSectionBootData {
  readonly route: RepoSectionRoute;
  readonly canonicalPath: string;
  readonly owner: string;
  readonly name: string;
  readonly kind: string;
  readonly commits?: ReadonlyArray<{ readonly sha: string; readonly shortSha: string; readonly author: string; readonly message: string; readonly parents: ReadonlyArray<string> }>;
  readonly commit?: { readonly parents: ReadonlyArray<string>; readonly sha: string; readonly shortSha: string; readonly author: string; readonly message: string; readonly changed: ReadonlyArray<{ readonly path: string; readonly status: string; readonly size: number }> };
  readonly changed?: ReadonlyArray<{path:string;status:string;size:number}>;
  readonly canCheck?: boolean;
  readonly policy?: {headOid:string;state:string;checked:string;valid:boolean;zero:boolean;pending:number|null}|null;
  readonly comparisonError?: string;
  readonly mergeBase?: string;
  readonly overlap?: ReadonlyArray<string>;
  readonly baseOid?: string | null;
  readonly headOid?: string | null;
  readonly items?: ReadonlyArray<Record<string, unknown>>;
  readonly item?: Record<string, unknown> | null;
  readonly snapshots?: ReadonlyArray<Record<string, unknown>>;
  readonly outcome?: {traceId:string;verdict:string;gate:string|null}|null;
  readonly traces?: ReadonlyArray<Record<string, unknown>>;
  readonly runs?: ReadonlyArray<Record<string, unknown>>;
  readonly stepIndex?: number | null;
  readonly bundle?: Record<string, unknown> | null;
}

export function renderRepoSectionView<M>(
  h: Html.H<M>,
  data: RepoSectionBootData,
  noopMsg: M
) {
  const { owner, name, route } = data;
  const base = repoPath(owner, name);
  const navLinks: ReadonlyArray<{ label: string; href: string; active: boolean }> = [
    { label: "Workspace", href: `${base}/files`, active: false },
    { label: "Commits", href: `${base}/commits`, active: route.kind === "commits" || route.kind === "commit" },
    { label: "Compare", href: `${base}/compare`, active: route.kind === "compare" },
    { label: "Pulls", href: `${base}/pulls`, active: route.kind === "pulls" || route.kind === "pull_new" || route.kind === "pull" },
    { label: "Issues", href: `${base}/issues`, active: route.kind === "issues" || route.kind === "issue" },
    { label: "Releases", href: `${base}/releases`, active: route.kind === "releases" || route.kind === "release" },
    { label: "Snapshots", href: `${base}/snapshots`, active: route.kind === "snapshots" },
    { label: "Runs", href: `${base}/runs`, active: route.kind === "runs" },
    { label: "Traces", href: `${base}/traces`, active: route.kind === "traces" },
    { label: "Replay", href: `${base}/replay`, active: route.kind === "replay" },
    { label: "Proofs", href: `${base}/proofs`, active: route.kind === "proofs" },
  ];

  const header = h.header.class("border-b border-[var(--sp-hairline)] pb-4 mb-6 flex flex-col gap-3").children(
    h.div.class("flex flex-wrap items-center justify-between gap-2").children(
      h.div.class("flex items-center gap-2 text-sm font-mono").children(
        h.a.attr("href", `/${encodeURIComponent(owner)}`).class("text-[var(--sp-text-muted)] hover:underline").children(owner),
        h.span.children("/"),
        h.a.attr("href", base).class("font-semibold hover:underline").children(name)
      ),
      h.span.class("text-xs font-mono text-[var(--sp-text-muted)]").children("Read-only inspection · no auto-execution")
    ),
    h.nav.attr("aria-label", "Repository sections").class("flex flex-wrap gap-2 text-xs font-mono").children(
      ...navLinks.map((n) =>
        h.a
          .attr("href", n.href)
          .class(
            n.active
              ? "px-2.5 py-1 rounded bg-[var(--sp-accent)] text-white no-underline"
              : "px-2.5 py-1 rounded border border-[var(--sp-hairline)] text-[var(--sp-text)] hover:bg-[var(--sp-recessed)] no-underline"
          )
          .children(n.label)
      )
    )
  );

  const renderBody = () => {
    if (route.kind === "commits") {
      const commits = data.commits ?? [];
      return h.section.class("flex flex-col gap-3").children(
        h.h1.class("text-lg font-semibold").children(`Commits (${route.ref})`),
        commits.length === 0
          ? h.p.class("text-sm text-[var(--sp-text-muted)]").children("No commits found for this ref.")
          : h.ul.class("divide-y divide-[var(--sp-hairline)] border border-[var(--sp-hairline)] rounded").children(
              ...commits.map((c) =>
                h.li.key(c.sha).class("p-3 flex flex-wrap items-center justify-between gap-2 text-sm").children(
                  h.div.class("min-w-0").children(
                    h.a.attr("href", `${base}/commit/${encodeURIComponent(c.sha)}`).class("font-medium hover:underline block truncate").children(c.message || "(no message)"),
                    h.span.class("text-xs text-[var(--sp-text-muted)] font-mono").children(c.author || "unknown")
                  ),
                  h.a.attr("href", `${base}/commit/${encodeURIComponent(c.sha)}`).class("text-xs font-mono px-2 py-1 rounded border border-[var(--sp-hairline)]").children(c.shortSha)
                )
              )
            )
      );
    }

    if (route.kind === "commit" && data.commit) {
      const c = data.commit;
      return h.section.class("flex flex-col gap-4").children(
        h.h1.class("text-lg font-semibold").children(c.message || c.shortSha),
        h.div.class("text-xs font-mono break-all text-[var(--sp-text-muted)]").children(`${c.sha} · ${c.author}`),
        h.h2.class("text-sm font-semibold mt-2").children(`Changed files (${c.changed.length})`),
        h.ul.class("divide-y divide-[var(--sp-hairline)] border border-[var(--sp-hairline)] rounded font-mono text-xs").children(
          ...c.changed.map((f) =>
            h.li.key(f.path).class("p-2.5 flex items-center justify-between gap-2").children(
              h.a.attr("href", buildFileRoute({owner,name,view:"blob",ref:f.status === "deleted" ? c.parents[0] : c.sha,filePath:f.path})).class("hover:underline break-all").children(f.path),
              h.span.class("text-[var(--sp-text-muted)]").children(`${f.status} · ${f.size} B`)
            )
          )
        )
      );
    }

    const comparison = (tab:string) => {
      const policy=data.policy;
      const checks=tab==="checks" ? [
        h.h2.class("font-semibold").children("Rail · static policy"),
        h.a.class("font-mono text-xs underline").attr("href",`${base}/commit/${data.headOid}`).children(String(data.headOid)),
        ...(policy ? [
          h.p.children(`Static policy: ${policy.state} · ${policy.checked}`),
          h.p.children(`Rail configuration: ${policy.valid ? "valid" : "invalid"} · Zero containers: ${policy.zero ? "passed" : "failed"}`),
          ...(policy.pending ? [h.p.children(`Configured commands not run: ${policy.pending}`)] : []),
        ] : [h.p.children("No static policy result for this head.")]),
        h.p.children("These checks inspect Git files only. No build, command execution, or external CI result is implied."),
        ...(data.canCheck ? [h.button.attr("type","button").class("sp-btn sp-btn-secondary justify-self-start")
          .on("click",()=>{
            if (!window.confirm(`Check Rail configuration and container policy for ${data.headOid}? No project code will run.`)) {return noopMsg;}
            void fetch(`/api/collab${data.canonicalPath}`,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({headOid:data.headOid})})
              .then(r=>{if (r.status===201) {location.reload();} else {window.alert(r.status===409 ? "The head changed. Reload before checking." : "Could not record checks.");}})
              .catch(()=>window.alert("Checks unavailable."));
            return noopMsg;
          }).children("Run static checks")] : []),
      ] : [];
      if (data.comparisonError) {return h.section.class("grid gap-3 break-all").children(h.p.children(data.comparisonError),...checks);}
      const changed = data.changed ?? [], commits = data.commits ?? [];
      return h.section.class("grid min-w-0 gap-3 break-all").children(
        h.p.class("font-mono text-xs").children(`Base ${data.baseOid?.slice(0,8)} · merge base ${data.mergeBase?.slice(0,8)} · head ${data.headOid?.slice(0,8)}`),
        ...(tab === "checks" ? [h.h2.children("Git checks"),
          h.p.children(`Shared ancestor: ${data.mergeBase}`),
          h.p.children(`Paths edited on both sides: ${data.overlap?.length ?? 0}`),
          h.ul.children(...(data.overlap ?? []).map(path=>h.li.key(path).children(path))),
          h.p.children("Path overlap is not a merge conflict test."),...checks] : []),
        ...(tab === "all" || tab === "files" ? [h.h2.children(`Changed files (${changed.length})`),
          h.ul.children(...changed.map(f=>h.li.key(f.path).children(
            h.a.class("underline break-all").attr("href",buildFileRoute({owner,name,view:"blob",ref:(f.status === "deleted" ? data.mergeBase : data.headOid)!,filePath:f.path})).children(f.path),
            h.span.children(` · ${f.status} · ${f.size} B`))))] : []),
        ...(tab === "all" || tab === "commits" ? [h.h2.children(`Head-only commits (${commits.length})`),
          h.ul.children(...commits.map(c=>h.li.key(c.sha).children(h.a.class("underline").attr("href",`${base}/commit/${c.sha}`).children(`${c.shortSha} · ${c.message}`))))] : [])
      );
    };
    if (route.kind === "compare") {
      return h.section.class("grid gap-4").children(
        h.h1.children("Compare revisions"),
        h.form.class("flex flex-wrap gap-3").on("submit",()=>{
          const from = (document.getElementById("compare-base") as HTMLInputElement).value.trim();
          const to = (document.getElementById("compare-head") as HTMLInputElement).value.trim();
          if (from && to) {location.assign(repoSectionPath({...route,base:from,head:to}));}
          return noopMsg;
        },{preventDefault:true}).children(
          h.input.id("compare-base").attr("aria-label","Base revision").attr("value",route.base),
          h.input.id("compare-head").attr("aria-label","Head revision").attr("placeholder","Branch, tag or SHA").attr("value",route.head),
          h.button.attr("type","submit").class("sp-btn sp-btn-primary").children("Compare")),
        ...(route.head ? [comparison("all")] : [])
      );
    }

    if (route.kind === "pulls" || route.kind === "issues" || route.kind === "releases") {
      const singular = route.kind === "pulls" ? "pull" : route.kind === "issues" ? "issue" : "release";
      const items = data.items ?? [];
      return h.section.class("flex flex-col gap-4").children(
        h.div.class("flex items-center justify-between gap-2").children(
          h.h1.class("text-lg font-semibold capitalize").children(route.kind),
          route.kind === "pulls"
            ? h.a.attr("href", `${base}/pulls/new`).class("sp-btn sp-btn-primary sp-btn-sm no-underline").children("New pull request")
            : h.span.class("text-xs font-mono text-[var(--sp-text-muted)]").children(`${items.length} item(s)`)
        ),
        route.kind === "pulls" ? h.span.children("") : h.div.class("p-3 border border-[var(--sp-hairline)] rounded flex flex-col gap-2 bg-[var(--sp-recessed)]").children(
          h.input.id("collab-title").attr("type", "text").attr("aria-label",`New ${singular} title`).attr("placeholder", `New ${singular} title…`).class("px-2.5 py-1.5 text-sm rounded border border-[var(--sp-hairline)] bg-[var(--sp-bg)]"),
          h.textarea.id("collab-body").attr("aria-label","Description").attr("placeholder", "Description…").class("px-2.5 py-1.5 text-sm rounded border border-[var(--sp-hairline)] bg-[var(--sp-bg)] min-h-[64px]"),
          h.button.attr("type", "button").class("sp-btn sp-btn-primary sp-btn-sm self-start")
            .on("click", () => {
              const title = (document.getElementById("collab-title") as HTMLInputElement | null)?.value?.trim() || "";
              const body = (document.getElementById("collab-body") as HTMLTextAreaElement | null)?.value || "";
              if (!title) {return noopMsg;}
              fetch(`/api/collab/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ kind: singular, title, body, tag: singular === "release" ? title : "" }),
              }).then((r) => { if (r.ok) {location.reload();} }).catch(() => {});
              return noopMsg;
            })
            .children(`Create ${singular}`)
        ),
        items.length === 0
          ? h.p.class("text-sm text-[var(--sp-text-muted)]").children(`No ${route.kind} yet.`)
          : h.ul.class("divide-y divide-[var(--sp-hairline)] border border-[var(--sp-hairline)] rounded").children(
              ...items.map((it) => {
                const id = String(route.kind === "releases" ? (it.tag || it.id) : it.id);
                const href = `${base}/${route.kind}/${encodeURIComponent(id)}`;
                return h.li.key(id).class("p-3 flex items-center justify-between gap-2 text-sm").children(
                  h.a.attr("href", href).class("font-medium hover:underline").children(String(it.title || `#${id}`)),
                  h.span.class("text-xs font-mono text-[var(--sp-text-muted)]").children(String(it.status || "open"))
                );
              })
            )
      );
    }

    if (route.kind === "pull_new") {
      return h.section.class("flex flex-col gap-3 max-w-xl").children(
        h.h1.class("text-lg font-semibold").children("New pull request"),
        h.input.id("pr-base").attr("type", "text").attr("value", "HEAD").attr("placeholder", "Base branch").class("px-2.5 py-1.5 text-sm font-mono rounded border border-[var(--sp-hairline)]"),
        h.input.id("pr-head").attr("type", "text").attr("placeholder", "Head branch").class("px-2.5 py-1.5 text-sm font-mono rounded border border-[var(--sp-hairline)]"),
        h.input.id("pr-title").attr("type", "text").attr("placeholder", "Title").class("px-2.5 py-1.5 text-sm rounded border border-[var(--sp-hairline)]"),
        h.textarea.id("pr-body").attr("placeholder", "Description").class("px-2.5 py-1.5 text-sm rounded border border-[var(--sp-hairline)] min-h-[100px]"),
        h.button.attr("type", "button").class("sp-btn sp-btn-primary sp-btn-sm self-start")
          .on("click", () => {
            const baseRef = (document.getElementById("pr-base") as HTMLInputElement | null)?.value?.trim() || "HEAD";
            const headRef = (document.getElementById("pr-head") as HTMLInputElement | null)?.value?.trim() || "";
            const title = (document.getElementById("pr-title") as HTMLInputElement | null)?.value?.trim() || "";
            const body = (document.getElementById("pr-body") as HTMLTextAreaElement | null)?.value || "";
            if (!title) {return noopMsg;}
            fetch(`/api/collab/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ kind: "pull", title, body, baseRef, headRef }),
            }).then(async (r) => {
              if (r.ok) {
                const j = await r.json() as { id?: number };
                location.assign(`${base}/pulls/${j.id || ""}`);
              }
            }).catch(() => {});
            return noopMsg;
          })
          .children("Open pull request")
      );
    }

    if ((route.kind === "pull" || route.kind === "issue" || route.kind === "release") && data.item) {
      const it = data.item;
      return h.section.class("flex flex-col gap-4").children(
        h.h1.class("text-lg font-semibold").children(String(it.title || "")),
        h.div.class("text-xs font-mono text-[var(--sp-text-muted)]").children(
          `Status: ${String(it.status || "open")} · Created: ${String(it.createdAt || "")}`
        ),
        ...(route.kind === "pull" ? [
          h.nav.class("flex gap-3 text-xs font-mono border-b border-[var(--sp-hairline)] pb-2").children(
            ...(["overview", "files", "commits", "checks"] as const).map((tab) =>
              h.a
                .attr("href", repoSectionPath({ kind: "pull", owner, name, id: route.id, tab }))
                .class(route.tab === tab ? "font-bold underline" : "text-[var(--sp-text-muted)] hover:underline")
                .children(tab)
            )
          ),
        ] : []),
        route.kind === "pull" && route.tab !== "overview" ? comparison(route.tab) : h.p.class("text-sm whitespace-pre-wrap").children(String(it.body || "No description."))
      );
    }

    if ((route.kind === "snapshots" || route.kind === "runs" || route.kind === "traces") && data.item) {
      return h.section.children(
        h.h1.class("break-all").children(`${route.kind} · ${route.id}`),
        ...(route.kind === "traces" && typeof data.item.receiptRun === "string" ? [
          h.a.class("underline").attr("href",repoSectionPath({kind:"runs",owner,name,id:data.item.receiptRun,tab:"receipts"})).children("Inspect signed execution receipt"),
          h.p.children("The trace records the outcome after any gate checks. The receipt describes execution before those checks.")
        ] : []),
        ...(route.kind === "runs" ? [
          h.nav.attr("aria-label","Run inspection").class("flex flex-wrap gap-3 my-4").children(
            ...([undefined,"logs","receipts"] as const).map(tab=>h.a.attr("href",repoSectionPath({...route,tab})).class(route.tab === tab ? "font-bold underline" : "underline").children(tab ?? "overview")),
            ...(route.tab === "receipts" && typeof data.item.entryHash === "string" ? [
              h.a.attr("href",repoSectionPath({kind:"proofs",owner,name,id:data.item.entryHash})).children("Inspect proof")
            ] : []),
            h.a.attr("href",repoSectionPath({kind:"replay",owner,name,id:route.id,step:0})).children("Replay recorded events")
          ),
          data.outcome ? h.div.class("my-3").children(
            h.strong.children(data.outcome.verdict==="rolled_back" ? "Workspace rolled back" : `Execution: ${data.outcome.verdict}`),
            h.span.children(data.outcome.gate ? ` · Semguard ${data.outcome.gate} · ` : " · "),
            h.a.class("underline").attr("href",repoSectionPath({kind:"traces",owner,name,id:data.outcome.traceId})).children("Inspect outcome trace"),
            data.outcome.gate ? h.p.children("The signed receipt predates this gate. The outcome is recorded separately, not signed by that receipt.") : h.span.children("")
          ) : h.p.children("No linked outcome trace recorded."),
          h.p.children(route.tab === "logs" ? "Recorded kernel and exit events. Command output is not retained here." : route.tab === "receipts" ? "Signed receipt metadata. Command and path details omitted." : "Recorded execution summary")
        ] : []),
        h.pre.class("overflow-auto text-xs p-3").children(JSON.stringify(data.item,null,2))
      );
    }
    if (route.kind === "snapshots") {
      const snaps = data.snapshots ?? [];
      return h.section.class("flex flex-col gap-3").children(
        h.h1.class("text-lg font-semibold").children("Durable Snapshots"),
        snaps.length === 0
          ? h.p.class("text-sm text-[var(--sp-text-muted)]").children("No snapshots recorded yet.")
          : h.ul.class("divide-y divide-[var(--sp-hairline)] border border-[var(--sp-hairline)] rounded font-mono text-xs").children(
              ...snaps.map((sn, idx) => {
                const sid = String(sn.id || sn.sha256 || idx);
                return h.li.key(sid).class("p-3 flex items-center justify-between gap-2").children(
                  h.a.attr("href", `${base}/snapshots/${encodeURIComponent(sid)}`).children(`Generation ${sid}`),
                  h.span.class("text-[var(--sp-text-muted)]").children(String(sn.createdAt || sn.ts || "saved"))
                );
              })
            )
      );
    }

    if (route.kind === "replay") {
      const traces = data.traces ?? [];
      const idx = data.stepIndex ?? 0;
      const cur = traces[idx] ?? null;
      const prevHref = idx > 0 ? repoSectionPath({ ...route, step: idx - 1 }) : null;
      const nextHref = idx + 1 < traces.length ? repoSectionPath({ ...route, step: idx + 1 }) : null;
      return h.section.class("flex flex-col gap-4").children(
        h.h1.class("text-lg font-semibold").children(`Replay (${traces.length} steps)`),
        h.div.class("flex items-center gap-3 text-xs font-mono").children(
          ...(prevHref ? [h.a.attr("href", prevHref).class("sp-btn sp-btn-secondary sp-btn-xs no-underline").children("← Prev step")] : []),
          h.span.children(`Step ${traces.length ? idx + 1 : 0} / ${traces.length}`),
          ...(nextHref ? [h.a.attr("href", nextHref).class("sp-btn sp-btn-secondary sp-btn-xs no-underline").children("Next step →")] : [])
        ),
        cur
          ? h.pre.class("p-3 rounded border border-[var(--sp-hairline)] bg-[var(--sp-recessed)] text-xs font-mono overflow-auto").children(JSON.stringify(cur, null, 2))
          : h.p.class("text-sm text-[var(--sp-text-muted)]").children("No recorded steps to replay.")
      );
    }

    if (route.kind === "runs" || route.kind === "traces") {
      const list = (route.kind === "runs" ? data.runs : data.traces) ?? [];
      return h.section.class("flex flex-col gap-3").children(
        h.h1.class("text-lg font-semibold capitalize").children(route.kind),
        list.length === 0
          ? h.p.class("text-sm text-[var(--sp-text-muted)]").children(`No ${route.kind} recorded yet.`)
          : h.ul.class("divide-y divide-[var(--sp-hairline)] border border-[var(--sp-hairline)] rounded font-mono text-xs").children(
              ...list.slice(0, 60).map((t, i) => {
                const tid = String(t.id || t.ts || i);
                return h.li.key(tid).class("p-2.5 flex items-center justify-between gap-2").children(
                  h.a.attr("href", `${base}/${route.kind}/${encodeURIComponent(tid)}`).class("truncate hover:underline").children(String(t.cmd || t.command || t.tool || t.kind || tid)),
                  h.span.class("text-[var(--sp-text-muted)]").children(String(t.ts || t.durationMs || ""))
                );
              })
            )
      );
    }

    if (route.kind === "proofs") {
      if (data.bundle) {
        return h.section.class("flex flex-col gap-3").children(
          h.h1.class("text-lg font-semibold break-all").children(`Proof ${route.id || ""}`),
          h.p.children("Receipt hash, Ed25519 signature and immediate predecessor checked. This does not verify the full chain or rerun the command."),
          h.a.class("underline").attr("href",repoSectionPath({kind:"runs",owner,name,id:String(data.bundle.runId),tab:"receipts"})).children("View run receipt"),
          h.pre.class("p-3 rounded border border-[var(--sp-hairline)] bg-[var(--sp-recessed)] text-xs font-mono overflow-auto").children(JSON.stringify(data.bundle, null, 2))
        );
      }
      const items = data.items ?? [];
      return h.section.class("flex flex-col gap-3").children(
        h.h1.class("text-lg font-semibold").children("Proofs"),
        items.length === 0
          ? h.p.class("text-sm text-[var(--sp-text-muted)]").children("No proofs recorded for this repository.")
          : h.ul.class("divide-y divide-[var(--sp-hairline)] border border-[var(--sp-hairline)] rounded font-mono text-xs").children(
              ...items.map((it) =>
                h.li.key(String(it.id)).class("p-2.5").children(
                  h.a.attr("href", repoSectionPath({kind:"proofs",owner,name,id:String(it.id)})).children(String(it.title || it.id))
                )
              )
            )
      );
    }

    return h.p.class("text-sm text-[var(--sp-text-muted)]").children("Not found.");
  };

  return h.main.class("max-w-6xl mx-auto p-5 min-w-0").children(header, renderBody());
}
