export type FileRoute = {
  readonly owner: string;
  readonly name: string;
  readonly view: 'tree' | 'blob' | 'edit' | 'raw' | 'blame';
  readonly ref: string;
  readonly filePath: string;
};
export const RESERVED_OWNERS: ReadonlySet<string>;
export const CANONICAL_LAB_IDS: ReadonlySet<string>;
export function encodeRef(ref: string): string;
export function parseFileRoute(pathname: string): FileRoute | null;
export function buildFileRoute(route: FileRoute): string;
export function parseCanonicalProfileRoute(pathname: string): {handle: string} | null;
export function parseCanonicalOwnerRepoRoute(pathname: string): {owner: string; name: string; isLab: boolean} | null;
export function parseCanonicalRepoBlobRoute(pathname: string): Omit<FileRoute, 'view'> & {isLab: boolean} | null;
export type MountKind = 'apps' | 'live';
export function parseMount(path: string): {kind: MountKind; owner: string; name: string; subpath: string} | null;
export function mountPath(owner: string, name: string, kind?: MountKind): string;
export function parseGitRoute(path: string): {owner: string; name: string; action: 'info/refs' | 'git-upload-pack' | 'git-receive-pack'} | null;
export type ProfileQuery = {
  tab: 'overview' | 'repositories' | 'starred';
  query: string;
  sort: 'updated' | 'name' | 'stars';
  visibilityFilter: 'all' | 'public' | 'private';
};
export function profileQuery(search: string): ProfileQuery;
export function profilePath(handle: string, state: ProfileQuery): string;
export function profileTitle(handle: string, tab: ProfileQuery['tab']): string;
export type WorkspaceView = 'files' | 'preview' | 'terminal' | 'branches' | 'settings';
export function parseWorkspace(path: string): {owner:string; name:string; workspace:WorkspaceView} | null;
export function workspacePath(owner:string, name:string, workspace:WorkspaceView): string;
export function previewPath(owner:string, name:string, id:string): string;
export function branchPath(owner:string, name:string, id:string, stage?:string): string;
export function parseBranchPath(path:string): ({owner:string; name:string; parent:string} & ({kind:'previews'; subpath:string} | {kind:'branch'; workspace:'files'|'preview'|'terminal'})) | null;
export function retired(path:string, search?:string): boolean;
export function repoPath(owner: string, name: string): string;
export function gitClonePath(owner: string, name: string): string;
export type RepoSectionRoute =
  | { readonly kind: "commits"; readonly owner: string; readonly name: string; readonly ref: string }
  | { readonly kind: "commit"; readonly owner: string; readonly name: string; readonly sha: string }
  | { readonly kind: "compare"; readonly owner: string; readonly name: string; readonly base: string; readonly head: string }
  | { readonly kind: "pulls"; readonly owner: string; readonly name: string }
  | { readonly kind: "pull_new"; readonly owner: string; readonly name: string }
  | { readonly kind: "pull"; readonly owner: string; readonly name: string; readonly id: string; readonly tab: "overview" | "files" | "commits" | "checks" }
  | { readonly kind: "issues"; readonly owner: string; readonly name: string }
  | { readonly kind: "issue"; readonly owner: string; readonly name: string; readonly id: string }
  | { readonly kind: "releases"; readonly owner: string; readonly name: string }
  | { readonly kind: "release"; readonly owner: string; readonly name: string; readonly tag: string }
  | { readonly kind: "runs"; readonly owner: string; readonly name: string; readonly id: string | null; readonly tab?: "logs" | "receipts" }
  | { readonly kind: "snapshots" | "traces" | "proofs"; readonly owner: string; readonly name: string; readonly id: string | null }
  | { readonly kind: "replay"; readonly owner: string; readonly name: string; readonly id: string | null; readonly step: number | null };

export function parseRepoSection(pathname: string, search?: string): RepoSectionRoute | null;
export function repoSectionPath(desc: RepoSectionRoute): string;

export function previewFor(owner:string,name:string,parent?:string):string|null;
