// The per-box receipt chain survives trace eviction. Read only; exportBundle would
// provision signing keys on an empty box. Never include raw command or workspace paths.
export function readRunHistory(sql,id) {
  if (!id) {
    const rows = sql.exec('SELECT idx, entry_hash, created_at FROM receipt_chain ORDER BY idx DESC LIMIT 60');
    return {runs:[...rows].map(row=>({id:`r${row.idx}-${row.entry_hash}`,ts:row.created_at,kind:`Run #${row.idx}`}))};
  }
  const match = /^r(0|[1-9]\d*)-([a-f0-9]{64})$/.exec(id);
  if (!match || !Number.isSafeInteger(Number(match[1]))) {return {item:null};}
  const [row] = sql.exec('SELECT receipt_json FROM receipt_chain WHERE idx = ? AND entry_hash = ?',Number(match[1]),match[2]);
  if (!row) {return {item:null};}
  const r = JSON.parse(row.receipt_json);
  if (r.index !== Number(match[1]) || r.entryHash !== match[2]) {throw new Error('Inconsistent receipt index');}
  const {index,ts,exitCode,version,entryHash,prevHash,beforeTreeHash,afterTreeHash,signature} = r;
  const receipt = {version,index,ts,entryHash,prevHash,beforeTreeHash,afterTreeHash,exitCode,signature};
  const logs = [];
  const k = r.kernelSummary;
  if (k) {
    for (const {pid} of (k.execs ?? []).slice(0,128)) {logs.push({kind:'process',pid});}
    logs.push({kind:'kernel summary',records:k.records,dropped:k.dropped,syscalls:k.syscalls?.total,exits:k.exits,faults:k.faults});
  }
  logs.push({kind:'exit',ts,exitCode});
  const rows=[...sql.exec("SELECT seq,detail FROM trace_history WHERE json_extract(detail,'$.receiptRun')=? LIMIT 2",id)];
  let outcome=null;
  if (rows.length) {
    const [{seq,detail}]=rows;
    const trace=JSON.parse(detail);
    if (rows.length!==1 || trace.seq_no!==seq || trace.receiptRun!==id || trace.kind!=='exec' || trace.exit_code!==exitCode) {
      throw new Error('Inconsistent receipt outcome');
    }
    outcome={traceId:String(seq),verdict:trace.verdict,gate:trace.gate ?? null};
    if (outcome.gate) {logs.push({kind:'post-execution gate',...outcome});}
  }
  return {item:{id,index,ts,exitCode,receipt,logs,outcome}};
}
