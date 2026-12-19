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

// A reservation binds each optional command to its original destination by index.
export function validReservation(names,boxes,prefix,sourceDo) {
  return Array.isArray(boxes) && boxes.length===names.length && !boxes.includes(sourceDo) &&
    new Set(boxes).size===boxes.length && names.every((name,i)=>boxes[i]===`${prefix}--${name}`);
}

// Not a distributed transaction. Never retry a command or erase an uncertain
// destination. Wait for every import and record each confirmed copy separately.
export async function forkBatch({source,sourceDo,targets,prefix,load,reserve,copy,record}) {
  const names=forkNames(targets);
  const fail=(status,error)=>({status,body:{ok:false,error}});
  if (!names) {return fail(400,'Choose 1–10 distinct canonical fork names');}
  const t0=performance.now();
  const bundle=await load(sourceDo);
  const reservation=await reserve(names);
  if (reservation.status!==201) {return fail(reservation.status===409?409:503,reservation.data?.error || 'Reservation failed');}
  const {ownerHandle,boxes}=reservation.data || {};
  if (!ownerHandle || !validReservation(names,boxes,prefix,sourceDo)) {return fail(503,'Invalid reservation');}
  const forks=await Promise.all(boxes.map(async (doName,i)=>{
    const {cmd,shadow,timeoutMs}=targets[i];
    const box=names[i];
    let copied;
    try {copied=await copy(sourceDo,bundle,{box:doName,cmd,shadow,timeoutMs,fresh:true});}
    catch {return {box,state:'import-unconfirmed'};}
    try {await record(doName,ownerHandle);}
    catch {return {box,state:'imported-record-unconfirmed'};}
    return {...copied,box,state:'imported'};
  }));
  const ok=forks.every(f=>f.state==='imported');
  const forkMs=Number((performance.now()-t0).toFixed(3));
  return {status:ok?200:503,body:{ok,source,sourceStep:bundle.step,ownerHandle,forkMs,forks,
    ...(ok?{target:names[0]}:{error:'Fork incomplete. Inspect private destinations before retrying.'})}};
}
