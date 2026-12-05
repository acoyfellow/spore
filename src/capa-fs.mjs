import { IfcLattice, IFC_LABELS } from "./ifc-lattice.mjs";

function capability(service, operations) {
  return Object.freeze({
    service,
    mountPath: `/mnt/capa/${service}`,
    operations: Object.freeze(Object.fromEntries(Object.entries(operations).map(([name, spec]) => [
      name,
      Object.freeze({ required: Object.freeze(spec.required), mutating: spec.mutating }),
    ]))),
  });
}

export const CAPA_CATALOG = Object.freeze({
  stripe: capability("stripe", {
    "charges.create": { required: ["amount", "currency"], mutating: true },
    "customers.list": { required: [], mutating: false },
  }),
  gitlab: capability("gitlab", {
    "mrs.list": { required: ["project"], mutating: false },
    "mrs.comment": { required: ["project", "mrIid", "body"], mutating: true },
  }),
  jira: capability("jira", {
    "issues.get": { required: ["key"], mutating: false },
    "issues.search": { required: ["jql"], mutating: false },
  }),
  github: capability("github", {
    "prs.list": { required: ["repo"], mutating: false },
    "checks.get": { required: ["repo", "ref"], mutating: false },
  }),
});

const TAINT_MASK = IFC_LABELS.UNTRUSTED_WEB | IFC_LABELS.SECRET_ENV;

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function fail(reason, extra = {}) {
  return {
    ok: false,
    result: null,
    evidence: { verdict: "fail", reason, guestKeysExposed: 0, ...extra },
  };
}

function dryRun({ service, operation, params }) {
  return { dryRun: true, service, operation, echo: params };
}

export async function invokeCapaOperation({ service, operation, params, lattice, executor }) {
  const entry = Object.hasOwn(CAPA_CATALOG, service) ? CAPA_CATALOG[service] : undefined;
  if (!entry) {
    return fail("UNKNOWN_SERVICE");
  }
  const spec = Object.hasOwn(entry.operations, operation) ? entry.operations[operation] : undefined;
  if (!spec) {
    return fail("UNKNOWN_OPERATION");
  }
  const input = params && typeof params === "object" ? params : {};
  const missing = spec.required.filter((field) => input[field] === undefined || input[field] === null || input[field] === "");
  if (missing.length > 0) {
    return fail("MISSING_PARAMS", { missing });
  }
  const mask = (lattice ?? new IfcLattice()).labelMask();
  if (spec.mutating && (mask & TAINT_MASK) !== 0) {
    return fail("IFC_TAINT_BLOCKED", { tainted: true });
  }
  let result;
  try {
    result = executor ? await executor({ service, operation, params: input }) : dryRun({ service, operation, params: input });
  } catch (error) {
    return fail("EXECUTOR_ERROR", { message: String(error?.message ?? error) });
  }
  const sha256 = await sha256Hex(JSON.stringify({ service, operation, params: input, result, verdict: "pass" }));
  return {
    ok: true,
    service,
    operation,
    result,
    evidence: {
      verdict: "pass",
      sha256,
      mutating: spec.mutating,
      guestKeysExposed: 0,
      policy: "zero-key-host-binding",
      ts: Date.now(),
    },
  };
}

export function projectCapaPlan9Tree() {
  const tree = new Map();
  const services = Object.keys(CAPA_CATALOG);
  tree.set("/mnt/capa/README", "Zero-key proof-carrying capabilities. Write JSON to <svc>/invoke; read evidence back.\n");
  tree.set("/mnt/capa/services", services.join("\n") + "\n");
  for (const service of services) {
    const entry = CAPA_CATALOG[service];
    tree.set(`${entry.mountPath}/schema.json`, JSON.stringify(entry, null, 2));
    tree.set(`${entry.mountPath}/invoke`, "");
  }
  return tree;
}
