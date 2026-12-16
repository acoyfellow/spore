import {evaluateRailChecks,parseRailConfig} from '../rail-gate.mjs';

// Static Rail checks are not a build. Never run commands from a proposed tree,
// and never treat a release's caller-supplied commit label as CI provenance.
export function policyState(valid,zero,pending) {
  if (valid!==true || zero!==true) {return 'failed';}
  if (pending!==0) {return 'incomplete';}
  return 'passed';
}

export async function inspectPolicy(headOid,fileMap) {
  const parsed=parseRailConfig(fileMap);
  const result=await evaluateRailChecks({fileMap,railConfig:{requireZeroContainers:true,checks:[]}});
  const zero=result.checks.find(c=>c.name==='zero-containers')?.ok===true;
  const pending=parsed.ok ? parsed.config.checks.length : null;
  return {headOid,valid:parsed.ok,zero,pending,state:policyState(parsed.ok,zero,pending)};
}

export function storePolicy(sql,pull,report) {
  sql.exec(`CREATE TABLE IF NOT EXISTS pull_policy (
    pull INTEGER NOT NULL, sha TEXT NOT NULL, checked TEXT NOT NULL, detail TEXT NOT NULL,
    PRIMARY KEY(pull,sha))`);
  sql.exec('INSERT OR REPLACE INTO pull_policy(pull,sha,checked,detail) VALUES(?,?,?,?)',pull,report.headOid,new Date().toISOString(),JSON.stringify(report));
}

export function readPolicy(sql,pull,sha) {
  const [table]=sql.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='pull_policy'");
  if (!table) {return null;}
  const [row]=sql.exec('SELECT checked,detail FROM pull_policy WHERE pull=? AND sha=?',pull,sha);
  if (!row) {return null;}
  const {headOid,valid,zero,pending,state}=JSON.parse(row.detail);
  if (sha!==headOid || state!==policyState(valid,zero,pending)) {throw new Error('Inconsistent policy result');}
  return {headOid,valid,zero,pending,state,checked:row.checked};
}
