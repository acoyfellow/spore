import { repoPath as canonicalPath } from '../../../shared/canonical-route.mjs';
import type { SavedBox } from '../chrome';

export function explicitOwner(value: unknown): string | null {
  if (typeof value !== 'string') {return null;}
  return value.trim().toLowerCase() || null;
}

// Never borrow a same-named box's permissions, including on history restore.
export function savedRepo(boxes: ReadonlyArray<SavedBox>, name: string, owner?: string | null) {
  const handle = explicitOwner(owner);
  const matches = boxes.filter(b => (b.name === name || b.id === name) && (!handle || explicitOwner(b.ownerHandle) === handle));
  return matches.length === 1 ? matches[0] : null;
}

export const formatRepoUrlSlug = (owner: string, box: string): string => {
  const prefix = `gh--${owner.toLowerCase()}--`;
  return box.toLowerCase().startsWith(prefix) && box.length > prefix.length ? box.slice(prefix.length) : box;
};

export function repoPath(owner: string, box: string) {
  return canonicalPath(owner, formatRepoUrlSlug(owner, box));
}

export function boxMetaUrl(box:string,owner:string) {
  if (!box?.trim() || !owner?.trim()) {throw new Error('Repository and owner are required');}
  return `/api/boxes/${encodeURIComponent(box)}?owner=${encodeURIComponent(owner)}`;
}

export function afterRename<T extends {readonly ownerHandle?:string|null}>(rows:ReadonlyArray<T>,before:string,after:string):ReadonlyArray<T> {
  if (!before || !after || before===after) {return rows;}
  return rows.map(row=>row.ownerHandle===before ? {...row,ownerHandle:after} : row);
}
