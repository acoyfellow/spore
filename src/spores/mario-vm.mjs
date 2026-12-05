const SLASH = String.fromCharCode(47);
const INTERNAL_ORIGIN = `https:${SLASH}${SLASH}spore.internal`;
const ENC = new TextEncoder();

export const MARIO_OPCODES = Object.freeze({
  PUSH: 1,
  LOAD: 2,
  STORE: 3,
  ADD: 4,
  SUB: 5,
  MUL: 6,
  EQ: 7,
  LT: 8,
  JMP: 9,
  JZ: 10,
  YIELD: 11,
  DENY: 12,
  ALLOW: 13,
  HALT: 14,
});

export const MARIO_MAGIC = "MVM1";
export const MARIO_MAX_REGS = 16;
export const MARIO_MAX_STACK = 64;
export const MARIO_MAX_NAME = 31;
export const MARIO_MAX_CODE = 4096;

export const MARIO_POLICY_DSL = "set budget 10; set cost 3; sub budget cost; yield; if tainted deny; allow;";
export const MARIO_FREEZE_DSL = "set x 10; set y 3; add x y; mul x y; yield; sub x y; if tainted deny; allow;";
export const MARIO_LOOP_DSL = "set x 1; loop;";

const VERDICTS = ["", "ALLOW", "DENY", "HALT", "DENY_GAS", "DENY_FAULT"];
const STATE_MAGIC = [0x4d, 0x56, 0x53, 0x31];
const NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const INT_RE = /^-?\d+$/;
const TERMINALS = { deny: "DENY", allow: "ALLOW", halt: "HALT", yield: "YIELD" };
const GAS_LIMIT_MAX = 1_000_000;

function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(hex) {
  if (typeof hex !== "string" || hex.length % 2 !== 0 || !/^[0-9a-f]*$/i.test(hex)) {return null;}
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);}
  return out;
}

function checksum16(bytes) {
  let h = 0x811c9dc5;
  for (const b of bytes) {h = Math.imul(h ^ b, 0x01000193) >>> 0;}
  return h & 0xffff;
}

function i32(value) {
  return value | 0;
}

function parseBytecode(bytecode) {
  if (!(bytecode instanceof Uint8Array) || bytecode.length < 7) {return null;}
  for (let i = 0; i < 4; i++) {
    if (bytecode[i] !== MARIO_MAGIC.charCodeAt(i)) {return null;}
  }
  const symCount = bytecode[4];
  if (symCount > MARIO_MAX_REGS) {return null;}
  let at = 5;
  const symbols = [];
  for (let i = 0; i < symCount; i++) {
    const len = bytecode[at++];
    if (len === undefined || len === 0 || len > MARIO_MAX_NAME || at + len > bytecode.length) {return null;}
    symbols.push(String.fromCharCode(...bytecode.subarray(at, at + len)));
    at += len;
  }
  if (at + 2 > bytecode.length) {return null;}
  const codeLen = bytecode[at] | (bytecode[at + 1] << 8);
  at += 2;
  if (at + codeLen !== bytecode.length) {return null;}
  return { symbols, code: bytecode.subarray(at) };
}

function u16(value) {
  return [value & 0xff, (value >>> 8) & 0xff];
}

function i32Bytes(value) {
  const v = i32(value);
  return [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];
}

class Emitter {
  constructor() {
    this.code = [];
    this.symbols = [];
    this.instructions = 0;
  }

  op(opcode, operand = []) {
    this.code.push(opcode, ...operand);
    this.instructions++;
  }

  symbol(name) {
    let idx = this.symbols.indexOf(name);
    if (idx === -1) {
      if (name.length > MARIO_MAX_NAME || this.symbols.length >= MARIO_MAX_REGS) {return -1;}
      this.symbols.push(name);
      idx = this.symbols.length - 1;
    }
    return idx;
  }

  operand(token) {
    if (INT_RE.test(token)) {
      const n = Number(token);
      if (n < -2147483648 || n > 2147483647) {return "integer out of range";}
      this.op(MARIO_OPCODES.PUSH, i32Bytes(n));
      return null;
    }
    if (!NAME_RE.test(token)) {return `bad operand '${token}'`;}
    const idx = this.symbol(token);
    if (idx < 0) {return `too many variables or name too long '${token}'`;}
    this.op(MARIO_OPCODES.LOAD, [idx]);
    return null;
  }

  target(token) {
    if (!NAME_RE.test(token)) {return `bad variable '${token}'`;}
    const idx = this.symbol(token);
    return idx < 0 ? `too many variables or name too long '${token}'` : idx;
  }
}

function emitTerminal(em, word) {
  em.op(MARIO_OPCODES[TERMINALS[word]]);
}

function emitBinary(em, name, words) {
  const arith = { add: MARIO_OPCODES.ADD, sub: MARIO_OPCODES.SUB, mul: MARIO_OPCODES.MUL };
  if (words.length !== 3) {return `${name} needs 2 operands`;}
  const dest = em.target(words[1]);
  if (typeof dest === "string") {return dest;}
  const err = em.operand(words[1]) ?? em.operand(words[2]);
  if (err) {return err;}
  em.op(arith[name]);
  em.op(MARIO_OPCODES.STORE, [dest]);
  return null;
}

function emitCompare(em, name, words) {
  if (words.length !== 4) {return `${name} needs dest and 2 operands`;}
  const dest = em.target(words[1]);
  if (typeof dest === "string") {return dest;}
  const err = em.operand(words[2]) ?? em.operand(words[3]);
  if (err) {return err;}
  em.op(name === "eq" ? MARIO_OPCODES.EQ : MARIO_OPCODES.LT);
  em.op(MARIO_OPCODES.STORE, [dest]);
  return null;
}

function emitSet(em, words) {
  if (words.length !== 3) {return "set needs variable and value";}
  const dest = em.target(words[1]);
  if (typeof dest === "string") {return dest;}
  const err = em.operand(words[2]);
  if (err) {return err;}
  em.op(MARIO_OPCODES.STORE, [dest]);
  return null;
}

function emitIf(em, words) {
  if (words.length !== 3 || !Object.hasOwn(TERMINALS, words[2])) {return "if needs: if <var> deny|allow|halt|yield";}
  const err = em.operand(words[1]);
  if (err) {return err;}
  const skipTo = em.code.length + 3 + 1;
  em.op(MARIO_OPCODES.JZ, u16(skipTo));
  emitTerminal(em, words[2]);
  return null;
}

function emitStatement(em, words) {
  const head = words[0];
  if (head === "set") {return emitSet(em, words);}
  if (head === "add" || head === "sub" || head === "mul") {return emitBinary(em, head, words);}
  if (head === "eq" || head === "lt") {return emitCompare(em, head, words);}
  if (head === "if") {return emitIf(em, words);}
  if (head === "loop") {
    if (words.length !== 1) {return "loop takes no operands";}
    em.op(MARIO_OPCODES.JMP, u16(em.code.length));
    return null;
  }
  if (Object.hasOwn(TERMINALS, head)) {
    if (words.length !== 1) {return `${head} takes no operands`;}
    emitTerminal(em, head);
    return null;
  }
  return `unknown statement '${head}'`;
}

export function compileDslToBytecode(source) {
  if (typeof source !== "string") {return { ok: false, error: "source must be a string" };}
  const em = new Emitter();
  const statements = source
    .split(/[;\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (statements.length === 0) {return { ok: false, error: "empty program" };}
  for (const [index, statement] of statements.entries()) {
    const error = emitStatement(em, statement.split(/\s+/));
    if (error) {return { ok: false, error: `statement ${index + 1}: ${error}` };}
  }
  if (em.code.length > MARIO_MAX_CODE) {return { ok: false, error: "program too large" };}
  const header = [...ENC.encode(MARIO_MAGIC), em.symbols.length];
  for (const name of em.symbols) {header.push(name.length, ...ENC.encode(name));}
  const bytecode = Uint8Array.from([...header, ...u16(em.code.length), ...em.code]);
  return { ok: true, bytecode, bcdumpHex: bytesToHex(bytecode), instructions: em.instructions };
}

export function serializeVmState(state) {
  const bytecode = hexToBytes(state.bytecodeHex);
  if (!bytecode || !parseBytecode(bytecode)) {throw new TypeError("invalid bytecode");}
  const verdict = VERDICTS.indexOf(state.verdict ?? "");
  if (verdict < 0) {throw new TypeError("invalid verdict");}
  if (state.regs.length > MARIO_MAX_REGS || state.stack.length > MARIO_MAX_STACK) {
    throw new RangeError("state too large");
  }
  const body = [
    ...STATE_MAGIC,
    ...u16(state.pc),
    ...i32Bytes(state.gasLeft),
    state.yielded ? 1 : 0,
    verdict,
    state.regs.length,
    ...state.regs.flatMap(i32Bytes),
    state.stack.length,
    ...state.stack.flatMap(i32Bytes),
    ...u16(bytecode.length),
    ...bytecode,
  ];
  return bytesToHex([...body, ...u16(checksum16(body))]);
}

function readI32(bytes, at) {
  return i32(bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16) | (bytes[at + 3] << 24));
}

function readList(bytes, cursor) {
  const count = bytes[cursor.at++];
  const out = [];
  for (let i = 0; i < count; i++) {
    if (cursor.at + 4 > bytes.length) {return null;}
    out.push(readI32(bytes, cursor.at));
    cursor.at += 4;
  }
  return out;
}

export function deserializeVmState(hex) {
  const bytes = hexToBytes(hex);
  if (!bytes || bytes.length < 20) {return null;}
  const body = bytes.subarray(0, bytes.length - 2);
  if (checksum16(body) !== (bytes[bytes.length - 2] | (bytes[bytes.length - 1] << 8))) {return null;}
  for (let i = 0; i < 4; i++) {
    if (bytes[i] !== STATE_MAGIC[i]) {return null;}
  }
  const pc = bytes[4] | (bytes[5] << 8);
  const gasLeft = readI32(bytes, 6);
  const yielded = bytes[10];
  const verdictIndex = bytes[11];
  if (yielded > 1 || verdictIndex >= VERDICTS.length || gasLeft < 0) {return null;}
  const cursor = { at: 12 };
  const regs = readList(bytes, cursor);
  const stack = regs && readList(bytes, cursor);
  if (!regs || !stack || regs.length > MARIO_MAX_REGS || stack.length > MARIO_MAX_STACK) {return null;}
  if (cursor.at + 2 > body.length) {return null;}
  const codeBytes = bytes[cursor.at] | (bytes[cursor.at + 1] << 8);
  cursor.at += 2;
  if (cursor.at + codeBytes !== body.length) {return null;}
  const bytecode = body.subarray(cursor.at);
  const parsed = parseBytecode(bytecode);
  if (!parsed || pc > parsed.code.length) {return null;}
  return {
    pc,
    gasLeft,
    stack,
    regs,
    yielded: yielded === 1,
    verdict: VERDICTS[verdictIndex] || null,
    bytecodeHex: bytesToHex(bytecode),
  };
}

function freshState(parsed, bytecode, envVars, gasLimit) {
  const regs = parsed.symbols.map((name) => {
    const raw = envVars[name];
    return raw === undefined ? 0 : i32(Number(raw));
  });
  return {
    pc: 0,
    gasLeft: gasLimit,
    stack: [],
    regs,
    yielded: false,
    verdict: null,
    bytecodeHex: bytesToHex(bytecode),
  };
}

function normalizeGas(gasLimit) {
  const n = Math.trunc(Number(gasLimit));
  return Number.isFinite(n) && n >= 0 ? Math.min(n, GAS_LIMIT_MAX) : 64;
}

function finish(state, status, verdict, gasLimit) {
  const done = { ...state, stack: [...state.stack], regs: [...state.regs], yielded: false, verdict };
  return {
    status,
    verdict,
    pc: done.pc,
    gasUsed: gasLimit - done.gasLeft,
    gasLeft: done.gasLeft,
    stack: done.stack,
    regs: done.regs,
    state: done,
  };
}

function fault(state, gasLimit) {
  return finish(state, "ERROR", "DENY_FAULT", gasLimit);
}

function executeOp(op, code, s) {
  const pop = () => s.stack.pop();
  const need = (n) => s.stack.length >= n;
  const push = (v) => {
    if (s.stack.length >= MARIO_MAX_STACK) {return false;}
    s.stack.push(i32(v));
    return true;
  };
  const binary = (fn) => {
    if (!need(2)) {return false;}
    const b = pop();
    const a = pop();
    return push(fn(a, b));
  };
  const { PUSH, LOAD, STORE, ADD, SUB, MUL, EQ, LT, JMP, JZ } = MARIO_OPCODES;
  if (op === PUSH) {
    if (s.pc + 4 > code.length) {return false;}
    const ok = push(readI32(code, s.pc));
    s.pc += 4;
    return ok;
  }
  if (op === LOAD || op === STORE) {
    const idx = code[s.pc++];
    if (idx === undefined || idx >= s.regs.length) {return false;}
    if (op === LOAD) {return push(s.regs[idx]);}
    if (!need(1)) {return false;}
    s.regs[idx] = pop();
    return true;
  }
  if (op === ADD) {return binary((a, b) => a + b);}
  if (op === SUB) {return binary((a, b) => a - b);}
  if (op === MUL) {return binary((a, b) => Math.imul(a, b));}
  if (op === EQ) {return binary((a, b) => (a === b ? 1 : 0));}
  if (op === LT) {return binary((a, b) => (a < b ? 1 : 0));}
  if (op === JMP || op === JZ) {
    if (s.pc + 2 > code.length) {return false;}
    const target = code[s.pc] | (code[s.pc + 1] << 8);
    s.pc += 2;
    if (target > code.length) {return false;}
    if (op === JMP) {
      s.pc = target;
      return true;
    }
    if (!need(1)) {return false;}
    if (pop() === 0) {s.pc = target;}
    return true;
  }
  return false;
}

export function stepMarioVm({ bytecode, state = null, envVars = {}, gasLimit = 64 } = {}) {
  const limit = normalizeGas(gasLimit);
  const bytes = bytecode ?? (state ? hexToBytes(state.bytecodeHex) : null);
  const parsed = bytes && parseBytecode(bytes);
  if (!parsed) {
    return { status: "ERROR", verdict: "DENY_FAULT", pc: 0, gasUsed: 0, gasLeft: 0, stack: [], regs: [], error: "invalid bytecode" };
  }
  const s = state
    ? { ...state, stack: [...state.stack], regs: [...state.regs], bytecodeHex: bytesToHex(bytes) }
    : freshState(parsed, bytes, envVars, limit);
  if (s.verdict) {return finish(s, s.verdict === "ALLOW" || s.verdict === "DENY" || s.verdict === "HALT" ? s.verdict : "ERROR", s.verdict, limit);}
  if (s.regs.length !== parsed.symbols.length) {return fault(s, limit);}
  s.yielded = false;
  const { code } = parsed;
  const { YIELD, DENY, ALLOW, HALT } = MARIO_OPCODES;
  for (;;) {
    if (s.pc >= code.length) {return finish(s, "HALT", "HALT", limit);}
    if (s.gasLeft <= 0) {return finish({ ...s, gasLeft: 0 }, "OUT_OF_GAS", "DENY_GAS", limit);}
    s.gasLeft--;
    const op = code[s.pc++];
    if (op === DENY) {return finish(s, "DENY", "DENY", limit);}
    if (op === ALLOW) {return finish(s, "ALLOW", "ALLOW", limit);}
    if (op === HALT) {return finish(s, "HALT", "HALT", limit);}
    if (op === YIELD) {
      s.yielded = true;
      const snapshotHex = serializeVmState(s);
      return { status: "YIELDED", pc: s.pc, gasUsed: limit - s.gasLeft, gasLeft: s.gasLeft, stack: [...s.stack], regs: [...s.regs], verdict: null, snapshotHex, state: { ...s } };
    }
    if (!executeOp(op, code, s)) {return fault(s, limit);}
  }
}

export function buildMarioVmCSource() {
  const names = Object.keys(MARIO_OPCODES).join(", ");
  const enumEntries = Object.entries(MARIO_OPCODES)
    .map(([key, val]) => `OP_${key} = ${val}`)
    .join(", ");
  return `#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdint.h>

enum { ${enumEntries} };

#define MAX_REGS ${MARIO_MAX_REGS}
#define MAX_STACK ${MARIO_MAX_STACK}
#define MAX_CODE ${MARIO_MAX_CODE + 512}

static const char *opcode_names = "${names}";
static uint8_t image[MAX_CODE];
static int32_t regs[MAX_REGS];
static int32_t stack[MAX_STACK];

static int hexval(int c) {
  if (c >= '0' && c <= '9') return c - '0';
  if (c >= 'a' && c <= 'f') return c - 'a' + 10;
  if (c >= 'A' && c <= 'F') return c - 'A' + 10;
  return -1;
}

static int load_hex(const char *hex) {
  size_t n = strlen(hex);
  if (n % 2 != 0 || n / 2 > MAX_CODE) return -1;
  for (size_t i = 0; i < n / 2; i++) {
    int hi = hexval(hex[i * 2]);
    int lo = hexval(hex[i * 2 + 1]);
    if (hi < 0 || lo < 0) return -1;
    image[i] = (uint8_t)(hi * 16 + lo);
  }
  return (int)(n / 2);
}

static int parse_csv(const char *text, long *out, int max) {
  int count = 0;
  const char *p = text;
  if (strcmp(text, "-") == 0) return 0;
  while (*p && count < max) {
    char *end;
    out[count++] = strtol(p, &end, 10);
    if (end == p) return -1;
    p = *end == ',' ? end + 1 : end;
  }
  return count;
}

static void print_list(const int32_t *items, int n) {
  if (n == 0) { printf("-"); return; }
  for (int i = 0; i < n; i++) printf(i ? ",%d" : "%d", (int)items[i]);
}

static void report(const char *status, const char *verdict, unsigned pc, long gas, long limit, int sp, int nregs) {
  printf("STATUS=%s VERDICT=%s PC=%u GAS=%ld USED=%ld REGS=", status, verdict, pc, gas, limit - gas);
  print_list(regs, nregs);
  printf(" STACK=");
  print_list(stack, sp);
  printf(" STATE=%u,%ld,%d", pc, gas, nregs);
  for (int i = 0; i < nregs; i++) printf(",%d", (int)regs[i]);
  printf(",%d", sp);
  for (int i = 0; i < sp; i++) printf(",%d", (int)stack[i]);
  printf("\\n");
}

int main(int argc, char **argv) {
  if (argc < 4) return 2;
  int total = load_hex(argv[1]);
  long limit = atol(argv[2]);
  if (total < 7 || memcmp(image, "${MARIO_MAGIC}", 4) != 0) { printf("STATUS=ERROR VERDICT=DENY_FAULT\\n"); return 3; }
  int nregs = image[4];
  int at = 5;
  for (int i = 0; i < nregs; i++) at += 1 + image[at];
  unsigned clen = image[at] | (image[at + 1] << 8);
  const uint8_t *code = image + at + 2;
  if (nregs > MAX_REGS || at + 2 + (int)clen != total) { printf("STATUS=ERROR VERDICT=DENY_FAULT\\n"); return 3; }
  long vals[2 + MAX_REGS + MAX_STACK + 4];
  unsigned pc = 0;
  long gas = limit;
  int sp = 0;
  int n = parse_csv(argv[3], vals, MAX_REGS);
  for (int i = 0; i < nregs; i++) regs[i] = i < n ? (int32_t)vals[i] : 0;
  if (argc > 4) {
    long st[2 + 1 + MAX_REGS + 1 + MAX_STACK + 4];
    int m = parse_csv(argv[4], st, 2 + 1 + MAX_REGS + 1 + MAX_STACK);
    if (m < 4 || st[2] != nregs || m < 4 + nregs) { printf("STATUS=ERROR VERDICT=DENY_FAULT\\n"); return 3; }
    pc = (unsigned)st[0];
    gas = st[1];
    for (int i = 0; i < nregs; i++) regs[i] = (int32_t)st[3 + i];
    sp = (int)st[3 + nregs];
    if (sp < 0 || sp > MAX_STACK || m != 4 + nregs + sp || pc > clen) { printf("STATUS=ERROR VERDICT=DENY_FAULT\\n"); return 3; }
    for (int i = 0; i < sp; i++) stack[i] = (int32_t)st[4 + nregs + i];
  }
  for (;;) {
    if (pc >= clen) { report("HALT", "HALT", pc, gas, limit, sp, nregs); return 0; }
    if (gas <= 0) { report("OUT_OF_GAS", "DENY_GAS", pc, 0, limit, sp, nregs); return 0; }
    gas--;
    int op = code[pc++];
    if (op == OP_DENY) { report("DENY", "DENY", pc, gas, limit, sp, nregs); return 0; }
    if (op == OP_ALLOW) { report("ALLOW", "ALLOW", pc, gas, limit, sp, nregs); return 0; }
    if (op == OP_HALT) { report("HALT", "HALT", pc, gas, limit, sp, nregs); return 0; }
    if (op == OP_YIELD) { report("YIELDED", "-", pc, gas, limit, sp, nregs); return 0; }
    int bad = 0;
    if (op == OP_PUSH) {
      if (pc + 4 > clen || sp >= MAX_STACK) bad = 1;
      else {
        stack[sp++] = (int32_t)((uint32_t)code[pc] | ((uint32_t)code[pc + 1] << 8) | ((uint32_t)code[pc + 2] << 16) | ((uint32_t)code[pc + 3] << 24));
        pc += 4;
      }
    } else if (op == OP_LOAD || op == OP_STORE) {
      int idx = pc < clen ? code[pc++] : 255;
      if (idx >= nregs) bad = 1;
      else if (op == OP_LOAD) { if (sp >= MAX_STACK) bad = 1; else stack[sp++] = regs[idx]; }
      else if (sp < 1) bad = 1;
      else regs[idx] = stack[--sp];
    } else if (op >= OP_ADD && op <= OP_LT) {
      if (sp < 2) bad = 1;
      else {
        uint32_t b = (uint32_t)stack[--sp];
        uint32_t a = (uint32_t)stack[--sp];
        int32_t r = 0;
        if (op == OP_ADD) r = (int32_t)(a + b);
        if (op == OP_SUB) r = (int32_t)(a - b);
        if (op == OP_MUL) r = (int32_t)(a * b);
        if (op == OP_EQ) r = a == b;
        if (op == OP_LT) r = (int32_t)a < (int32_t)b;
        stack[sp++] = r;
      }
    } else if (op == OP_JMP || op == OP_JZ) {
      if (pc + 2 > clen) bad = 1;
      else {
        unsigned target = code[pc] | (code[pc + 1] << 8);
        pc += 2;
        if (target > clen) bad = 1;
        else if (op == OP_JMP) pc = target;
        else if (sp < 1) bad = 1;
        else if (stack[--sp] == 0) pc = target;
      }
    } else bad = 1;
    if (bad) { report("ERROR", "DENY_FAULT", pc, gas, limit, sp, nregs); return 0; }
  }
}
`;
}

function internalUrl(box, path) {
  return `${INTERNAL_ORIGIN}${path}?box=${encodeURIComponent(box)}`;
}

function labBox(baseBox, tag) {
  return `${baseBox}-${tag}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

async function resetBox(env, box) {
  const stub = env.SPORE.get(env.SPORE.idFromName(box));
  await stub.fetch(new Request(`${internalUrl(box, "/reset")}&wipe=1`, { method: "POST" })).catch(() => null);
  return stub;
}

async function putFile(stub, box, path, body) {
  const res = await stub.fetch(new Request(internalUrl(box, `/files/${path}`), { method: "PUT", body })).catch(() => null);
  return Boolean(res && res.ok);
}

async function execIn(stub, box, cmd) {
  const started = Date.now();
  const res = await stub
    .fetch(
      new Request(internalUrl(box, "/exec"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cmd, cwd: "/workspace" }),
      })
    )
    .then((r) => r.json())
    .catch((error) => ({ exitCode: -1, stdout: "", stderr: String(error) }));
  return {
    code: Number(res?.exitCode ?? res?.code ?? -1),
    stdout: String(res?.stdout || "").trim(),
    stderr: String(res?.stderr || "").trim(),
    execMs: Date.now() - started,
  };
}

function parseGuestLine(stdout) {
  const line = String(stdout || "")
    .split("\n")
    .map((row) => row.trim())
    .findLast((row) => row.startsWith("STATUS="));
  if (!line) {return null;}
  const fields = Object.fromEntries(line.split(/\s+/).map((tok) => {
    const at = tok.indexOf("=");
    return [tok.slice(0, at), tok.slice(at + 1)];
  }));
  const list = (text) => (text === "-" || text === undefined ? [] : text.split(",").map(Number));
  return {
    status: fields.STATUS,
    verdict: fields.VERDICT,
    pc: Number(fields.PC),
    gasLeft: Number(fields.GAS),
    gasUsed: Number(fields.USED),
    regs: list(fields.REGS),
    stack: list(fields.STACK),
    stateCsv: fields.STATE ?? "",
    line,
  };
}

const MARIO_C_PATH = "/workspace/mario_vm.c";
const MARIO_BIN_PATH = "/workspace/mario_vm";
const TCC_CMD = `/opt/bin/tcc -static -o ${MARIO_BIN_PATH} ${MARIO_C_PATH}`;

function regsCsv(regs) {
  return regs.length === 0 ? "-" : regs.join(",");
}

async function provisionVm(env, box, cSource) {
  const stub = env.SPORE.get(env.SPORE.idFromName(box));
  const check = await execIn(stub, box, `test -x ${MARIO_BIN_PATH} && echo CACHED`);
  if ((check.stdout || "").includes("CACHED")) {
    return { stub, compile: { ok: true, code: 0, stdout: "", stderr: "", execMs: 0, cached: true } };
  }
  await resetBox(env, box);
  await putFile(stub, box, "mario_vm.c", cSource);
  const compile = await execIn(stub, box, TCC_CMD);
  return { stub, compile };
}

async function runGuest(vm, box, bcdumpHex, gasLimit, regs, stateCsv) {
  const tail = stateCsv ? ` ${stateCsv}` : "";
  const run = await execIn(vm.stub, box, `${MARIO_BIN_PATH} ${bcdumpHex} ${gasLimit} ${regsCsv(regs)}${tail}`);
  return { run, parsed: parseGuestLine(run.stdout) };
}

function hostReference(bytecode, gasLimit) {
  let step = stepMarioVm({ bytecode, gasLimit });
  const trail = [step.status];
  while (step.status === "YIELDED") {
    step = stepMarioVm({ state: deserializeVmState(step.snapshotHex), gasLimit });
    trail.push(step.status);
  }
  return { status: step.status, verdict: step.verdict, regs: step.regs, trail };
}

function sameResult(guest, host) {
  return Boolean(guest) && guest.status === host.status && guest.verdict === host.verdict && guest.regs.join() === host.regs.join();
}

async function proveFreezeResume(env, box, cSource, gasLimit, compileA, vmB) {
  const compiled = compileDslToBytecode(MARIO_FREEZE_DSL);
  const hex = compiled.bcdumpHex;
  const regs = new Array(parseBytecode(compiled.bytecode).symbols.length).fill(0);
  const first = await runGuest(compileA, box.a, hex, gasLimit, regs, "");
  if (first.parsed?.status !== "YIELDED") {return { ok: false, error: "guest did not yield", first: first.parsed };}
  const frozenHex = serializeVmState({
    pc: first.parsed.pc,
    gasLeft: first.parsed.gasLeft,
    stack: first.parsed.stack,
    regs: first.parsed.regs,
    yielded: true,
    verdict: null,
    bytecodeHex: hex,
  });
  const targetB = vmB || (await provisionVm(env, box.b, cSource));
  const second = await runGuest(targetB, box.b, hex, gasLimit, regs, first.parsed.stateCsv);
  const reference = hostReference(compiled.bytecode, gasLimit);
  return {
    ok: sameResult(second.parsed, reference) && reference.trail.includes("YIELDED"),
    frozenSnapshotHex: frozenHex,
    frozenSnapshotBytes: frozenHex.length / 2,
    frozenAt: { pc: first.parsed.pc, gasLeft: first.parsed.gasLeft, regs: first.parsed.regs, stack: first.parsed.stack },
    boxes: { freeze: box.a, resume: box.b },
    resumed: second.parsed,
    hostReference: reference,
    match: sameResult(second.parsed, reference),
  };
}

async function proveGasExhaustion(vmA, box, gasLimit) {
  const compiled = compileDslToBytecode(MARIO_LOOP_DSL);
  const regs = [0];
  const guest = await runGuest(vmA, box, compiled.bcdumpHex, gasLimit, regs, "");
  const host = stepMarioVm({ bytecode: compiled.bytecode, gasLimit });
  return {
    ok: guest.parsed?.status === "OUT_OF_GAS" && guest.parsed.gasUsed === gasLimit && host.gasUsed === gasLimit,
    status: guest.parsed?.status ?? null,
    verdict: guest.parsed?.verdict ?? null,
    gasUsed: guest.parsed?.gasUsed ?? 0,
    gasLimit,
    hostGasUsed: host.gasUsed,
  };
}

export async function runMarioVmLab({ env, dsl, gasLimit = 64, box = "lab-mariovm" } = {}) {
  const started = Date.now();
  const limit = normalizeGas(gasLimit);
  const compiled = compileDslToBytecode(dsl ?? MARIO_POLICY_DSL);
  if (!compiled.ok) {return { ok: false, error: compiled.error, box, zeroDeps: true, zeroContainers: true, wallMs: Date.now() - started };}
  const cSource = buildMarioVmCSource();
  const boxes = { a: labBox(box, "a"), b: labBox(box, "b") };
  const [vmA, vmB] = await Promise.all([
    provisionVm(env, boxes.a, cSource),
    provisionVm(env, boxes.b, cSource),
  ]);
  const symbols = parseBytecode(compiled.bytecode).symbols;
  const regs = symbols.map(() => 0);
  const guest = await runGuest(vmA, boxes.a, compiled.bcdumpHex, limit, regs, "");
  const freezeResume = vmA.compile.code === 0 ? await proveFreezeResume(env, boxes, cSource, limit, vmA, vmB) : { ok: false, error: "tcc failed" };
  const gasExhaustion = vmA.compile.code === 0 ? await proveGasExhaustion(vmA, boxes.a, limit) : { ok: false, error: "tcc failed" };
  return {
    ok: vmA.compile.code === 0 && Boolean(guest.parsed) && freezeResume.ok && gasExhaustion.ok,
    box,
    boxes,
    bcdumpHex: compiled.bcdumpHex,
    bcdumpBytes: compiled.bytecode.length,
    instructions: compiled.instructions,
    tccCompileMs: vmA.compile.execMs,
    tccStderr: vmA.compile.stderr,
    guestVmOutput: guest.run.stdout,
    guest: guest.parsed,
    freezeResume,
    gasExhaustion,
    zeroDeps: true,
    zeroContainers: true,
    wallMs: Date.now() - started,
  };
}
