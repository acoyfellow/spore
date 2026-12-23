import { sanitizeRegistryBoxName } from "./core/primitives.mjs";

const REPO_NAME_RE = /^[a-z0-9][a-z0-9._-]{0,47}$/;

export async function maybeAutoCreateOnGitPush({
  isWrite,
  target,
  box,
  routeOwner,
  resolveIdentity,
  getProfile,
  createSpore,
  resolveTarget,
}) {
  if (!isWrite || !target || target.ok || target.code !== "NOT_FOUND") {
    return target;
  }
  const cleanOwner = String(routeOwner || "").trim();
  const cleanBox = String(box || "").trim();
  if (!cleanOwner || !REPO_NAME_RE.test(cleanBox) || sanitizeRegistryBoxName(cleanBox) !== cleanBox) {
    return target;
  }
  const identity = await resolveIdentity();
  if (!identity?.authenticated || !identity.user?.email || identity.authMode === "crew-passport" || identity.agent) {
    return target;
  }
  const isGitToken = identity.authMode === "git-token";
  if (isGitToken && (!identity.user.isAdmin || identity.user.sub !== cleanOwner)) {
    return target;
  }
  const profile = await getProfile(isGitToken ? "handle" : "email", isGitToken ? identity.user.sub : identity.user.email);
  if (!profile?.email || !profile?.handle) {
    return target;
  }
  if (profile.handle !== cleanOwner) {
    return target;
  }
  if (!isGitToken && profile.email.toLowerCase() !== identity.user.email.toLowerCase()) {
    return target;
  }
  const ownerIdentity = { ...identity, user: { ...identity.user, email: profile.email } };
  const created = await createSpore(ownerIdentity, {
    name: cleanBox,
    visibility: "private",
    runtime: "linux-do",
    description: "",
  });
  if (!created?.ok) {
    return target;
  }
  return resolveTarget();
}
