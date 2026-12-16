import {extractFilesFromCommit} from '../git-smart-http.mjs';

function lines(text) {
  return text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
}

// Track only surviving lines. At merges take the first parent containing each match.
export function blameLines(objects, oid, path, content, preview) {
  const initial = lines(content);
  if (initial.length > 4096) {throw new RangeError('Too many blame rows');}
  const rows = initial.map((text,i)=>({line:i+1,sha:oid,text:text.replace(/\n$/,'')}));
  const stack = [{oid, current:initial, pending:initial.map((_,i)=>[i,i])}];
  let visits = 0;
  let budget = 8000000;
  while (stack.length) {
    const node = stack.pop();
    const header = new TextDecoder().decode(objects.get(node.oid).content).split('\n\n',1)[0];
    for (const [,parent] of header.matchAll(/^parent ([a-f0-9]{40})$/gm)) {
      if (!node.pending.length) {break;}
      if (++visits > 256) {throw new RangeError('History budget exceeded');}
      const files = extractFilesFromCommit(objects,parent);
      if (!Object.hasOwn(files,path)) {continue;}
      const text = preview(files[path]);
      if (text === null) {throw new RangeError('Parent cannot be attributed');}
      const current = lines(text);
      const matches = matchLines(current,node.current, cost=>{
        budget -= cost;
        if (budget < 0) {throw new RangeError('Diff budget exceeded');}
      });
      const pending = [];
      node.pending = node.pending.filter(([index,original])=>{
        if (!matches.has(index)) {return true;}
        rows[original].sha = parent;
        pending.push([matches.get(index),original]);
        return false;
      });
      if (pending.length) {stack.push({oid:parent,current,pending});}
    }
  }
  return rows;
}

function matchLines(a,b,charge) {
  const matches = new Map();
  let start = 0, endA = a.length, endB = b.length;
  while (start < endA && start < endB && a[start] === b[start]) {
    matches.set(start,start);
    start++;
  }
  while (endA > start && endB > start && a[endA-1] === b[endB-1]) {
    matches.set(--endB,--endA);
  }
  const n = endA-start, k = endB-start;
  if (!n || !k) {return matches;}
  const w = k+1, cells = (n+1)*w;
  if (cells > 1000000) {throw new RangeError('Diff too large');}
  charge(cells);
  const d = new Uint32Array(cells);
  for (let i=n-1;i>=0;i--) {
    for (let j=k-1;j>=0;j--) {
      d[i*w+j] = a[start+i] === b[start+j] ? d[(i+1)*w+j+1]+1 : Math.max(d[(i+1)*w+j],d[i*w+j+1]);
    }
  }
  let i=0,j=0;
  while (i<n && j<k) {
    if (a[start+i] === b[start+j]) {matches.set(start+j,start+i); i++; j++;}
    else if (d[(i+1)*w+j]>=d[i*w+j+1]) {i++;}
    else {j++;}
  }
  return matches;
}
