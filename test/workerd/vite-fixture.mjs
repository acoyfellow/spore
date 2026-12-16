import {RailReleaseStore} from "../../src/rail-gate.mjs";
// Test-only Wrangler entry, never imported by the production Worker.
import worker from '../../src/index.mjs';
export {LinuxBox} from '../../src/index.mjs';
const files = {
  'index.html':'<!doctype html><html><head><link rel="stylesheet" href="/src/theme.css"></head><body><main>loading</main><script type="module" src="/src/main.ts"></script></body></html>',
  'src/main.ts':`import {message} from './message.ts?lang=en&t=0#hello';
const main = document.querySelector('main');
main.textContent = message;
import.meta.hot.accept('./message.ts?lang=en&t=0#hello', mod => {main.textContent = mod.message;});`,
  'src/message.ts':`export const message = 'first';`,
  'src/theme.css':'main {color: rgb(10,20,30)}'
};
export default {
  async fetch(req,env,ctx) {
    const url = new URL(req.url);
    if (url.hostname !== '127.0.0.1') {return new Response(null,{status:404});}
    if (url.pathname === '/__fixture' && req.method === 'POST') {
      const stub = env.SPORE.get(env.SPORE.idFromName('spore'));
      if (url.search === '?live') {
        const store = new RailReleaseStore();
        const release = store.promoteRelease({boxName:'spore',fileMap:files});
        const body = JSON.stringify({liveId:release.id,rows:store.memory.rows,nextId:store.memory.nextId});
        return stub.fetch('https://spore.internal/files/.spore/rail-releases.json?box=spore',{method:'PUT',body});
      }
      const changes = url.search === '?module' ? {'src/message.ts':`export const message = new URL(import.meta.url).hash === '#hello' ? 'second' : 'missing fragment';`} : url.search === '?style' ? {'src/theme.css':'main {color: rgb(80,90,100)}'} : files;
      for(const [path,body] of Object.entries(changes)) {
        const result = await stub.fetch(`https://spore.internal/files/${path}?box=spore`,{method:'PUT',body});
        if (!result.ok) {return result;}
        await result.body?.cancel();
      }
      return Response.json({written:Object.keys(changes)});
    }
    return worker.fetch(req,env,ctx);
  }
};
