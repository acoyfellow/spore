import type { AuthState } from '../chrome';
import type { RepoBrowserState } from '../spores/stage-repo';

export function workspaceDraftKey(auth:AuthState,owner:string|null,box:string|null,path:string|null) {
  const viewer=auth.authenticated ? auth.user?.sub : 'anonymous';
  if(!auth.loaded || !viewer || !owner || !box || !path) {return null;}
  return 'spore:workspace:'+JSON.stringify([auth.authenticated,viewer,owner,box,path.replace(/^\/+/, '')]);
}

// Tab-local only. Never use a draft to select a repository or fetch a path.
export function persistWorkspaceDraft(key:string|null,repo:RepoBrowserState):RepoBrowserState {
  if(repo.fileContent===null || repo.fileLoading) {return repo;}
  const dirty=repo.draftContent!==repo.fileContent;
  try {
    if(!key) {throw new Error('Missing draft scope');}
    if(dirty || repo.saving) {
      sessionStorage.setItem(key,JSON.stringify({base:repo.fileContent,text:repo.draftContent}));
    } else {sessionStorage.removeItem(key);}
    return {...repo,draftStatus:dirty ? 'Unsaved · draft in this tab' : null};
  } catch {return {...repo,draftStatus:'Draft storage unavailable. Keep this tab open.'};}
}

// Called only after the viewer has read the actual file, including SSR reads.
export function restoreWorkspaceDraft(key:string|null,repo:RepoBrowserState):RepoBrowserState {
  if(!key || repo.fileLoading || repo.fileContent===null || repo.draftContent!==repo.fileContent || repo.saving) {return repo;}
  try {
    const raw=sessionStorage.getItem(key);
    if(!raw) {return repo;}
    const draft=JSON.parse(raw);
    if(typeof draft?.text!=='string'||typeof draft?.base!=='string') {return repo;}
    if(draft.text===repo.fileContent) {sessionStorage.removeItem(key);return repo;}
    const conflict=draft.base!==repo.fileContent;
    return {...repo,draftContent:draft.text,draftConflict:conflict,draftStatus:'Restored unsaved draft from this tab.'};
  } catch {return {...repo,draftStatus:'Could not read drafts from this tab.'};}
}
