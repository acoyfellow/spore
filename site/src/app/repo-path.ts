export const formatRepoUrlSlug = (owner: string | null, box: string): string => {
  const cleanOwner = (owner || "spore").toLowerCase();
  const prefix = `gh--${cleanOwner}--`;
  if (box.toLowerCase().startsWith(prefix) && box.length > prefix.length) {
    return box.slice(prefix.length);
  }
  return box;
};

export function repoPath(owner: string | null, box: string) {
  return `/${encodeURIComponent(owner || "spore")}/${encodeURIComponent(formatRepoUrlSlug(owner, box))}`;
}
