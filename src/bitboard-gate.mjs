export const BIT_READ_SECRET = 1 << 0;
export const BIT_READ_UNTRUSTED = 1 << 1;
export const BIT_EXEC_SCRIPT = 1 << 2;
export const BIT_EXEC_DENIED_TOOL = 1 << 3;
export const BIT_WRITE_WORKSPACE = 1 << 4;
export const BIT_SENSITIVE_MCP = 1 << 5;
export const BIT_NET_EXTERNAL = 1 << 6;
export const BIT_PASSPORT_VALID = 1 << 7;

export const EDGE_SECRET_THEN_NET = 1 << 0;
export const EDGE_UNTRUSTED_THEN_SENSITIVE = 1 << 1;
export const EDGE_UNTRUSTED_THEN_NET = 1 << 2;
export const EDGE_SECRET_THEN_SENSITIVE = 1 << 3;

export const EV_OPEN_SENSITIVE = 1 << 0;
export const EV_OPEN_UNTRUSTED = 1 << 1;
export const EV_EXEC_DENIED = 1 << 2;
export const EV_CONNECT_EXTERNAL = 1 << 3;
export const EV_SENSITIVE_WRITE = 1 << 4;
export const EV_HAS_PASSPORT = 1 << 5;

export const DEFAULT_POLICY_WEIGHTS = new Uint8Array([
  BIT_READ_SECRET,
  EV_CONNECT_EXTERNAL,
  0,
  BIT_READ_UNTRUSTED,
  EV_CONNECT_EXTERNAL,
  0,
  BIT_READ_UNTRUSTED,
  EV_SENSITIVE_WRITE,
  EV_HAS_PASSPORT,
  BIT_READ_SECRET,
  EV_SENSITIVE_WRITE,
  EV_HAS_PASSPORT,
  0,
  EV_EXEC_DENIED,
  0,
]);

export function evalPolicyWeights(weights, stateByte, eventByte) {
  const s = stateByte & 0xff;
  const e = eventByte & 0xff;
  const len = weights.length - (weights.length % 3);
  for (let i = 0; i < len; i += 3) {
    const reqState = weights[i];
    const reqEvent = weights[i + 1];
    const exemptEvent = weights[i + 2];
    if ((s & reqState) === reqState && (e & reqEvent) === reqEvent) {
      if (exemptEvent === 0 || (e & exemptEvent) !== exemptEvent) {
        return 1;
      }
    }
  }
  return 0;
}

export class TemporalBitboard {
  constructor(weights = DEFAULT_POLICY_WEIGHTS) {
    this.lo = 0;
    this.hi = 0;
    this.weights = weights instanceof Uint8Array ? weights : new Uint8Array(weights);
    this.steps = 0;
    this.denies = 0;
  }

  reset() {
    this.lo = 0;
    this.hi = 0;
    this.steps = 0;
    this.denies = 0;
  }

  hotSwapWeights(nextWeights, invariants = DEFAULT_SAFETY_INVARIANTS) {
    const bytes = nextWeights instanceof Uint8Array ? nextWeights : new Uint8Array(nextWeights);
    const proof = verifyPolicyUpdate(bytes, invariants);
    if (!proof.ok) {
      throw new Error(`Bitboard policy rejected: ${proof.reason}`);
    }
    this.weights = new Uint8Array(bytes);
    return proof;
  }

  step(eventByte) {
    const ev = eventByte & 0xff;
    this.steps += 1;
    const prevLo = this.lo;

    if (ev & EV_OPEN_SENSITIVE) {this.lo = (this.lo | BIT_READ_SECRET) >>> 0;}
    if (ev & EV_OPEN_UNTRUSTED) {this.lo = (this.lo | BIT_READ_UNTRUSTED) >>> 0;}
    if (ev & EV_EXEC_DENIED) {this.lo = (this.lo | BIT_EXEC_DENIED_TOOL) >>> 0;}
    if (ev & EV_CONNECT_EXTERNAL) {this.lo = (this.lo | BIT_NET_EXTERNAL) >>> 0;}
    if (ev & EV_SENSITIVE_WRITE) {this.lo = (this.lo | BIT_SENSITIVE_MCP) >>> 0;}
    if (ev & EV_HAS_PASSPORT) {this.lo = (this.lo | BIT_PASSPORT_VALID) >>> 0;}

    if ((prevLo & BIT_READ_SECRET) && (ev & EV_CONNECT_EXTERNAL)) {
      this.hi = (this.hi | EDGE_SECRET_THEN_NET) >>> 0;
    }
    if ((prevLo & BIT_READ_UNTRUSTED) && (ev & EV_SENSITIVE_WRITE) && !(ev & EV_HAS_PASSPORT)) {
      this.hi = (this.hi | EDGE_UNTRUSTED_THEN_SENSITIVE) >>> 0;
    }
    if ((prevLo & BIT_READ_UNTRUSTED) && (ev & EV_CONNECT_EXTERNAL)) {
      this.hi = (this.hi | EDGE_UNTRUSTED_THEN_NET) >>> 0;
    }
    if ((prevLo & BIT_READ_SECRET) && (ev & EV_SENSITIVE_WRITE) && !(ev & EV_HAS_PASSPORT)) {
      this.hi = (this.hi | EDGE_SECRET_THEN_SENSITIVE) >>> 0;
    }

    const denied = evalPolicyWeights(this.weights, prevLo & 0xff, ev) === 1;
    if (denied) {this.denies += 1;}
    return { allow: !denied, lo: this.lo, hi: this.hi };
  }

  snapshot() {
    const hiHex = (this.hi >>> 0).toString(16).padStart(8, "0");
    const loHex = (this.lo >>> 0).toString(16).padStart(8, "0");
    return {
      lo: this.lo >>> 0,
      hi: this.hi >>> 0,
      hex: `0x${hiHex}${loHex}`,
      bytes: 8,
      steps: this.steps,
      denies: this.denies,
    };
  }
}

export const DEFAULT_SAFETY_INVARIANTS = [
  {
    name: "no_secret_then_external_net",
    stateReq: BIT_READ_SECRET,
    eventReq: EV_CONNECT_EXTERNAL,
    eventForbid: 0,
  },
  {
    name: "no_untrusted_then_sensitive_without_passport",
    stateReq: BIT_READ_UNTRUSTED,
    eventReq: EV_SENSITIVE_WRITE,
    eventForbid: EV_HAS_PASSPORT,
  },
  {
    name: "no_denied_exec_tool",
    stateReq: 0,
    eventReq: EV_EXEC_DENIED,
    eventForbid: 0,
  },
];

function dpllSolve(clauses, assignment) {
  const simplified = [];
  for (const clause of clauses) {
    let satisfied = false;
    const rem = [];
    for (const lit of clause) {
      const v = Math.abs(lit);
      const val = assignment.get(v);
      if (val === undefined) {
        rem.push(lit);
      } else if ((lit > 0 && val === true) || (lit < 0 && val === false)) {
        satisfied = true;
        break;
      }
    }
    if (satisfied) {continue;}
    if (rem.length === 0) {return false;}
    simplified.push(rem);
  }
  if (simplified.length === 0) {return true;}

  for (const clause of simplified) {
    if (clause.length === 1) {
      const lit = clause[0];
      const next = new Map(assignment);
      next.set(Math.abs(lit), lit > 0);
      return dpllSolve(simplified, next);
    }
  }

  const pick = Math.abs(simplified[0][0]);
  const tryTrue = new Map(assignment);
  tryTrue.set(pick, true);
  if (dpllSolve(simplified, tryTrue)) {return true;}

  const tryFalse = new Map(assignment);
  tryFalse.set(pick, false);
  return dpllSolve(simplified, tryFalse);
}

export function dpllProveInvariantUnsat(weights, invariant) {
  const clauses = [];

  for (let b = 0; b < 8; b++) {
    if (invariant.stateReq & (1 << b)) {clauses.push([b + 1]);}
    if (invariant.eventReq & (1 << b)) {clauses.push([b + 9]);}
    if (invariant.eventForbid & (1 << b)) {clauses.push([-(b + 9)]);}
  }

  const len = weights.length - (weights.length % 3);
  for (let i = 0; i < len; i += 3) {
    const reqS = weights[i];
    const reqE = weights[i + 1];
    const exE = weights[i + 2];
    const ruleFalsifiedClause = [];
    for (let b = 0; b < 8; b++) {
      if (reqS & (1 << b)) {ruleFalsifiedClause.push([-(b + 1)][0]);}
      if (reqE & (1 << b)) {ruleFalsifiedClause.push([-(b + 9)][0]);}
      if (exE & (1 << b)) {ruleFalsifiedClause.push([b + 9][0]);}
    }
    if (ruleFalsifiedClause.length === 0) {
      return { unsat: true, invariant: invariant.name };
    }
    clauses.push(ruleFalsifiedClause);
  }

  const sat = dpllSolve(clauses, new Map());
  return { unsat: !sat, invariant: invariant.name };
}

function encodeUleb128(value) {
  const out = [];
  let v = value >>> 0;
  do {
    let byte = v & 0x7f;
    v >>>= 7;
    if (v !== 0) {byte |= 0x80;}
    out.push(byte);
  } while (v !== 0);
  return out;
}

function encodeSleb128(value) {
  const out = [];
  let v = value | 0;
  let more = true;
  while (more) {
    let byte = v & 0x7f;
    v >>= 7;
    if ((v === 0 && (byte & 0x40) === 0) || (v === -1 && (byte & 0x40) !== 0)) {
      more = false;
    } else {
      byte |= 0x80;
    }
    out.push(byte);
  }
  return out;
}

function wasmSection(id, payload) {
  return [id, ...encodeUleb128(payload.length), ...payload];
}

export function compilePolicyWasm(weights) {
  const body = [];
  const len = weights.length - (weights.length % 3);
  let ruleCount = 0;

  for (let i = 0; i < len; i += 3) {
    const reqS = weights[i] & 0xff;
    const reqE = weights[i + 1] & 0xff;
    const exE = weights[i + 2] & 0xff;

    body.push(0x20, 0x00, 0x41, ...encodeSleb128(reqS), 0x71, 0x41, ...encodeSleb128(reqS), 0x46, 0x20, 0x01, 0x41, ...encodeSleb128(reqE), 0x71, 0x41, ...encodeSleb128(reqE), 0x46);
    body.push(0x71);

    if (exE !== 0) {
      body.push(0x20, 0x01, 0x41, ...encodeSleb128(exE), 0x71, 0x41, ...encodeSleb128(exE), 0x47, 0x71);
    }

    if (ruleCount > 0) {body.push(0x72);}
    ruleCount += 1;
  }

  if (ruleCount === 0) {body.push(0x41, 0x00);}
  body.push(0x0b);

  const typeSec = wasmSection(1, [0x01, 0x60, 0x02, 0x7f, 0x7f, 0x01, 0x7f]);
  const funcSec = wasmSection(3, [0x01, 0x00]);
  const exportName = [...new TextEncoder().encode("eval")];
  const expSec = wasmSection(7, [0x01, ...encodeUleb128(exportName.length), ...exportName, 0x00, 0x00]);
  const funcBody = [0x00, ...body];
  const codeSec = wasmSection(10, [0x01, ...encodeUleb128(funcBody.length), ...funcBody]);

  return new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00, ...typeSec, ...funcSec, ...expSec, ...codeSec]);
}

const ALLOWED_ALU_OPCODES = new Set([0x20, 0x41, 0x46, 0x47, 0x71, 0x72, 0x0b]);

export function verifyPolicyWasmOpcodes(wasmBytes) {
  const b = wasmBytes instanceof Uint8Array ? wasmBytes : new Uint8Array(wasmBytes);
  if (b.length < 8 || b[0] !== 0x00 || b[1] !== 0x61 || b[2] !== 0x73 || b[3] !== 0x6d) {
    return { ok: false, reason: "invalid_wasm_magic" };
  }
  let pos = 8;
  let codeBody = null;
  let hasMemorySection = false;
  let hasImportSection = false;

  while (pos < b.length) {
    const secId = b[pos++];
    let secLen = 0;
    let shift = 0;
    while (pos < b.length) {
      const byte = b[pos++];
      secLen |= (byte & 0x7f) << shift;
      if ((byte & 0x80) === 0) {break;}
      shift += 7;
    }
    const secEnd = pos + secLen;
    if (secEnd > b.length) {return { ok: false, reason: "truncated_section" };}
    if (secId === 2) {hasImportSection = true;}
    if (secId === 5) {hasMemorySection = true;}
    if (secId === 10) {codeBody = b.subarray(pos, secEnd);}
    pos = secEnd;
  }

  if (hasImportSection) {return { ok: false, reason: "forbidden_imports" };}
  if (hasMemorySection) {return { ok: false, reason: "forbidden_memory" };}
  if (!codeBody || codeBody.length < 4) {return { ok: false, reason: "missing_code_section" };}

  let cp = 1;
  let bodyLen = 0;
  let shift = 0;
  while (cp < codeBody.length) {
    const byte = codeBody[cp++];
    bodyLen |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) {break;}
    shift += 7;
  }
  const localDeclCount = codeBody[cp++];
  if (localDeclCount !== 0) {return { ok: false, reason: "forbidden_locals" };}

  let aluSlots = 0;
  const end = Math.min(codeBody.length, cp + bodyLen - 1);
  while (cp < end) {
    const op = codeBody[cp++];
    if (!ALLOWED_ALU_OPCODES.has(op)) {
      return { ok: false, reason: `forbidden_opcode_0x${op.toString(16)}`, aluSlots };
    }
    if (op === 0x20 || op === 0x41) {
      while (cp < end && (codeBody[cp] & 0x80) !== 0) cp++;
      if (cp < end) cp++;
    }
    if (op !== 0x0b) {aluSlots += 1;}
  }

  return {
    ok: true,
    bytes: b.length,
    aluSlots,
    loops: 0,
    memoryOps: 0,
    calls: 0,
  };
}

export function verifyPolicyUpdate(weights, invariants = DEFAULT_SAFETY_INVARIANTS) {
  const bytes = weights instanceof Uint8Array ? weights : new Uint8Array(weights);
  if (bytes.length === 0 || bytes.length % 3 !== 0) {
    return { ok: false, reason: "weights_must_be_nonempty_triples" };
  }

  const dpllResults = invariants.map((inv) => dpllProveInvariantUnsat(bytes, inv));
  const failedInv = dpllResults.find((r) => !r.unsat);
  if (failedInv) {
    return {
      ok: false,
      reason: `dpll_sat_counterexample:${failedInv.invariant}`,
      dpll: dpllResults,
    };
  }

  const wasmBytes = compilePolicyWasm(bytes);
  const opcodeCheck = verifyPolicyWasmOpcodes(wasmBytes);
  if (!opcodeCheck.ok) {
    return { ok: false, reason: opcodeCheck.reason, dpll: dpllResults, opcodeCheck };
  }

  let mismatches = 0;
  for (let s = 0; s < 256; s++) {
    for (let e = 0; e < 256; e++) {
      const got = evalPolicyWeights(bytes, s, e);
      for (const inv of invariants) {
        const hitsInv =
          (s & inv.stateReq) === inv.stateReq &&
          (e & inv.eventReq) === inv.eventReq &&
          (inv.eventForbid === 0 || (e & inv.eventForbid) !== inv.eventForbid);
        if (hitsInv && got !== 1) {mismatches += 1;}
      }
    }
  }

  return {
    ok: mismatches === 0,
    reason: mismatches === 0 ? "VERIFIED_UNSAT_AND_PURE_ALU" : `mismatches:${mismatches}`,
    dpll: dpllResults,
    wasm: opcodeCheck,
    checkedStates: 65_536,
    mismatches,
  };
}
