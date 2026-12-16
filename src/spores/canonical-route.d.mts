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
