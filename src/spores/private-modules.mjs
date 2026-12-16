import {renderViteHmrClientJs,transformViteDevModule} from '../vite-bridge.mjs';

// Opaque frames cannot authenticate module fetches. Package only local static
// dependencies in the already-authorized document, never credentials or a
// directory dump. Blob URLs and the import map die with that document.
const scriptJSON=value=>JSON.stringify(value).replaceAll('<',String.raw`\u003c`);
const decoder=new TextDecoder();
const encoder=new TextEncoder();
export async function privateModules(response,{env,request,appBase,boxName,fileMap,read}) {
  const mode=response.headers.get('x-spore-preview-mode');
  if(request.method!=='GET'||response.status!==200||!['static-html','vite-hmr'].includes(mode)||
    !response.headers.get('content-type')?.startsWith('text/html')) {return response;}
  const origin=new URL(request.url).origin;
  const prefix=appBase+'/';
  const pending=new Map(),sources=[];
  let remaining=1_048_576;
  function budget(text){
    remaining-=encoder.encode(text).length;
    if(remaining<0) {throw new RangeError('Private module budget exceeded');}
    return text;
  }
  function local(spec,from){
    if(!spec || spec.startsWith('//')) {return null;}
    const u=new URL(spec.startsWith('/')&&!spec.startsWith(prefix)?appBase+spec:spec,from);
    if(u.origin!==origin||!u.pathname.startsWith(prefix)) {return null;}
    const path=decodeURIComponent(u.pathname.slice(prefix.length));
    if(path.split('/').some(part=>!part||part.startsWith('.')||part.includes('\\'))) {return null;}
    if(path!=='@vite/client'&&!/\.(?:m?js|[jt]sx?|css)$/i.test(path)) {return null;}
    if(!pending.has(u.href)) {
      if(pending.size>=64) {throw new RangeError('Too many private modules');}
      pending.set(u.href,{path,id:'spore-module-'+pending.size});
    }
    return pending.get(u.href).id;
  }
  const root=new URL(request.url);
  if(root.pathname===appBase) {root.pathname=prefix;}
  const headers=new Headers(response.headers);headers.delete('content-length');
  try {
    const html=await new globalThis.HTMLRewriter().on('script[src]',{element(el){
      if(el.getAttribute('type')!=='module'||el.hasAttribute('integrity')) {return;}
      const id=local(el.getAttribute('src'),root);
      if(id) {el.removeAttribute('src');el.setInnerContent(`import "${id}";`,{html:true});}
    }}).on('link[href]',{element(el){
      if(el.getAttribute('rel')!=='stylesheet'||el.hasAttribute('integrity')||el.hasAttribute('disabled')||el.hasAttribute('media')) {return;}
      const href=el.getAttribute('href');
      if(!/\.css(?:[?#]|$)/i.test(href)) {return;}
      const id=local(href,root);
      if(id) {el.replace(`<script type="module">import "${id}";</script>`,{html:true});}
    }}).transform(response).text();
    for(const [url,{id,path}] of pending) {
      if(path==='@vite/client') {
        // No credential-bearing reconnects from an opaque guest. Workspace
        // updates are delivered through the parent's authorized event stream.
        sources.push([id,budget(renderViteHmrClientJs({boxName,appBase:''}))]);continue;
      }
      const raw=fileMap instanceof Map ? fileMap.get(path) : Object.hasOwn(fileMap,path)?fileMap[path]:null;
      const value=raw??await read?.(path);
      if(value===null||value===undefined) {throw new Error('Missing local dependency');}
      const text=typeof value==='string'?value:decoder.decode(value);
      if(encoder.encode(text).length>remaining) {throw new RangeError('Private module too large');}
      let code=text;
      if(path.endsWith('.css')) {
        code=`const css=${scriptJSON(text)};const style=document.createElement('style');style.textContent=css;document.head.append(style);export default css;`;
      } else {
        if(mode==='vite-hmr') {
          const result=await transformViteDevModule({env,appBase,boxName,modulePath:path,files:{[path]:text}});
          if(!result.ok) {throw new Error('Transform unavailable');}
          code=result.code;
        }
        // Literal imports, re-exports and dynamic imports. Preserve query and
        // fragment identity without requesting additional private documents.
        code=code.replaceAll(/\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|`(?:\\[\s\S]|[^`\\])*`|(\b(?:from|import)\s*(?:\(\s*)?)(["'])([^"'\n]+)\2/g,(all,start,q,spec)=>{
          if(!spec) {return all;}
          if(!spec.startsWith('.')&&!spec.startsWith('/')) {return all;}
          const dep=local(spec,url);
          return dep?start+q+dep+q:all;
        });
      }
      sources.push([id,budget(code)]);
    }
    if(!sources.length) {return new Response(html,{headers});}
    const setup=`<script>(()=>{const imports={};for(const [id,code] of ${scriptJSON(sources)}){imports[id]=URL.createObjectURL(new Blob([code],{type:'text/javascript'}));}const map=document.createElement('script');map.type='importmap';map.textContent=JSON.stringify({imports});document.currentScript.after(map);})();</script>`;
    const head=/<head(?:\s[^>]*)?>/i;
    return new Response(head.test(html)?html.replace(head,tag=>tag+setup):setup+html,{headers});
  } catch(error) {
    return new Response('Private preview dependency unavailable',{status:error instanceof RangeError?413:422,headers:{'cache-control':'private, no-store'}});
  }
}
