import {execFileSync} from 'node:child_process';
import {mkdtempSync} from 'node:fs';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {ownerScopeHash} from '../src/auth.mjs';

export async function nativeGit(port) {
  const cwd=mkdtempSync('.git/mission/native-git-');
  const git=(args,input)=>execFileSync('git',['-c','user.name=Maple','-c','user.email=maple@example.test',...args],{cwd,input,stdio:['pipe','pipe','pipe'],env:{...process.env,GIT_AUTHOR_DATE:'2025-01-01T00:00:00Z',GIT_COMMITTER_DATE:'2025-01-01T00:00:00Z'}});
  const id=(args,input)=>git(args,input).toString().trim();
  id(['init','--bare','-b','trunk']);
  const blob=body=>id(['hash-object','-w','--stdin'],body);
  const tree=entries=>id(['mktree'],entries.join('\n')+'\n');
  const filename='雪 #1?.md';
  const commit=(body,message,parent)=>{
    const docs=tree([`100644 blob ${blob(body)}\t${filename}`]);
    const root=tree([`040000 tree ${docs}\tdocs`,`100644 blob ${blob(Buffer.from([0,255,10]))}\timage.bin`,`100644 blob ${blob('x'.repeat(131073))}\tlarge.txt`,...(!parent?[`100644 blob ${blob('old file')}\told.txt`]:[])]);
    return id(['commit-tree',root,...(parent?['-p',parent]:[]),'-m',message]);
  };
  const original=commit('root line\noriginal\nlast line\n','Seed garden');
  const feature=commit('root line\nfeature line\nlast line\n','Change leaves',original);
  const trunk=commit('root line\ntrunk line\nlast line\n','Change trunk',original);
  id(['update-ref','refs/heads/trunk',trunk]);
  id(['update-ref','refs/heads/feature/docs',feature]);
  id(['tag','-a','v1','-m','Annotated release',original]);
  id(['tag','-a','nested','-m','Nested release','v1']);
  const tagOid=id(['rev-parse','nested']);
  const policyTree=tree([`100644 blob ${blob('{"maxLatencyMs":-10}')}\trail.json`]);
  const rejected=id(['commit-tree',policyTree,'-p',feature,'-m','Invalid Rail latency budget']);
  id(['update-ref','refs/heads/policy',rejected]);
  const refs=id(['show-ref']).split('\n').map(line=>{const [oid,refname]=line.split(' ');return {oid,refname};});
  const box=await ownerScopeHash('maple@example.test')+'--garden';
  const calls=[];
  const server=createServer(async(req,res)=>{
    calls.push(req.url);
    if(req.url===`/repo/${box}/status` && req.method==='GET') {
      res.setHeader('content-type','application/json');
      return res.end(JSON.stringify({ok:true,exists:true,refs,headOid:trunk,headRef:'refs/heads/trunk'}));
    }
    if(req.url===`/repo/${box}/git-upload-pack` && req.method==='POST') {
      let input='';for await(const chunk of req){input+=chunk;}
      if(/^(?:0032want [a-f0-9]{40}\n){1,256}00000009done\n$/.test(input)) {
        try {return res.end(git(['upload-pack','--stateless-rpc','.'],input));} catch { /* missing object */ }
      }
    }
    res.writeHead(404);res.end();
  });
  server.listen(port,'127.0.0.1');await once(server,'listening');
  const moveHead=(oid=rejected)=>{
    id(['update-ref','refs/heads/feature/docs',oid]);
    refs.find(r=>r.refname==='refs/heads/feature/docs').oid=oid;
    return oid;
  };
  return {server,filename,original,feature,trunk,box,calls,moveHead,tagOid};
}
