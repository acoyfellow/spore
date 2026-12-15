import { sha256Hex } from "./core/primitives.mjs";

export const VEKLET_TYPES = Object.freeze(["i32", "u32", "i64", "bool", "i32[]"]);

export const VEKLET_KEYWORDS = Object.freeze(["fn", "ret", "if", "else", "while", "true", "false"]);

export const VEKLET_BUILTINS = Object.freeze({
  abs: { params: ["i32"], ret: "i32" },
  min: { params: ["i32", "i32"], ret: "i32" },
  max: { params: ["i32", "i32"], ret: "i32" },
  popcnt: { params: ["u32"], ret: "i32" },
});

const TOKEN_SPEC = [
  ["WS", /^[ \t\r]+/],
  ["NL", /^\n/],
  ["ARROW", /^->/],
  ["OP2", /^(?:<=|>=|==|!=|&&|\|\||<<|>>)/],
  ["HEX", /^0x[0-9a-fA-F]+/],
  ["NUM", /^[0-9]+/],
  ["IDENT", new RegExp("^[a-zA-Z_][a-zA-Z0-9_]*")],
  ["PUNCT", new RegExp(String.raw`^[(){}[\],:?=+\-*/%&|^<>!~;]`)],
];

export function tokenizeVeklet(source) {
  const src = String(source || "");
  const tokens = [];
  let pos = 0;
  let line = 1;
  let col = 1;
  while (pos < src.length) {
    let matched = false;
    const slice = src.slice(pos);
    for (const [kind, re] of TOKEN_SPEC) {
      const m = re.exec(slice);
      if (!m) {continue;}
      const text = m[0];
      matched = true;
      if (kind === "NL") {
        tokens.push({ kind: "NL", text, line, col });
        line += 1;
        col = 1;
      } else if (kind !== "WS") {
        tokens.push({ kind, text, line, col });
        col += text.length;
      } else {
        col += text.length;
      }
      pos += text.length;
      break;
    }
    if (!matched) {
      return {
        ok: false,
        code: "LEX_ERROR",
        error: `Unexpected character ${JSON.stringify(src[pos])} at ${line}:${col}`,
        line,
        col,
        tokens,
      };
    }
  }
  tokens.push({ kind: "EOF", text: "", line, col });
  return { ok: true, tokens };
}

function isNumericType(t) {
  return t === "i32" || t === "u32" || t === "i64";
}

function coerceResultType(a, b) {
  if (a === b) {return a;}
  if (a === "i64" || b === "i64") {return "i64";}
  if (a === "u32" || b === "u32") {return "u32";}
  return "i32";
}

export function parseVeklet(source) {
  const lex = tokenizeVeklet(source);
  if (!lex.ok) {return lex;}
  const tokens = lex.tokens;
  let idx = 0;

  const peek = (offset = 0) => tokens[Math.min(idx + offset, tokens.length - 1)];
  const skipNl = () => {
    while (peek().kind === "NL" || (peek().kind === "PUNCT" && peek().text === ";")) {
      idx += 1;
    }
  };
  const expect = (kind, text = null) => {
    const tok = peek();
    if (tok.kind !== kind || (text !== null && tok.text !== text)) {
      const want = text !== null ? `${kind}(${text})` : kind;
      throw new Error(`Expected ${want}, got ${tok.kind}(${tok.text}) at ${tok.line}:${tok.col}`);
    }
    idx += 1;
    return tok;
  };
  const match = (kind, text = null) => {
    const tok = peek();
    if (tok.kind === kind && (text === null || tok.text === text)) {
      idx += 1;
      return tok;
    }
    return null;
  };

  const parseType = () => {
    const base = expect("IDENT").text;
    if (match("PUNCT", "[")) {
      expect("PUNCT", "]");
      const arr = `${base}[]`;
      if (!VEKLET_TYPES.includes(arr)) {
        throw new Error(`Unsupported type ${arr}`);
      }
      return arr;
    }
    if (!VEKLET_TYPES.includes(base)) {
      throw new Error(`Unsupported type ${base}`);
    }
    return base;
  };

  const parseExpr = () => parseTernary();

  const parseTernary = () => {
    const cond = parseOr();
    if (match("PUNCT", "?")) {
      const thenExpr = parseExpr();
      expect("PUNCT", ":");
      const elseExpr = parseExpr();
      return { node: "ternary", cond, thenExpr, elseExpr };
    }
    return cond;
  };

  const parseBinaryLeft = (nextFn, ops) => {
    let left = nextFn();
    while (true) {
      const tok = peek();
      if ((tok.kind === "OP2" || tok.kind === "PUNCT") && ops.includes(tok.text)) {
        idx += 1;
        const right = nextFn();
        left = { node: "binary", op: tok.text, left, right };
      } else {
        break;
      }
    }
    return left;
  };

  const parseOr = () => parseBinaryLeft(parseAnd, ["||"]);
  const parseAnd = () => parseBinaryLeft(parseBitOr, ["&&"]);
  const parseBitOr = () => parseBinaryLeft(parseBitXor, ["|"]);
  const parseBitXor = () => parseBinaryLeft(parseBitAnd, ["^"]);
  const parseBitAnd = () => parseBinaryLeft(parseEq, ["&"]);
  const parseEq = () => parseBinaryLeft(parseRel, ["==", "!="]);
  const parseRel = () => parseBinaryLeft(parseShift, ["<", "<=", ">", ">="]);
  const parseShift = () => parseBinaryLeft(parseAdd, ["<<", ">>"]);
  const parseAdd = () => parseBinaryLeft(parseMul, ["+", "-"]);
  const parseMul = () => parseBinaryLeft(parseUnary, ["*", "/", "%"]);

  const parseUnary = () => {
    const tok = peek();
    if (tok.kind === "PUNCT" && (tok.text === "-" || tok.text === "!" || tok.text === "~")) {
      idx += 1;
      return { node: "unary", op: tok.text, arg: parseUnary() };
    }
    return parsePostfix();
  };

  const parsePostfix = () => {
    let expr = parsePrimary();
    while (match("PUNCT", "[")) {
      const index = parseExpr();
      expect("PUNCT", "]");
      expr = { node: "index", target: expr, index };
    }
    return expr;
  };

  const parsePrimary = () => {
    const tok = peek();
    if (tok.kind === "NUM" || tok.kind === "HEX") {
      idx += 1;
      return { node: "num", raw: tok.text, value: Number(tok.text) };
    }
    if (tok.kind === "IDENT" && (tok.text === "true" || tok.text === "false")) {
      idx += 1;
      return { node: "bool", value: tok.text === "true" };
    }
    if (tok.kind === "IDENT") {
      idx += 1;
      if (match("PUNCT", "(")) {
        const args = [];
        if (!match("PUNCT", ")")) {
          do {
            args.push(parseExpr());
          } while (match("PUNCT", ","));
          expect("PUNCT", ")");
        }
        return { node: "call", callee: tok.text, args };
      }
      return { node: "ident", name: tok.text };
    }
    if (match("PUNCT", "(")) {
      const inner = parseExpr();
      expect("PUNCT", ")");
      return inner;
    }
    throw new Error(`Unexpected token ${tok.kind}(${tok.text}) in expression at ${tok.line}:${tok.col}`);
  };

  const parseBlock = () => {
    expect("PUNCT", "{");
    const stmts = [];
    skipNl();
    while (peek().kind !== "EOF" && !(peek().kind === "PUNCT" && peek().text === "}")) {
      stmts.push(parseStmt());
      skipNl();
    }
    expect("PUNCT", "}");
    return stmts;
  };

  const parseStmt = () => {
    const tok = peek();
    if (tok.kind === "IDENT" && tok.text === "ret") {
      idx += 1;
      const expr = parseExpr();
      return { node: "ret", expr };
    }
    if (tok.kind === "IDENT" && tok.text === "while") {
      idx += 1;
      const cond = parseExpr();
      const body = parseBlock();
      return { node: "while", cond, body };
    }
    if (tok.kind === "IDENT" && tok.text === "if") {
      idx += 1;
      const cond = parseExpr();
      const thenBody = parseBlock();
      let elseBody = [];
      skipNl();
      if (peek().kind === "IDENT" && peek().text === "else") {
        idx += 1;
        elseBody = parseBlock();
      }
      return { node: "if", cond, thenBody, elseBody };
    }
    if (tok.kind === "IDENT") {
      const name = tok.text;
      if (peek(1).kind === "PUNCT" && peek(1).text === "=") {
        idx += 2;
        const expr = parseExpr();
        return { node: "assign", name, expr };
      }
      if (peek(1).kind === "PUNCT" && peek(1).text === "[") {
        idx += 2;
        const index = parseExpr();
        expect("PUNCT", "]");
        expect("PUNCT", "=");
        const expr = parseExpr();
        return { node: "indexAssign", name, index, expr };
      }
    }
    throw new Error(`Unexpected statement starting with ${tok.kind}(${tok.text}) at ${tok.line}:${tok.col}`);
  };

  try {
    skipNl();
    expect("IDENT", "fn");
    const name = expect("IDENT").text;
    expect("PUNCT", "(");
    const params = [];
    if (!match("PUNCT", ")")) {
      do {
        const pName = expect("IDENT").text;
        expect("PUNCT", ":");
        const pType = parseType();
        params.push({ name: pName, type: pType });
      } while (match("PUNCT", ","));
      expect("PUNCT", ")");
    }
    expect("ARROW", "->");
    const returnType = parseType();
    const body = parseBlock();
    skipNl();
    if (peek().kind !== "EOF") {
      throw new Error(`Unexpected trailing token ${peek().text} at ${peek().line}:${peek().col}`);
    }
    return {
      ok: true,
      ast: { node: "fn", name, params, returnType, body },
    };
  } catch (err) {
    return {
      ok: false,
      code: "PARSE_ERROR",
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export function typecheckVeklet(ast) {
  if (!ast || ast.node !== "fn") {
    return { ok: false, code: "INVALID_AST", error: "Expected function AST." };
  }
  const env = new Map();
  const arrayParams = [];
  for (const p of ast.params) {
    if (env.has(p.name)) {
      return { ok: false, code: "DUP_PARAM", error: `Duplicate parameter ${p.name}` };
    }
    env.set(p.name, p.type);
    if (p.type === "i32[]") {arrayParams.push(p.name);}
  }
  const lenParam = ast.params.find((p) => (p.name === "n" || p.name === "len") && isNumericType(p.type));
  if (arrayParams.length > 0 && !lenParam) {
    return {
      ok: false,
      code: "MISSING_BOUNDS_PARAM",
      error: "Array parameters require an explicit length parameter n:i32 for static bounds checking.",
    };
  }

  const locals = new Map();
  const checkExpr = (expr) => {
    if (expr.node === "num") {return "i32";}
    if (expr.node === "bool") {return "bool";}
    if (expr.node === "ident") {
      if (!env.has(expr.name)) {
        throw new Error(`Undefined symbol '${expr.name}'`);
      }
      return env.get(expr.name);
    }
    if (expr.node === "unary") {
      const t = checkExpr(expr.arg);
      if (expr.op === "!") {
        if (t !== "bool" && !isNumericType(t)) {throw new Error(`Invalid unary ! on ${t}`);}
        return "bool";
      }
      if (!isNumericType(t)) {throw new Error(`Invalid unary ${expr.op} on ${t}`);}
      return t;
    }
    if (expr.node === "index") {
      const arrT = checkExpr(expr.target);
      const idxT = checkExpr(expr.index);
      if (arrT !== "i32[]") {throw new Error(`Cannot index non-array type ${arrT}`);}
      if (!isNumericType(idxT)) {throw new Error(`Array index must be integer, got ${idxT}`);}
      return "i32";
    }
    if (expr.node === "call") {
      const sig = VEKLET_BUILTINS[expr.callee];
      if (!sig) {throw new Error(`Unknown builtin '${expr.callee}'`);}
      if (expr.args.length !== sig.params.length) {
        throw new Error(`Builtin '${expr.callee}' expects ${sig.params.length} args, got ${expr.args.length}`);
      }
      for (let i = 0; i < expr.args.length; i += 1) {
        const argT = checkExpr(expr.args[i]);
        if (!isNumericType(argT)) {
          throw new Error(`Builtin '${expr.callee}' arg ${i} must be numeric, got ${argT}`);
        }
      }
      return sig.ret;
    }
    if (expr.node === "ternary") {
      const condT = checkExpr(expr.cond);
      if (condT !== "bool" && !isNumericType(condT)) {
        throw new Error(`Ternary condition must be bool or int, got ${condT}`);
      }
      const thenT = checkExpr(expr.thenExpr);
      const elseT = checkExpr(expr.elseExpr);
      if (thenT === "i32[]" || elseT === "i32[]") {
        throw new Error("Ternary branches cannot return arrays");
      }
      if (thenT === "bool" && elseT === "bool") {return "bool";}
      if (isNumericType(thenT) && isNumericType(elseT)) {return coerceResultType(thenT, elseT);}
      throw new Error(`Ternary branch type mismatch: ${thenT} vs ${elseT}`);
    }
    if (expr.node === "binary") {
      const lt = checkExpr(expr.left);
      const rt = checkExpr(expr.right);
      if (expr.op === "&&" || expr.op === "||") {
        if ((lt !== "bool" && !isNumericType(lt)) || (rt !== "bool" && !isNumericType(rt))) {
          throw new Error(`Logical ${expr.op} requires bool/int, got ${lt}, ${rt}`);
        }
        return "bool";
      }
      if (["==", "!=", "<", "<=", ">", ">="].includes(expr.op)) {
        if (!isNumericType(lt) || !isNumericType(rt)) {
          if (!(lt === "bool" && rt === "bool" && (expr.op === "==" || expr.op === "!="))) {
            throw new Error(`Comparison ${expr.op} type mismatch: ${lt} vs ${rt}`);
          }
        }
        return "bool";
      }
      if (!isNumericType(lt) || !isNumericType(rt)) {
        throw new Error(`Arithmetic ${expr.op} requires numeric types, got ${lt}, ${rt}`);
      }
      return coerceResultType(lt, rt);
    }
    throw new Error(`Unknown expression node ${expr.node}`);
  };

  let hasReturn = false;
  const checkStmts = (stmts) => {
    for (const stmt of stmts) {
      if (stmt.node === "ret") {
        const t = checkExpr(stmt.expr);
        if (ast.returnType === "bool") {
          if (t !== "bool" && !isNumericType(t)) {throw new Error(`Return mismatch: expected bool, got ${t}`);}
        } else if (isNumericType(ast.returnType)) {
          if (!isNumericType(t) && t !== "bool") {throw new Error(`Return mismatch: expected ${ast.returnType}, got ${t}`);}
        } else if (t !== ast.returnType) {
          throw new Error(`Return mismatch: expected ${ast.returnType}, got ${t}`);
        }
        hasReturn = true;
      } else if (stmt.node === "assign") {
        const t = checkExpr(stmt.expr);
        if (t === "i32[]") {throw new Error("Cannot assign array value to scalar local");}
        if (env.has(stmt.name)) {
          const prev = env.get(stmt.name);
          if (prev === "i32[]") {throw new Error(`Cannot reassign array parameter ${stmt.name}`);}
          if (!(isNumericType(prev) && isNumericType(t)) && prev !== t) {
            throw new Error(`Type mismatch reassigning '${stmt.name}': ${prev} vs ${t}`);
          }
        } else {
          env.set(stmt.name, t);
          locals.set(stmt.name, t);
        }
      } else if (stmt.node === "indexAssign") {
        if (env.get(stmt.name) !== "i32[]") {
          throw new Error(`Cannot index-assign non-array '${stmt.name}'`);
        }
        const idxT = checkExpr(stmt.index);
        const valT = checkExpr(stmt.expr);
        if (!isNumericType(idxT) || !isNumericType(valT)) {
          throw new Error("Array element assignment requires integer index and value");
        }
      } else if (stmt.node === "while") {
        const condT = checkExpr(stmt.cond);
        if (condT !== "bool" && !isNumericType(condT)) {
          throw new Error(`while condition must be bool/int, got ${condT}`);
        }
        checkStmts(stmt.body);
      } else if (stmt.node === "if") {
        const condT = checkExpr(stmt.cond);
        if (condT !== "bool" && !isNumericType(condT)) {
          throw new Error(`if condition must be bool/int, got ${condT}`);
        }
        checkStmts(stmt.thenBody);
        checkStmts(stmt.elseBody);
      }
    }
  };

  try {
    checkStmts(ast.body);
    if (!hasReturn) {
      return { ok: false, code: "MISSING_RETURN", error: `Function ${ast.name} must contain a ret statement.` };
    }
    return {
      ok: true,
      locals: Object.fromEntries(locals.entries()),
      symbols: Object.fromEntries(env.entries()),
      boundsParam: lenParam?.name || null,
    };
  } catch (err) {
    return {
      ok: false,
      code: "TYPE_ERROR",
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

function cType(t) {
  if (t === "i32") {return "int32_t";}
  if (t === "u32") {return "uint32_t";}
  if (t === "i64") {return "int64_t";}
  if (t === "bool") {return "int32_t";}
  if (t === "i32[]") {return "int32_t *";}
  return "int32_t";
}

export function compileVekletToC99(source, { maxLoopFuel = 100000 } = {}) {
  const parsed = parseVeklet(source);
  if (!parsed.ok) {return parsed;}
  const checked = typecheckVeklet(parsed.ast);
  if (!checked.ok) {return checked;}
  const ast = parsed.ast;
  const boundsParam = checked.boundsParam || "0";

  const emitExpr = (expr) => {
    if (expr.node === "num") {return `((int32_t)(${expr.raw}))`;}
    if (expr.node === "bool") {return expr.value ? "1" : "0";}
    if (expr.node === "ident") {return expr.name;}
    if (expr.node === "unary") {return `(${expr.op}(${emitExpr(expr.arg)}))`;}
    if (expr.node === "index") {
      const target = emitExpr(expr.target);
      const index = emitExpr(expr.index);
      return `vk_get(${target}, ${boundsParam}, ${index})`;
    }
    if (expr.node === "call") {
      const args = expr.args.map(emitExpr).join(", ");
      return `vk_${expr.callee}(${args})`;
    }
    if (expr.node === "ternary") {
      return `((${emitExpr(expr.cond)}) ? (${emitExpr(expr.thenExpr)}) : (${emitExpr(expr.elseExpr)}))`;
    }
    if (expr.node === "binary") {
      const l = emitExpr(expr.left);
      const r = emitExpr(expr.right);
      if (expr.op === "/") {return `vk_div(${l}, ${r})`;}
      if (expr.op === "%") {return `vk_mod(${l}, ${r})`;}
      if (expr.op === "<<") {return `((int32_t)((uint32_t)(${l}) << ((uint32_t)(${r}) & 31u)))`;}
      if (expr.op === ">>") {return `((int32_t)((uint32_t)(${l}) >> ((uint32_t)(${r}) & 31u)))`;}
      return `((${l}) ${expr.op} (${r}))`;
    }
    return "0";
  };

  const emitStmts = (stmts, indent) => {
    const out = [];
    for (const stmt of stmts) {
      if (stmt.node === "ret") {
        out.push(`${indent}return (${cType(ast.returnType)})(${emitExpr(stmt.expr)});`);
      } else if (stmt.node === "assign") {
        out.push(`${indent}${stmt.name} = (${cType(checked.symbols[stmt.name])})(${emitExpr(stmt.expr)});`);
      } else if (stmt.node === "indexAssign") {
        out.push(`${indent}vk_set(${stmt.name}, ${boundsParam}, ${emitExpr(stmt.index)}, ${emitExpr(stmt.expr)});`);
      } else if (stmt.node === "while") {
        out.push(`${indent}while ((${emitExpr(stmt.cond)}) && (++vk_fuel <= ${maxLoopFuel})) {`);
        out.push(...emitStmts(stmt.body, `${indent}  `));
        out.push(`${indent}}`);
      } else if (stmt.node === "if") {
        out.push(`${indent}if (${emitExpr(stmt.cond)}) {`);
        out.push(...emitStmts(stmt.thenBody, `${indent}  `));
        if (stmt.elseBody.length > 0) {
          out.push(`${indent}} else {`);
          out.push(...emitStmts(stmt.elseBody, `${indent}  `));
        }
        out.push(`${indent}}`);
      }
    }
    return out;
  };

  const paramDecls = ast.params.map((p) => `${cType(p.type)} ${p.name}`).join(", ");
  const localDecls = Object.entries(checked.locals).map(([k, t]) => `  ${cType(t)} ${k} = 0;`);
  const bodyLines = emitStmts(ast.body, "  ");

  const prelude = [
    "#include <stdint.h>",
    "#include <stdbool.h>",
    "static inline int32_t vk_div(int32_t a, int32_t b) { if (b == 0) return 0; if (a == (-2147483647 - 1) && b == -1) return 2147483647; return a / b; }",
    "static inline int32_t vk_mod(int32_t a, int32_t b) { if (b == 0) return 0; if (a == (-2147483647 - 1) && b == -1) return 0; return a % b; }",
    "static inline int32_t vk_abs(int32_t x) { return x < 0 ? (int32_t)(-(uint32_t)x) : x; }",
    "static inline int32_t vk_min(int32_t a, int32_t b) { return a < b ? a : b; }",
    "static inline int32_t vk_max(int32_t a, int32_t b) { return a > b ? a : b; }",
    "static inline int32_t vk_popcnt(uint32_t x) { int32_t c = 0; while (x) { x &= (x - 1u); c++; } return c; }",
    "static inline int32_t vk_get(const int32_t *a, int32_t n, int32_t i) { return (a && i >= 0 && i < n) ? a[i] : 0; }",
    "static inline void vk_set(int32_t *a, int32_t n, int32_t i, int32_t v) { if (a && i >= 0 && i < n) a[i] = v; }",
  ];

  const fnCode = [
    `${cType(ast.returnType)} ${ast.name}(${paramDecls}) {`,
    "  int32_t vk_fuel = 0;",
    "  (void)vk_fuel;",
    ...localDecls,
    ...bodyLines,
    `  return (${cType(ast.returnType)})0;`,
    "}",
  ].join("\n");

  return {
    ok: true,
    ast,
    locals: checked.locals,
    symbols: checked.symbols,
    cFunction: fnCode,
    cSource: `${prelude.join("\n")}\n\n${fnCode}\n`,
  };
}

export function buildForcedFunctionHeader(spec) {
  const params = (spec.params || []).map((p) => `${p.name}:${p.type}`).join(", ");
  return `fn ${spec.name}(${params}) -> ${spec.returnType} {\n  `;
}

export function createVekletDecoderState(spec) {
  const header = buildForcedFunctionHeader(spec);
  const symbols = {};
  for (const p of spec.params || []) {
    symbols[p.name] = p.type;
  }
  return {
    spec,
    prefix: "",
    forcedQueue: header,
    symbols,
    braceDepth: 1,
    hasTopLevelRet: false,
    done: false,
    forcedChars: 0,
    forcedTokens: 0,
    llmTokens: 0,
    maskedSteps: 0,
    rejectedCandidates: 0,
    validMassSum: 0,
    decisionSteps: 0,
  };
}

function estimateTokenCount(text) {
  const s = String(text || "");
  if (!s) {return 0;}
  const parts = s.match(/[a-zA-Z_][a-zA-Z0-9_]*|[0-9]+|->|<=|>=|==|!=|&&|\|\||<<|>>|\S|\n/g);
  return parts ? parts.length : 1;
}

export function applyForcedEmissions(state) {
  const emitted = [];
  while (state.forcedQueue && state.forcedQueue.length > 0) {
    const chunk = state.forcedQueue;
    state.prefix += chunk;
    state.forcedQueue = "";
    state.forcedChars += chunk.length;
    state.forcedTokens += estimateTokenCount(chunk);
    emitted.push(chunk);
  }
  return emitted;
}

function parseLiveScopeFromPrefix(spec, prefix) {
  const symbols = new Map();
  for (const p of spec.params || []) {
    symbols.set(p.name, p.type);
  }
  const headerEnd = prefix.indexOf("{");
  const bodyText = headerEnd >= 0 ? prefix.slice(headerEnd + 1) : "";
  const lines = bodyText.split("\n");
  let braceDepth = 1;
  let hasTopLevelRet = false;
  for (let i = 0; i < lines.length - 1; i += 1) {
    const line = lines[i].trim();
    if (!line) {continue;}
    if (braceDepth === 1 && /^ret\s+.+$/.test(line)) {
      hasTopLevelRet = true;
    }
    const assignMatch = /^([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*(.+)$/.exec(line);
    if (assignMatch && !VEKLET_KEYWORDS.includes(assignMatch[1])) {
      if (!symbols.has(assignMatch[1])) {
        symbols.set(assignMatch[1], "i32");
      }
    }
    for (const ch of line) {
      if (ch === "{") {braceDepth += 1;}
      else if (ch === "}") {braceDepth = Math.max(0, braceDepth - 1);}
    }
  }
  const currentLine = lines[lines.length - 1] ?? "";
  return { symbols, braceDepth, hasTopLevelRet, currentLine };
}

function isCleanVekletTokenText(text) {
  if (!text) {return false;}
  if (text.includes("<|") || text.includes("```") || text.includes("//") || text.includes("/*")) {
    return false;
  }
  if (/[^\x09\x0a\x20-\x7e]/.test(text)) {return false;}
  return true;
}

function isPrefixStructurallyViable(spec, candidatePrefix) {
  const header = buildForcedFunctionHeader(spec);
  if (!candidatePrefix.startsWith(header.slice(0, header.indexOf("{") + 1))) {
    return false;
  }
  const { symbols, braceDepth, currentLine } = parseLiveScopeFromPrefix(spec, candidatePrefix);
  if (braceDepth < 0) {return false;}

  const lex = tokenizeVeklet(candidatePrefix);
  if (!lex.ok) {return false;}

  const trimmed = currentLine.trimStart();
  if (trimmed.length > 140) {return false;}

  if (/\b(?:int|int32_t|uint32_t|return|void|for|const|let|var|struct|def|mov|cmp|add|sub|ldr|str)\b/.test(trimmed)) {
    return false;
  }
  if (/[;@#$"']/.test(trimmed)) {return false;}

  const bodyStart = candidatePrefix.indexOf("{") + 1;
  const fullBody = candidatePrefix.slice(bodyStart);
  const openParens = (trimmed.match(/\(/g) || []).length;
  const closeParens = (trimmed.match(/\)/g) || []).length;
  if (closeParens > openParens) {return false;}
  const openBrack = (trimmed.match(/\[/g) || []).length;
  const closeBrack = (trimmed.match(/\]/g) || []).length;
  if (closeBrack > openBrack) {return false;}

  const completedLines = fullBody.split("\n").slice(0, -1);
  for (const rawLine of completedLines) {
    const line = rawLine.trim();
    if (!line || line === "}" || line === "} else {") {continue;}
    if (/^(?:if|while)\s+.+\{$/.test(line)) {continue;}
    if (/^ret\s+.+$/.test(line)) {continue;}
    if (/^[a-zA-Z_][a-zA-Z0-9_]*(?:\[.+\])?\s*=\s*.+$/.test(line)) {continue;}
    return false;
  }

  const rhsMatch = /^(?:ret\s+|(?:if|while)\s+|[a-zA-Z_][a-zA-Z0-9_]*\s*=\s*)(.*)$/.exec(trimmed);
  if (rhsMatch) {
    const exprText = rhsMatch[1];
    const idents = exprText.match(/\b[a-zA-Z_][a-zA-Z0-9_]*\b/g) || [];
    const endsWithIdent = /[a-zA-Z0-9_]$/.test(exprText);
    const checkCount = endsWithIdent ? Math.max(0, idents.length - 1) : idents.length;
    const validIds = new Set([...symbols.keys(), ...Object.keys(VEKLET_BUILTINS), "true", "false"]);
    for (let i = 0; i < checkCount; i += 1) {
      if (!validIds.has(idents[i])) {
        return false;
      }
    }
    if (endsWithIdent && idents.length > 0) {
      const partial = idents[idents.length - 1];
      let hasPrefixMatch = false;
      for (const sym of validIds) {
        if (sym.startsWith(partial)) {
          hasPrefixMatch = true;
          break;
        }
      }
      if (!hasPrefixMatch) {return false;}
    }
  }

  if (candidatePrefix.endsWith("\n")) {
    const closedCandidate = `${candidatePrefix}${"}".repeat(Math.max(0, braceDepth))}`;
    if (closedCandidate.includes("\n  ret ") || closedCandidate.includes("\n    ret ") || braceDepth > 1) {
      const lastCompleted = completedLines[completedLines.length - 1]?.trim() || "";
      if (lastCompleted && !lastCompleted.endsWith("{") && lastCompleted !== "}") {
        const probeBody = `${candidatePrefix}${"\n  ret 0\n".repeat(braceDepth > 0 ? 1 : 0)}${"}".repeat(Math.max(0, braceDepth))}`;
        const parsed = parseVeklet(probeBody);
        if (!parsed.ok) {return false;}
        const checked = typecheckVeklet(parsed.ast);
        if (!checked.ok) {return false;}
      }
    }
  }

  return true;
}

export function computeNextForcedEmission(state) {
  const { spec, prefix } = state;
  const { braceDepth, hasTopLevelRet, currentLine } = parseLiveScopeFromPrefix(spec, prefix);
  if (braceDepth === 0) {
    state.done = true;
    return "";
  }
  if (hasTopLevelRet && braceDepth === 1 && currentLine.trim() === "") {
    const closed = `${prefix.trimEnd()}\n}\n`;
    const compiled = compileVekletToC99(closed);
    if (compiled.ok) {
      state.done = true;
      return "}\n";
    }
  }
  if (prefix.endsWith("{\n") || (prefix.endsWith("\n") && currentLine === "" && braceDepth >= 1)) {
    return "  ".repeat(braceDepth);
  }
  const soloVar = /^\s*([a-zA-Z_][a-zA-Z0-9_]*)$/.exec(currentLine);
  if (soloVar && !VEKLET_KEYWORDS.includes(soloVar[1]) && !["r", "ret", "if", "wh", "whi", "whil", "while", "el", "els", "else"].includes(soloVar[1])) {
    if (currentLine.endsWith(" ")) {return "= ";}
  }
  return "";
}

export function filterCandidateTokens(state, topLogprobs) {
  const list = Array.isArray(topLogprobs) ? topLogprobs : [];
  const valid = [];
  const rejected = [];
  let totalProb = 0;
  let validProb = 0;
  for (const item of list) {
    const token = String(item?.token ?? "");
    const logprob = Number.isFinite(Number(item?.logprob)) ? Number(item.logprob) : -20;
    const prob = Math.exp(logprob);
    totalProb += prob;
    if (!isCleanVekletTokenText(token)) {
      rejected.push({ token, logprob, reason: "non-veklet-char" });
      continue;
    }
    const nextPrefix = state.prefix + token;
    if (token.trim() === "}" && parseLiveScopeFromPrefix(state.spec, state.prefix).braceDepth === 1) {
      const closed = nextPrefix.endsWith("\n") ? nextPrefix : `${nextPrefix}\n`;
      const compiled = compileVekletToC99(closed);
      if (compiled.ok) {
        valid.push({ token, logprob, prob, completes: true });
        validProb += prob;
      } else {
        rejected.push({ token, logprob, reason: compiled.code || "INVALID_CLOSE" });
      }
      continue;
    }
    if (isPrefixStructurallyViable(state.spec, nextPrefix)) {
      valid.push({ token, logprob, prob, completes: false });
      validProb += prob;
    } else {
      rejected.push({ token, logprob, reason: "semantic-mask" });
    }
  }
  valid.sort((a, b) => b.logprob - a.logprob);
  const validProbShare = totalProb > 0 ? validProb / totalProb : 0;
  return {
    chosen: valid[0] || null,
    valid,
    rejected,
    masked: rejected.length > 0 && (!list[0] || list[0].token !== valid[0]?.token),
    validProbShare,
  };
}

export async function runConstrainedVekletDecode({
  spec,
  stepFn,
  maxSteps = 96,
}) {
  const state = createVekletDecoderState(spec);
  applyForcedEmissions(state);
  const trace = [];
  let steps = 0;

  while (!state.done && steps < maxSteps) {
    const forced = computeNextForcedEmission(state);
    if (forced) {
      if (state.done && forced === "}\n") {
        state.prefix = `${state.prefix.trimEnd()}\n}\n`;
        state.forcedChars += forced.length;
        state.forcedTokens += estimateTokenCount(forced);
        trace.push({ step: steps, mode: "forced", emitted: forced });
        break;
      }
      state.forcedQueue = forced;
      applyForcedEmissions(state);
      trace.push({ step: steps, mode: "forced", emitted: forced });
      continue;
    }

    steps += 1;
    state.decisionSteps += 1;
    const stepRes = await stepFn(state.prefix);
    const filtered = filterCandidateTokens(state, stepRes?.topLogprobs || []);
    state.validMassSum += filtered.validProbShare;
    state.rejectedCandidates += filtered.rejected.length;
    if (filtered.masked) {state.maskedSteps += 1;}

    if (!filtered.chosen) {
      const closedAttempt = `${state.prefix.trimEnd()}\n}\n`;
      if (compileVekletToC99(closedAttempt).ok) {
        state.prefix = closedAttempt;
        state.done = true;
        break;
      }
      trace.push({ step: steps, mode: "exhausted", rejectedCount: filtered.rejected.length });
      break;
    }

    state.prefix += filtered.chosen.token;
    state.llmTokens += 1;
    trace.push({
      step: steps,
      mode: filtered.masked ? "masked" : "top1",
      token: filtered.chosen.token,
      logprob: filtered.chosen.logprob,
      validProbShare: Number(filtered.validProbShare.toFixed(4)),
      rejectedCount: filtered.rejected.length,
    });

    if (filtered.chosen.completes) {
      if (!state.prefix.endsWith("\n")) {state.prefix += "\n";}
      state.done = true;
      break;
    }

    const scope = parseLiveScopeFromPrefix(spec, state.prefix);
    if (scope.braceDepth === 0) {
      state.done = true;
      break;
    }
  }

  if (!state.done) {
    const { braceDepth } = parseLiveScopeFromPrefix(spec, state.prefix);
    if (braceDepth > 0) {
      const autoClose = `${"\n}".repeat(braceDepth)}\n`;
      state.prefix = state.prefix.trimEnd() + autoClose;
      state.forcedChars += autoClose.length;
      state.forcedTokens += estimateTokenCount(autoClose);
    }
  }

  const compiled = compileVekletToC99(state.prefix);
  const totalEmittedTokens = state.llmTokens + state.forcedTokens;
  return {
    ok: compiled.ok,
    source: state.prefix,
    compiled,
    metrics: {
      llmTokens: state.llmTokens,
      forcedTokens: state.forcedTokens,
      totalEmittedTokens,
      forcedTokenRatio: totalEmittedTokens > 0 ? Number((state.forcedTokens / totalEmittedTokens).toFixed(4)) : 0,
      maskedSteps: state.maskedSteps,
      rejectedCandidates: state.rejectedCandidates,
      avgValidProbShare: state.decisionSteps > 0 ? Number((state.validMassSum / state.decisionSteps).toFixed(4)) : 1,
      decisionSteps: state.decisionSteps,
    },
    trace,
  };
}

export async function runSpeculativeConstrainedVekletDecode({
  spec,
  burstFn,
  maxBursts = 12,
  maxTokens = 160,
}) {
  const state = createVekletDecoderState(spec);
  applyForcedEmissions(state);
  const trace = [];
  let bursts = 0;
  let totalModelEvalTokens = 0;
  let totalModelPromptTokens = 0;

  while (!state.done && bursts < maxBursts && state.llmTokens < maxTokens) {
    const forced = computeNextForcedEmission(state);
    if (forced) {
      if (state.done && forced === "}\n") {
        state.prefix = `${state.prefix.trimEnd()}\n}\n`;
        state.forcedChars += forced.length;
        state.forcedTokens += estimateTokenCount(forced);
        trace.push({ burst: bursts, mode: "forced", emitted: forced });
        break;
      }
      state.forcedQueue = forced;
      applyForcedEmissions(state);
      trace.push({ burst: bursts, mode: "forced", emitted: forced });
      continue;
    }

    bursts += 1;
    const burst = await burstFn(state.prefix);
    totalModelEvalTokens += Number(burst?.evalCount || 0);
    totalModelPromptTokens += Number(burst?.promptEvalCount || 0);
    const items = Array.isArray(burst?.logprobs) ? burst.logprobs : [];
    if (items.length === 0) {break;}

    let progressed = false;
    for (let i = 0; i < items.length && state.llmTokens < maxTokens; i += 1) {
      const tokItem = items[i];
      const topList = Array.isArray(tokItem?.top_logprobs) && tokItem.top_logprobs.length > 0
        ? tokItem.top_logprobs
        : [{ token: tokItem?.token ?? "", logprob: tokItem?.logprob ?? 0 }];
      const top0 = String(tokItem?.token ?? "");
      if (top0 === "<|end_message|>" || top0.includes("<|")) {
        const closed = `${state.prefix.trimEnd()}\n}\n`;
        if (compileVekletToC99(closed).ok) {
          state.prefix = closed;
          state.forcedChars += 2;
          state.forcedTokens += 1;
          state.done = true;
          break;
        }
      }

      state.decisionSteps += 1;
      const filtered = filterCandidateTokens(state, topList);
      state.validMassSum += filtered.validProbShare;
      state.rejectedCandidates += filtered.rejected.length;

      if (!filtered.chosen) {
        const closedAttempt = `${state.prefix.trimEnd()}\n}\n`;
        if (compileVekletToC99(closedAttempt).ok) {
          state.prefix = closedAttempt;
          state.forcedChars += 2;
          state.forcedTokens += 1;
          state.done = true;
        }
        break;
      }

      state.prefix += filtered.chosen.token;
      state.llmTokens += 1;
      progressed = true;

      const diverged = filtered.chosen.token !== top0;
      if (diverged) {
        state.maskedSteps += 1;
        trace.push({
          burst: bursts,
          mode: "masked-rewind",
          rejectedTop0: top0,
          chosen: filtered.chosen.token,
          validProbShare: Number(filtered.validProbShare.toFixed(4)),
        });
        break;
      }

      if (filtered.chosen.completes) {
        if (!state.prefix.endsWith("\n")) {state.prefix += "\n";}
        state.done = true;
        break;
      }

      const scope = parseLiveScopeFromPrefix(spec, state.prefix);
      if (scope.braceDepth === 0) {
        state.done = true;
        break;
      }
      if (scope.hasTopLevelRet && scope.braceDepth === 1 && state.prefix.endsWith("\n")) {
        const closed = `${state.prefix.trimEnd()}\n}\n`;
        if (compileVekletToC99(closed).ok) {
          state.prefix = closed;
          state.forcedChars += 2;
          state.forcedTokens += 1;
          state.done = true;
          trace.push({ burst: bursts, mode: "forced-close", emitted: "}\n" });
          break;
        }
      }
    }
    if (!progressed && !state.done) {break;}
  }

  if (!state.done) {
    const { braceDepth } = parseLiveScopeFromPrefix(spec, state.prefix);
    if (braceDepth > 0) {
      const autoClose = `${"\n}".repeat(braceDepth)}\n`;
      state.prefix = state.prefix.trimEnd() + autoClose;
      state.forcedChars += autoClose.length;
      state.forcedTokens += estimateTokenCount(autoClose);
    }
  }

  const compiled = compileVekletToC99(state.prefix);
  const totalEmittedTokens = state.llmTokens + state.forcedTokens;
  return {
    ok: compiled.ok,
    source: state.prefix,
    compiled,
    metrics: {
      llmTokens: state.llmTokens,
      modelEvalTokens: totalModelEvalTokens || state.llmTokens,
      modelPromptTokens: totalModelPromptTokens,
      forcedTokens: state.forcedTokens,
      totalEmittedTokens,
      forcedTokenRatio: totalEmittedTokens > 0 ? Number((state.forcedTokens / totalEmittedTokens).toFixed(4)) : 0,
      maskedSteps: state.maskedSteps,
      rejectedCandidates: state.rejectedCandidates,
      avgValidProbShare: state.decisionSteps > 0 ? Number((state.validMassSum / state.decisionSteps).toFixed(4)) : 1,
      decisionSteps: state.decisionSteps,
      bursts,
    },
    trace,
  };
}

export function synthesizeSkeletonWithHoles({ skeleton, holeValues = {}, spec = null }) {
  const src = String(skeleton || "");
  const holeRe = /\{\{HOLE:([a-zA-Z0-9_]+):([a-zA-Z0-9_[\]]+)\}\}/g;
  const holes = [];
  let fixedChars = src.length;
  let holeChars = 0;

  const missing = [];
  const filled = src.replace(holeRe, (full, name, type) => {
    fixedChars -= full.length;
    if (!Object.hasOwn(holeValues, name)) {
      missing.push(name);
      return full;
    }
    const val = String(holeValues[name] ?? "").trim();
    holeChars += val.length;
    holes.push({ name, type, value: val });
    return val;
  });

  if (missing.length > 0) {
    return {
      ok: false,
      code: "MISSING_HOLES",
      error: `Missing decision hole values: ${missing.join(", ")}`,
      missing,
    };
  }

  const compiled = spec ? compileVekletToC99(filled) : null;
  if (compiled && !compiled.ok) {
    return {
      ok: false,
      code: compiled.code || "HOLE_COMPILE_ERROR",
      error: compiled.error,
      source: filled,
      holes,
    };
  }

  const fixedTokens = estimateTokenCount(src.replace(holeRe, ""));
  const holeTokens = holes.reduce((acc, h) => acc + estimateTokenCount(h.value), 0);
  const totalTokens = fixedTokens + holeTokens;

  return {
    ok: true,
    source: filled,
    compiled,
    holes,
    metrics: {
      fixedChars: Math.max(0, fixedChars),
      holeChars,
      fixedTokens,
      holeTokens,
      forcedTokenRatio: totalTokens > 0 ? Number((fixedTokens / totalTokens).toFixed(4)) : 0,
    },
  };
}

const ALL_CAPABILITY_ACTIONS = Object.freeze([
  "read_file",
  "search_imprint",
  "compile_veklet",
  "write_file",
  "mcp_write",
  "net_egress",
  "email_out",
  "git_push",
]);

const TAINT_BLOCKED_ACTIONS = new Set(["mcp_write", "net_egress", "email_out", "git_push"]);

export function buildCapabilityConstraint({
  files = [],
  symbols = [],
  tainted = false,
  boxName = "default",
  sealHash = "",
} = {}) {
  const allowedPaths = [...new Set((files || []).map((f) => String(f || "").trim()).filter(Boolean))].sort();
  const allowedSymbols = [...new Set((symbols || []).map((s) => String(s || "").trim()).filter(Boolean))].sort();
  const allowedActions = tainted
    ? ALL_CAPABILITY_ACTIONS.filter((a) => !TAINT_BLOCKED_ACTIONS.has(a))
    : [...ALL_CAPABILITY_ACTIONS];
  const blockedActions = ALL_CAPABILITY_ACTIONS.filter((a) => !allowedActions.includes(a));

  return {
    version: "veklet-cap-v1",
    boxName: String(boxName || "default"),
    sealHash: String(sealHash || ""),
    tainted: Boolean(tainted),
    allowedActions,
    blockedActions,
    allowedPaths,
    allowedSymbols,
    forcedEnvelopePrefix: '{"action":"',
    forcedEnvelopeSuffix: '"}',
  };
}

export function validateConstrainedToolOutput(candidate, constraint) {
  const parsed =
    typeof candidate === "string"
      ? (() => {
          try {
            return JSON.parse(candidate);
          } catch {
            return null;
          }
        })()
      : candidate && typeof candidate === "object"
        ? candidate
        : null;

  if (!parsed || typeof parsed !== "object") {
    return { ok: false, code: "INVALID_ENVELOPE", error: "Candidate output is not a valid JSON action object." };
  }
  const action = String(parsed.action || "").trim();
  if (!constraint.allowedActions.includes(action)) {
    const isTaintBlocked = constraint.blockedActions.includes(action);
    return {
      ok: false,
      code: isTaintBlocked ? "CAPABILITY_MASKED_TAINT" : "ACTION_NOT_IN_GRAMMAR",
      error: isTaintBlocked
        ? `Action '${action}' is masked out by IFC taint constraint.`
        : `Action '${action}' is not in allowed grammar.`,
      action,
    };
  }
  if (parsed.path !== undefined && parsed.path !== null && String(parsed.path).trim() !== "") {
    const p = String(parsed.path).trim().replace(/^\/+/, "");
    if (constraint.allowedPaths.length > 0 && !constraint.allowedPaths.includes(p)) {
      return {
        ok: false,
        code: "PATH_NOT_IN_IMPRINT",
        error: `Path '${p}' does not exist in sealed Imprint.`,
        path: p,
      };
    }
  }
  if (parsed.symbol !== undefined && parsed.symbol !== null && String(parsed.symbol).trim() !== "") {
    const sym = String(parsed.symbol).trim();
    if (constraint.allowedSymbols.length > 0 && !constraint.allowedSymbols.includes(sym)) {
      return {
        ok: false,
        code: "SYMBOL_NOT_IN_IMPRINT",
        error: `Symbol '${sym}' does not exist in sealed Imprint.`,
        symbol: sym,
      };
    }
  }
  return {
    ok: true,
    action,
    path: parsed.path ? String(parsed.path).trim().replace(/^\/+/, "") : null,
    symbol: parsed.symbol ? String(parsed.symbol).trim() : null,
    tainted: constraint.tainted,
  };
}

export const VEKLET_BENCH_KERNELS = Object.freeze([
  {
    id: "max_i32",
    name: "max_i32",
    params: [
      { name: "a", type: "i32" },
      { name: "b", type: "i32" },
    ],
    returnType: "i32",
    description: "Return the maximum of two signed 32-bit integers a and b without overflow.",
    referenceVeklet: "fn max_i32(a:i32, b:i32) -> i32 {\n  r = a > b ? a : b\n  ret r\n}\n",
    cases: [
      { args: [3, 7], expected: 7 },
      { args: [9, -2], expected: 9 },
      { args: [-10, -3], expected: -3 },
      { args: [2147483647, -2147483648], expected: 2147483647 },
      { args: [-2147483648, 2147483647], expected: 2147483647 },
    ],
  },
  {
    id: "clamp_i32",
    name: "clamp_i32",
    params: [
      { name: "x", type: "i32" },
      { name: "lo", type: "i32" },
      { name: "hi", type: "i32" },
    ],
    returnType: "i32",
    description: "Clamp signed 32-bit integer x to the inclusive range [lo, hi].",
    referenceVeklet: "fn clamp_i32(x:i32, lo:i32, hi:i32) -> i32 {\n  a = x < lo ? lo : x\n  r = a > hi ? hi : a\n  ret r\n}\n",
    cases: [
      { args: [5, 0, 10], expected: 5 },
      { args: [-4, 0, 10], expected: 0 },
      { args: [42, 0, 10], expected: 10 },
      { args: [-5, -10, -2], expected: -5 },
    ],
  },
  {
    id: "abs_diff_i32",
    name: "abs_diff_i32",
    params: [
      { name: "a", type: "i32" },
      { name: "b", type: "i32" },
    ],
    returnType: "i32",
    description: "Return the absolute difference |a - b| of two signed 32-bit integers.",
    referenceVeklet: "fn abs_diff_i32(a:i32, b:i32) -> i32 {\n  r = a > b ? a - b : b - a\n  ret r\n}\n",
    cases: [
      { args: [10, 3], expected: 7 },
      { args: [3, 10], expected: 7 },
      { args: [-4, 5], expected: 9 },
      { args: [0, 0], expected: 0 },
    ],
  },
  {
    id: "is_pow2_u32",
    name: "is_pow2_u32",
    params: [{ name: "x", type: "u32" }],
    returnType: "i32",
    description: "Return 1 if unsigned 32-bit integer x is a power of two (x > 0 and only one bit set), else 0.",
    referenceVeklet: "fn is_pow2_u32(x:u32) -> i32 {\n  r = x != 0 && (x & (x - 1)) == 0 ? 1 : 0\n  ret r\n}\n",
    cases: [
      { args: [0], expected: 0 },
      { args: [1], expected: 1 },
      { args: [2], expected: 1 },
      { args: [3], expected: 0 },
      { args: [1024], expected: 1 },
      { args: [1023], expected: 0 },
    ],
  },
  {
    id: "popcnt_u32",
    name: "popcnt_u32",
    params: [{ name: "x", type: "u32" }],
    returnType: "i32",
    description: "Return the number of set 1-bits (population count) in unsigned 32-bit integer x.",
    referenceVeklet: "fn popcnt_u32(x:u32) -> i32 {\n  c = 0\n  while x != 0 {\n    x = x & (x - 1)\n    c = c + 1\n  }\n  ret c\n}\n",
    cases: [
      { args: [0], expected: 0 },
      { args: [1], expected: 1 },
      { args: [7], expected: 3 },
      { args: [255], expected: 8 },
      { args: [0x12345678], expected: 13 },
    ],
  },
  {
    id: "gcd_i32",
    name: "gcd_i32",
    params: [
      { name: "a", type: "i32" },
      { name: "b", type: "i32" },
    ],
    returnType: "i32",
    description: "Return the greatest common divisor of non-negative 32-bit integers a and b using Euclid's algorithm.",
    referenceVeklet: "fn gcd_i32(a:i32, b:i32) -> i32 {\n  while b != 0 {\n    t = a % b\n    a = b\n    b = t\n  }\n  ret a\n}\n",
    cases: [
      { args: [48, 18], expected: 6 },
      { args: [100, 25], expected: 25 },
      { args: [17, 13], expected: 1 },
      { args: [0, 9], expected: 9 },
      { args: [12, 0], expected: 12 },
    ],
  },
  {
    id: "sum_to_n",
    name: "sum_to_n",
    params: [{ name: "n", type: "i32" }],
    returnType: "i32",
    description: "Return the sum 1 + 2 + ... + n for n > 0, or 0 if n <= 0.",
    referenceVeklet: "fn sum_to_n(n:i32) -> i32 {\n  s = 0\n  i = 1\n  while i <= n {\n    s = s + i\n    i = i + 1\n  }\n  ret s\n}\n",
    cases: [
      { args: [-5], expected: 0 },
      { args: [0], expected: 0 },
      { args: [1], expected: 1 },
      { args: [10], expected: 55 },
      { args: [100], expected: 5050 },
    ],
  },
  {
    id: "fib_i32",
    name: "fib_i32",
    params: [{ name: "n", type: "i32" }],
    returnType: "i32",
    description: "Return the n-th Fibonacci number where fib(0)=0, fib(1)=1, fib(n)=fib(n-1)+fib(n-2) for n >= 0 (0 if n <= 0).",
    referenceVeklet: "fn fib_i32(n:i32) -> i32 {\n  if n <= 0 {\n    ret 0\n  }\n  a = 0\n  b = 1\n  i = 1\n  while i < n {\n    t = a + b\n    a = b\n    b = t\n    i = i + 1\n  }\n  ret b\n}\n",
    cases: [
      { args: [0], expected: 0 },
      { args: [1], expected: 1 },
      { args: [2], expected: 1 },
      { args: [7], expected: 13 },
      { args: [12], expected: 144 },
    ],
  },
  {
    id: "dot_i32",
    name: "dot_i32",
    params: [
      { name: "a", type: "i32[]" },
      { name: "b", type: "i32[]" },
      { name: "n", type: "i32" },
    ],
    returnType: "i32",
    description: "Return the dot product sum_{i=0..n-1} a[i] * b[i] of two int32 arrays of length n.",
    referenceVeklet: "fn dot_i32(a:i32[], b:i32[], n:i32) -> i32 {\n  s = 0\n  i = 0\n  while i < n {\n    s = s + a[i] * b[i]\n    i = i + 1\n  }\n  ret s\n}\n",
    cases: [
      { args: [[1, 2, 3], [4, 5, 6], 3], expected: 32 },
      { args: [[-2, 5], [3, 4], 2], expected: 14 },
      { args: [[7], [8], 1], expected: 56 },
      { args: [[1, 2], [3, 4], 0], expected: 0 },
    ],
  },
  {
    id: "max_arr_i32",
    name: "max_arr_i32",
    params: [
      { name: "a", type: "i32[]" },
      { name: "n", type: "i32" },
    ],
    returnType: "i32",
    description: "Return the maximum element in int32 array a of length n (or 0 if n <= 0).",
    referenceVeklet: "fn max_arr_i32(a:i32[], n:i32) -> i32 {\n  if n <= 0 {\n    ret 0\n  }\n  m = a[0]\n  i = 1\n  while i < n {\n    m = a[i] > m ? a[i] : m\n    i = i + 1\n  }\n  ret m\n}\n",
    cases: [
      { args: [[3, 1, 9, 4], 4], expected: 9 },
      { args: [[-10, -3, -20], 3], expected: -3 },
      { args: [[42], 1], expected: 42 },
      { args: [[1], 0], expected: 0 },
    ],
  },
]);

export function buildKernelTestHarnessC(kernel, implementationC) {
  const lines = [
    "#include <stdio.h>",
    "#include <stdint.h>",
    "#include <stdbool.h>",
    "",
    implementationC,
    "",
    "int main(void) {",
    "  int passed = 0;",
    `  int total = ${kernel.cases.length};`,
  ];

  kernel.cases.forEach((tc, idx) => {
    const callArgs = [];
    kernel.params.forEach((p, pIdx) => {
      const val = tc.args[pIdx];
      if (p.type === "i32[]") {
        const arrName = `arr_${idx}_${pIdx}`;
        const elems = Array.isArray(val) && val.length > 0 ? val.join(", ") : "0";
        lines.push(`  int32_t ${arrName}[] = { ${elems} };`);
        callArgs.push(arrName);
      } else if (p.type === "u32") {
        callArgs.push(`(uint32_t)(${Number(val) >>> 0}u)`);
      } else {
        callArgs.push(`(int32_t)(${Number(val)})`);
      }
    });
    const gotVar = `got_${idx}`;
    lines.push(`  int32_t ${gotVar} = (int32_t)${kernel.name}(${callArgs.join(", ")});`);
    lines.push(`  if (${gotVar} == (int32_t)(${tc.expected})) { passed++; } else { printf("FAIL case ${idx}: got=%d want=%d\\n", (int)${gotVar}, (int)(${tc.expected})); }`);
  });

  lines.push(String.raw`  printf("VEKLET_RESULT %d/%d\n", passed, total);`);
  lines.push("  return passed == total ? 0 : 1;");
  lines.push("}");
  return `${lines.join("\n")}\n`;
}

export async function runVekletLab({
  env,
  box = "lab-veklet",
  kernelId = "clamp_i32",
  source = null,
  action = "compile-and-run",
} = {}) {
  const kernel = VEKLET_BENCH_KERNELS.find((k) => k.id === kernelId) || VEKLET_BENCH_KERNELS[0];
  const vekletSource = typeof source === "string" && source.trim() ? source : kernel.referenceVeklet;
  const compiled = compileVekletToC99(vekletSource);
  if (!compiled.ok) {
    return {
      ok: false,
      box,
      kernelId: kernel.id,
      action,
      compiled,
    };
  }
  const harnessC = buildKernelTestHarnessC(kernel, compiled.cSource);
  const digest = await sha256Hex(harnessC);

  if (action === "compile-only" || !env?.SPORE) {
    return {
      ok: true,
      box,
      kernelId: kernel.id,
      action,
      executedInDo: false,
      sourceHash: digest,
      compiled: {
        ok: true,
        locals: compiled.locals,
        symbols: compiled.symbols,
        cFunction: compiled.cFunction,
      },
      forcedHeader: buildForcedFunctionHeader(kernel),
    };
  }

  const stub = env.SPORE.get(env.SPORE.idFromName(box));
  const fileName = `vk_${digest.slice(0, 12)}.c`;
  const putRes = await stub.fetch(
    new Request(`https://spore.internal/files/${fileName}`, {
      method: "PUT",
      body: harnessC,
    })
  );
  if (!putRes.ok) {
    return { ok: false, box, kernelId: kernel.id, error: `Failed to stage ${fileName} (${putRes.status})` };
  }
  const t0 = Date.now();
  const execRes = await stub.fetch(
    new Request("https://spore.internal/exec", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cmd: `tcc -run /workspace/${fileName}`, timeoutMs: 20000 }),
    })
  );
  const execData = await execRes.json().catch(() => ({ ok: false, error: "Invalid exec JSON" }));
  const wallMs = Date.now() - t0;
  const stdout = String(execData?.stdout || "");
  const passedMatch = /VEKLET_RESULT\s+(\d+)\/(\d+)/.exec(stdout);
  const passed = passedMatch ? Number(passedMatch[1]) : 0;
  const total = passedMatch ? Number(passedMatch[2]) : kernel.cases.length;
  const semanticPass = execRes.ok && Number(execData?.exitCode) === 0 && passed === total && total === kernel.cases.length;

  return {
    ok: semanticPass,
    box,
    kernelId: kernel.id,
    action,
    executedInDo: true,
    semanticPass,
    passed,
    total,
    wallMs,
    exitCode: execData?.exitCode ?? null,
    stdout: stdout.trim(),
    stderr: String(execData?.stderr || "").trim(),
    sourceHash: digest,
    forcedHeader: buildForcedFunctionHeader(kernel),
    cFunction: compiled.cFunction,
  };
}
