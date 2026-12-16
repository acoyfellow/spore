// Keep a compact inspection record separate from the bounded telemetry ring.
// Never persist command shapes, paths, actor IDs or box IDs in this archive.
export function traceSequence(id) {
  if (typeof id!=='string' || id.length>16 || !/^[1-9][0-9]*$/.test(id)) {return null;}
  const n=Number(id);
  return Number.isSafeInteger(n) && String(n)===id ? n : null;
}

export function initTraceHistory(sql) {
  sql.exec(`CREATE TABLE IF NOT EXISTS trace_history (
    seq INTEGER PRIMARY KEY, run_id TEXT NOT NULL, detail TEXT NOT NULL
  )`);
  sql.exec('CREATE INDEX IF NOT EXISTS trace_history_run ON trace_history(run_id,seq) WHERE run_id != \'\'');
  sql.exec(`CREATE INDEX IF NOT EXISTS trace_history_receipt ON trace_history(json_extract(detail,'$.receiptRun'))
    WHERE json_extract(detail,'$.receiptRun') IS NOT NULL`);
  const [last]=sql.exec('SELECT max(seq) AS n FROM trace_history');
  return last.n ?? 0;
}

export function archiveTrace(sql,entry,fields) {
  const {seq_no,kind,ts,verdict,exit_code,wall_ms,syscall_count}=entry;
  // Do not group on the analytics field: that value is clipped to 40 characters.
  const run_id=typeof fields.runId==='string' && fields.runId.length<=128 ? fields.runId : '';
  const receipt=fields.receipt;
  const receiptRun=receipt && Number.isSafeInteger(receipt.index) && receipt.index>=0 && /^[a-f0-9]{64}$/.test(receipt.entryHash)
    ? `r${receipt.index}-${receipt.entryHash}` : undefined;
  const detail={id:String(seq_no),seq_no,kind,ts,verdict,exit_code,wall_ms,syscall_count,run_id,receiptRun,gate:fields.gate};
  sql.exec('INSERT INTO trace_history(seq,run_id,detail) VALUES(?,?,?)',seq_no,run_id,JSON.stringify(detail));
}

export function readTraceHistory(sql,id,replay=false) {
  let rows;
  if (!id) {
    rows=[...sql.exec('SELECT seq,detail FROM trace_history ORDER BY seq DESC LIMIT 60')].reverse();
  } else {
    const seq=traceSequence(id);
    if (seq) {
      rows=[...sql.exec('SELECT seq,detail FROM trace_history WHERE seq=?',seq)];
    } else if (replay && !/^\d+$/.test(id) && id.length<=128) {
      rows=[...sql.exec("SELECT seq,detail FROM trace_history WHERE run_id != '' AND run_id=? ORDER BY seq LIMIT 301",id)];
      if (rows.length>300) {throw new RangeError('Replay exceeds inspection budget');}
    } else {return {traces:[]};}
  }
  const traces=rows.map(({seq,detail})=>{
    const item=JSON.parse(detail);
    if (item.seq_no!==seq || item.id!==String(seq)) {throw new Error('Inconsistent trace sequence');}
    return item;
  });
  return {traces};
}
