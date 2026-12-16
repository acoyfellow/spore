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
