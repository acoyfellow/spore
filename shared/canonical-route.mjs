export const RESERVED_OWNERS = new Set([
  "api",
  "apps",
  "app",
  "previews",
  "ws",
  "git",
  "live",
  "labs",
  "box",
  "repo",
  "docs",
  "assets",
  "brand",
  "u",
  "p",
  "auth",
  "mcp",
  "bench",
  "fonts",
  "admin",
  "sketch",
  "pi",
  "demo",
  "explore",
  "new",
  "account",
  "settings",
  "embed",
  "og",
  "preview",
  "cell",
  "offline",
  "spores",
  "workbench",
  "openapi.json",
  "robots.txt",
  "sitemap.xml",
  "llms.txt",
  "SKILL.md",
  "skill.md",
  "manifest.webmanifest",
  "favicon.svg",
  "favicon.ico",
  "favicon-32x32.png",
  "icon-192.png",
  "icon-512.png",
  "og.png",
]);

export const CANONICAL_LAB_IDS = new Set([
  "gui",
  "thesis",
  "timetravel",
  "tui",
  "multiplayer",
  "skin",
  "grounding",
  "semguard",
  "passport",
  "assay",
  "polyglot",
  "regret",
  "fault",
  "valkey",
  "heisen",
  "split",
  "detonate",
  "crash",
  "shed",
  "swarmfs",
  "llmfs",
  "tcc",
  "cadical",
  "nats",
  "xray",
  "redteamc",
  "synth",
  "kpatch",
  "savetree",
  "browserfs",
  "oscilloscope",
  "cam",
  "proof",
  "traces",
  "v8sidecar",
  "cell",
  "workflows",
  "memfs",
  "queues",
  "iceberg",
  "mailfs",
  "aigw",
  "grove",
  "ifcverify",
  "offline",
  "cffs",
  "mariovm",
  "xnu-edge",
  "killjoy",
  "heist-os",
  "cast-mario",
  "talkto",
  "train-do",
  "kernel3d",
  "universes",
  "splat",
  "world3d",
  "swarm3d",
  "circuit",
  "policy-circuit",
  "divergence",
]);

export function parseCanonicalProfileRoute(pathname) {
  const match = /^\/([a-z0-9][a-z0-9-]{1,31})\/?$/i.exec(String(pathname || ""));
  if (!match) {return null;}
  const handle = match[1].toLowerCase();
  if (RESERVED_OWNERS.has(handle)) {return null;}
  return { handle };
}

export function parseCanonicalOwnerRepoRoute(pathname) {
  const match = /^\/([a-z0-9][a-z0-9_-]{1,31})\/([a-z0-9][a-z0-9._-]{0,63})\/?$/i.exec(String(pathname || ""));
  if (!match) {return null;}
  const owner = match[1].toLowerCase();
  const name = match[2];
  if (RESERVED_OWNERS.has(owner)) {return null;}
  if (owner === "spore") {
    const lower = name.toLowerCase();
    if (CANONICAL_LAB_IDS.has(lower) || lower.startsWith("lab-") || lower.startsWith("starter-")) {
      return { owner, name, isLab: CANONICAL_LAB_IDS.has(lower) };
    }
    return null;
  }
  return { owner, name, isLab: false };
}

const fileViews = new Set(["tree", "blob", "edit", "raw", "blame"]);

function validSegment(part) {
  return Boolean(part) && part !== "." && part !== ".." && !part.includes("/") && !part.includes("\\") && !/\p{Cc}/u.test(part);
}

export function encodeRef(ref) {
  if (typeof ref !== "string" || !ref.split("/").every(validSegment)) {throw new TypeError("Invalid ref");}
  return encodeURIComponent(ref);
}

export function buildFileRoute({ owner, name, view, ref, filePath = "" }) {
  const root = `/${owner}/${name}`;
  const repo = parseCanonicalOwnerRepoRoute(root);
  const parts = filePath === "" && view === "tree" ? [] : filePath.split("/");
  if (!repo || repo.name !== name || !fileViews.has(view) || !parts.every(validSegment)) {
    throw new TypeError("Invalid file route");
  }
  return [`/${repo.owner}`, name, view, encodeRef(ref), ...parts.map(encodeURIComponent)].join("/");
}

export function parseFileRoute(pathname) {
  const [prefix, handle, name, view, encodedRef, ...parts] = pathname.split("/");
  if (prefix !== "" || !handle || !name || !fileViews.has(view) || !encodedRef) {return null;}
  const owner = handle.toLowerCase();
  try {
    const ref = decodeURIComponent(encodedRef);
    const segments = parts.map(decodeURIComponent);
    if (!segments.every(validSegment)) {return null;}
    const route = { owner, name, view, ref, filePath: segments.join("/") };
    buildFileRoute(route);
    return route;
  } catch {
    return null;
  }
}

export function parseCanonicalRepoBlobRoute(pathname) {
  const route = parseFileRoute(pathname);
  if (route?.view !== "blob") {return null;}
  const { owner, name, ref, filePath } = route;
  return { owner, name, ref, filePath, isLab: owner === "spore" && CANONICAL_LAB_IDS.has(name.toLowerCase()) };
}

export function parseMount(path) {
  const parts = path.split('/');
  const [prefix, kind, owner, name] = parts;
  if (prefix || parts.length < 5 || !['apps','live'].includes(kind)) {return null;}
  const repo = parseCanonicalOwnerRepoRoute(`/${owner}/${name}`);
  if (!repo) {return null;}
  return { kind, owner: repo.owner, name, subpath: '/' + parts.slice(4).join('/') };
}

export function mountPath(owner, name, kind = 'apps') {
  return `/${kind}/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/`;
}

export function parseGitRoute(path) {
  const match = /^\/([^/]+)\/([^/]+)\.git\/(info\/refs|git-upload-pack|git-receive-pack)$/.exec(path);
  if (!match) {return null;}
  const repo = parseCanonicalOwnerRepoRoute(`/${match[1]}/${match[2]}`);
  return repo ? { owner: repo.owner, name: repo.name, action: match[3] } : null;
}

function pick(params, key, choices) {
  const value = params.get(key);
  return choices.includes(value) ? value : choices[0];
}

export function profileQuery(search) {
  const params = new URLSearchParams(search);
  return {
    tab: pick(params, 'tab', ['overview', 'repositories', 'starred']),
    query: params.get('q') ?? '',
    sort: pick(params, 'sort', ['updated', 'name', 'stars']),
    visibilityFilter: pick(params, 'visibility', ['all', 'public', 'private']),
  };
}

export function profilePath(handle, state) {
  const params = new URLSearchParams();
  if (state.tab !== 'overview') {params.set('tab', state.tab);}
  if (state.query) {params.set('q', state.query);}
  if (state.sort !== 'updated') {params.set('sort', state.sort);}
  if (state.visibilityFilter !== 'all') {params.set('visibility', state.visibilityFilter);}
  return `/${encodeURIComponent(handle)}${params.size ? '?' + params.toString() : ''}`;
}

export function profileTitle(handle, tab) {
  const section = tab === 'repositories' ? 'Repositories' : tab === 'starred' ? 'Starred' : 'Overview';
  return `${section} · @${handle} · Spore`;
}

const workspaceViews = new Set(['files','preview','terminal','branches','settings']);
export function parseWorkspace(path) {
  const parts = path.split('/');
  if (parts.length !== 4 || parts[0] || !workspaceViews.has(parts[3])) {return null;}
  const repo = parseCanonicalOwnerRepoRoute(`/${parts[1]}/${parts[2]}`);
  return repo && !repo.isLab ? { ...repo, workspace: parts[3] } : null;
}

export function workspacePath(owner, name, workspace) {
  if (!workspaceViews.has(workspace)) {throw new TypeError('Invalid workspace view');}
  return `/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/${workspace}`;
}

export function previewFor(owner,name,parent) {
  if (!owner || !name) {return null;}
  return parent ? previewPath(owner,parent,name) : mountPath(owner,name);
}

export function previewPath(owner, name, id) {
  return `/previews/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/${encodeURIComponent(id)}/`;
}

export function branchPath(owner, name, id, stage = '') {
  return workspacePath(owner, name, 'branches') + '/' + encodeURIComponent(id) + (stage ? '/' + stage : '');
}

export function parseBranchPath(path) {
  const parts = path.split('/');
  if (parts[0] || parts.length < 5) {return null;}
  const preview = parts[1] === 'previews';
  if (preview ? parts.length < 6 : parts[3] !== 'branches' || parts.length > 6) {return null;}
  const owner = preview ? parts[2] : parts[1];
  const parent = preview ? parts[3] : parts[2];
  const id = parts[4];
  const repo = parseCanonicalOwnerRepoRoute(`/${owner}/${parent}`);
  if (!repo || !/^[a-z0-9][a-z0-9._-]{0,63}$/.test(id) || id === parent) {return null;}
  if (preview) {return { kind:'previews', owner:repo.owner, name:id, parent, subpath:'/'+parts.slice(5).join('/') };}
  const workspace = parts[5] ?? 'files';
  if (!['files','preview','terminal'].includes(workspace)) {return null;}
  return { kind:'branch', owner:repo.owner, name:id, parent, workspace };
}

const retiredSegments = new Set(['app', '_', 'preview', 'u', 'repo', 'box', 'git']);
export function retired(path, search = '') {
  const first = path.replace(/^\/+/, '').split(/[/?#]/, 1)[0];
  if (retiredSegments.has(first)) {return true;}
  return Boolean(search && new URLSearchParams(search).has('file') && parseCanonicalOwnerRepoRoute(path));
}

export function repoPath(owner, name) {
  return `/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
}

export function gitClonePath(owner, name) {
  return `${repoPath(owner, name)}.git`;
}

const SECTION_KINDS = new Set([
  "commits", "commit", "compare", "pulls", "issues", "releases",
  "snapshots", "runs", "traces", "replay", "proofs",
]);

const PULL_TABS = new Set(["files", "commits", "checks"]);

export function parseRepoSection(pathname, search = "") {
  const [prefix, handle, slug, section, ...raw] = String(pathname).split('/');
  if (prefix || !SECTION_KINDS.has(section)) {return null;}
  const repo = parseCanonicalOwnerRepoRoute(`/${handle}/${slug}`);
  if (!repo || raw.some(part => !part)) {return null;}
  const {owner,name} = repo;
  let rest;
  try {rest = raw.map(decodeURIComponent);} catch {return null;}
  if (rest.some(part => !part.split('/').every(validSegment))) {return null;}
  if (!['commits','compare','releases'].includes(section) && rest.some(part => part.includes('/'))) {return null;}
  if (section === 'runs' && rest.length > 1) {
    if (rest.length !== 2 || !['logs','receipts'].includes(rest[1])) {return null;}
    return {kind:'runs',owner,name,id:rest[0],tab:rest[1]};
  }
  if (section !== 'pulls' && rest.length > 1) {return null;}
  const sp = new URLSearchParams(String(search || "").startsWith("?") ? String(search).slice(1) : String(search || ""));

  if (section === "commits") {
    return { kind: "commits", owner, name, ref: rest.join("/") || "HEAD" };
  }
  if (section === "commit") {
    if (rest.length !== 1 || !/^[a-f0-9]{7,40}$/i.test(rest[0])) {return null;}
    return { kind: "commit", owner, name, sha: rest[0] };
  }
  if (section === "compare") {
    if (rest.length === 0) {return { kind: "compare", owner, name, base: "HEAD", head: "" };}
    const spec = rest.join("/");
    const idx = spec.indexOf("...");
    if (idx < 1) {return null;}
    const base = spec.slice(0, idx), head = spec.slice(idx + 3);
    if (!base.split('/').every(validSegment) || !head.split('/').every(validSegment) || head.includes('...')) {return null;}
    return { kind: "compare", owner, name, base, head };
  }
  if (section === "pulls") {
    if (rest.length === 0) {return { kind: "pulls", owner, name };}
    if (rest.length === 1 && rest[0] === "new") {return { kind: "pull_new", owner, name };}
    if (rest.length > 2 || !/^[1-9]\d*$/.test(rest[0])) {return null;}
    const id = rest[0];
    const tab = rest[1] && PULL_TABS.has(rest[1]) ? rest[1] : (rest.length === 1 ? "overview" : null);
    if (!tab) {return null;}
    return { kind: "pull", owner, name, id, tab };
  }
  if (section === "issues") {
    if (rest.length === 0) {return { kind: "issues", owner, name };}
    if (rest.length === 1 && /^[1-9]\d*$/.test(rest[0])) {return { kind: "issue", owner, name, id: rest[0] };}
    return null;
  }
  if (section === "releases") {
    if (rest.length === 0) {return { kind: "releases", owner, name };}
    return { kind: "release", owner, name, tag: rest.join("/") };
  }
  if (section === "replay") {
    if (sp.getAll('step').length > 1 || (sp.has('step') && (!/^(0|[1-9]\d*)$/.test(sp.get('step')) || !Number.isSafeInteger(Number(sp.get('step')))))) {return null;}
    const stepRaw = sp.get("step");
    const step = stepRaw !== null && /^\d+$/.test(stepRaw) ? Number(stepRaw) : null;
    if (rest.length === 0) {return { kind: "replay", owner, name, id: null, step };}
    if (rest.length === 1) {return { kind: "replay", owner, name, id: rest[0], step };}
    return null;
  }
  if (rest.length === 0) {return { kind: section, owner, name, id: null };}
  if (rest.length === 1) {return { kind: section, owner, name, id: rest[0] };}
  return null;
}

export function repoSectionPath(desc) {
  const base = repoPath(desc.owner, desc.name);
  switch (desc.kind) {
    case "commits": return desc.ref && desc.ref !== "HEAD" ? `${base}/commits/${encodeRef(desc.ref)}` : `${base}/commits`;
    case "commit": return `${base}/commit/${encodeURIComponent(desc.sha)}`;
    case "compare": return !desc.head ? `${base}/compare` : `${base}/compare/${encodeRef(desc.base)}...${encodeRef(desc.head)}`;
    case "pulls": return `${base}/pulls`;
    case "pull_new": return `${base}/pulls/new`;
    case "pull": return desc.tab && desc.tab !== "overview" ? `${base}/pulls/${encodeURIComponent(desc.id)}/${desc.tab}` : `${base}/pulls/${encodeURIComponent(desc.id)}`;
    case "issues": return `${base}/issues`;
    case "issue": return `${base}/issues/${encodeURIComponent(desc.id)}`;
    case "releases": return `${base}/releases`;
    case "release": return `${base}/releases/${encodeRef(desc.tag)}`;
    case "runs": return desc.id ? `${base}/runs/${encodeURIComponent(desc.id)}${desc.tab ? '/'+desc.tab : ''}` : `${base}/runs`;
    case "replay": {
      const p = desc.id ? `${base}/replay/${encodeURIComponent(desc.id)}` : `${base}/replay`;
      return desc.step !== null && desc.step !== undefined ? `${p}?step=${desc.step}` : p;
    }
    default: return desc.id ? `${base}/${desc.kind}/${encodeURIComponent(desc.id)}` : `${base}/${desc.kind}`;
  }
}
