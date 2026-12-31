import { sha256Hex } from "./preview-prebuilt.mjs";

export const RELEASE_POLICY_PATH = "spore-release.json";
export const RELEASE_POLICY_SCHEMA = "spore.release-policy.v1";
export const RELEASE_RECEIPT_SCHEMA = "spore.release-receipt.v1";

const isCount = (value) => Number.isInteger(value) && value >= 0;
const isRecord = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const isException = (value) => isRecord(value) && typeof value.reason === "string" && value.reason.trim() !== "" && isCount(value.pass) && isCount(value.fail);

export async function readReleasePolicy(workspace) {
  const source = workspace.get(RELEASE_POLICY_PATH);
  if (!source) {throw new Error(`This workspace has no ${RELEASE_POLICY_PATH}`);}
  const bytes = typeof source === "string" ? new TextEncoder().encode(source) : source;
  let policy;
  try {
    policy = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Error(`${RELEASE_POLICY_PATH} is not valid JSON`);
  }
  const { schema, checks, exceptions } = policy || {};
  const hasChecks = Array.isArray(checks) && checks.length > 0 && checks.every((name) => typeof name === "string") && new Set(checks).size === checks.length;
  if (schema !== RELEASE_POLICY_SCHEMA || !hasChecks || !isRecord(exceptions) || !Object.values(exceptions).every(isException)) {
    throw new Error(`${RELEASE_POLICY_PATH} needs schema ${RELEASE_POLICY_SCHEMA}, a list of checks, and a reason, pass and fail count for each exception`);
  }
  return { policy, policySha256: await sha256Hex(bytes) };
}

export function findCheckProblem({ checks, valid, required, expected }) {
  const list = (reason, names) => (names.length ? { error: reason, checks: names } : null);
  const names = checks.map(({ receipt }) => receipt.check);
  return list("These checks were not signed by this Spore", names.filter((_name, index) => !valid[index])) ||
    list("These checks are from other code, another Spore version or another runner. Run them again", checks.filter(({ receipt }) => Object.entries(expected).some(([key, value]) => receipt[key] !== value)).map(({ receipt }) => receipt.check)) ||
    list("These checks have more than one receipt", [...new Set(names.filter((name, index) => names.indexOf(name) !== index))]) ||
    list(`These checks are not required by ${RELEASE_POLICY_PATH}`, names.filter((name) => !required.includes(name))) ||
    list("These required checks have no receipt", required.filter((name) => !names.includes(name)));
}

export function judgeRelease({ policy, receipts, checks, staleFiles = [] }) {
  const blockers = [];
  const exceptionsUsed = [];
  for (const { receipt } of receipts) {
    const { file, ok, pass, fail } = receipt;
    if (ok === true) {continue;}
    const exception = Object.hasOwn(policy.exceptions, file) ? policy.exceptions[file] : null;
    if (!exception) {
      blockers.push(`${file} failed`);
    } else if (pass < exception.pass || fail > exception.fail) {
      blockers.push(`${file} got worse: ${pass} passed and ${fail} failed, but its exception allows ${exception.pass} and ${exception.fail}`);
    } else {
      exceptionsUsed.push(file);
    }
  }
  for (const { receipt } of checks) {
    if (receipt.ok !== true) {blockers.push(`${receipt.check} failed`);}
  }
  for (const name of staleFiles) {blockers.push(`${name} was built from different source files`);}
  return {
    ok: blockers.length === 0,
    blockers: blockers.sort(),
    exceptionsUsed: exceptionsUsed.sort((a, b) => a.localeCompare(b)),
    exceptionsUnused: Object.keys(policy.exceptions).filter((file) => !receipts.some(({ receipt }) => receipt.file === file && receipt.ok !== true)).sort(),
    checks: Object.fromEntries(checks.map(({ receipt, receiptSha256 }) => [receipt.check, receiptSha256])),
  };
}
