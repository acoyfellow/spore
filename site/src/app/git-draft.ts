import type { ServerBootPayload } from './state';
import type { FileRoute } from '../../../shared/canonical-route.mjs';

export const draftKey = (user:string, route:FileRoute, oid:string) =>
  `spore:draft:${JSON.stringify([user, route.owner, route.name, route.ref, route.filePath, oid])}`;

export function attachDraft(root: HTMLElement, boot: ServerBootPayload) {
  const page = boot.gitPage;
  if (!page || page.route.view !== 'edit' || page.content === null) {return;}
  const {name,owner,filePath} = page.route;
  const original = page.content;
  const user = boot.auth?.user?.sub || 'anonymous';
  const key = draftKey(user,page.route,page.oid);
  const store = () => user === 'anonymous' ? sessionStorage : localStorage;
  const editor = root.querySelector<HTMLTextAreaElement>('#git-edit-draft');
  const status = root.querySelector<HTMLElement>('#draft-status');
  const save = root.querySelector<HTMLButtonElement>('#save-draft');
  const discard = root.querySelector<HTMLButtonElement>('#discard-draft');
  if (!editor || !status || !save || !discard) {return;}
  let revision = 0;
  try {
    const draft = store().getItem(key);
    editor.value = draft ?? original;
    if (draft !== null) {status.textContent = 'Restored local draft.';}
  } catch {editor.value = original; status.textContent = 'Browser storage unavailable.';}
  editor.addEventListener('input',()=>{
    revision++;
    try {
      store().setItem(key,editor.value);
      status.textContent = 'Draft saved locally.';
    } catch {status.textContent = 'Draft only in memory. Keep this tab open.';}
  });
  discard.onclick = ()=>{
    revision++;
    editor.value = original;
    try {store().removeItem(key); status.textContent = 'Draft discarded.';}
    catch {status.textContent = 'Could not clear browser storage.';}
  };
  save.onclick = async ()=>{
    const body = editor.value, sent = revision;
    const path = filePath.split('/').map(encodeURIComponent).join('/');
    const query = new URLSearchParams({box:name,owner});
    save.disabled = discard.disabled = true;
    status.textContent = 'Saving to workspace…';
    try {
      const res = await fetch(`/api/files/${path}?${query}`,{method:'PUT',redirect:'error',body});
      if (!res.ok || (await res.json()).ok !== true) {throw new Error(String(res.status));}
      status.textContent = sent === revision ? 'Saved to workspace. Git history unchanged.' : 'Earlier version saved. New edits not sent.';
      try {
        if (sent === revision && store().getItem(key) === body) {store().removeItem(key);}
      } catch {status.textContent += ' Browser storage unavailable.';}
    } catch {status.textContent = 'Workspace save failed. Your edits are still here.';}
    finally {save.disabled = discard.disabled = false;}
  };
}
