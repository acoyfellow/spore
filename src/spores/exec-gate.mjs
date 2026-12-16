import {parseSemguardJson,SEMGUARD_CHECK_CMD} from '../semguard.mjs';

export function gateOutcome(result,report) {
  if (!result || result.blocked || !Number.isInteger(result.exitCode) || report?.ok!==true) {return 'unavailable';}
  if (report.passed!==true || report.counts?.errors>0) {return 'rejected';}
  return result.exitCode===0 ? 'passed' : 'unavailable';
}

// Caller holds the workspace queue from before the first process through restore.
// A checker failure is not a policy finding. Neither can publish a passing result.
export async function checkExecutionGate(run,timeoutMs) {
  let result;
  try {
    result=await run('/bin/sh',['-c',SEMGUARD_CHECK_CMD],{
      cwd:'/workspace',timeoutMs:timeoutMs || 25_000,shadow:true,
      outerCmd:SEMGUARD_CHECK_CMD,stepKind:'semguard',stepSummary:'semguard:gate',wardenAction:'ALLOW',
    });
  } catch {
    return {gate:'unavailable',report:{ok:false,passed:false,violations:[]}};
  }
  const report=parseSemguardJson(result.stdout);
  const gate=gateOutcome(result,report);
  return {gate,report:{...report,passed:gate==='passed'}};
}
