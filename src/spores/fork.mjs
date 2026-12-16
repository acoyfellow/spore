export function forkNames(items) {
  if (!Array.isArray(items) || !items.length || items.length>10) {return null;}
  const seen=new Set();
  for (const item of items) {
    const name=item?.box;
    if (typeof name!=='string' || !/^[a-z0-9][a-z0-9._-]{0,47}$/.test(name) || name.endsWith('-') || name.endsWith('.git') || seen.has(name)) {return null;}
    seen.add(name);
  }
  return [...seen];
}
