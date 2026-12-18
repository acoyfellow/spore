export type SyntaxTokenKind =
  | "plain"
  | "kw"
  | "str"
  | "num"
  | "com"
  | "fn"
  | "type"
  | "prop"
  | "tag"
  | "attr"
  | "pre"
  | "op";

export interface SyntaxToken {
  readonly kind: SyntaxTokenKind;
  readonly text: string;
}

export interface LanguageInfo {
  readonly id: string;
  readonly label: string;
}

const SLASH_SLASH = String.fromCharCode(47, 47);
const SLASH_STAR = String.fromCharCode(47, 42);
const STAR_SLASH = String.fromCharCode(42, 47);
const HASH = String.fromCharCode(35);
const DASH_DASH = String.fromCharCode(45, 45);
const SLASH = String.fromCharCode(47);
const OP_CHARS = `=<>!+-*${SLASH}%&|^~?:`;

interface LangGrammar {
  readonly id: string;
  readonly label: string;
  readonly lineComment?: string;
  readonly blockStart?: string;
  readonly blockEnd?: string;
  readonly preprocessor?: boolean;
  readonly caseInsensitive?: boolean;
  readonly backtickStrings?: boolean;
  readonly keywords: ReadonlySet<string>;
  readonly types?: ReadonlySet<string>;
  readonly atoms?: ReadonlySet<string>;
}

const wordSet = (words: string): ReadonlySet<string> => new Set(words.split(" ").filter(Boolean));

const C_GRAMMAR: LangGrammar = {
  id: "c",
  label: "C / C++",
  lineComment: SLASH_SLASH,
  blockStart: SLASH_STAR,
  blockEnd: STAR_SLASH,
  preprocessor: true,
  keywords: wordSet(
    "auto break case const continue default do else enum extern for goto if inline register restrict return sizeof static struct switch typedef union unsigned signed volatile while class namespace template typename virtual override public private protected new delete try catch throw using constexpr nullptr"
  ),
  types: wordSet(
    "void char short int long float double bool size_t ssize_t ptrdiff_t int8_t uint8_t int16_t uint16_t int32_t uint32_t int64_t uint64_t uintptr_t intptr_t FILE"
  ),
  atoms: wordSet("NULL true false stdin stdout stderr"),
};

const JS_GRAMMAR: LangGrammar = {
  id: "ts",
  label: "JS / TS",
  lineComment: SLASH_SLASH,
  blockStart: SLASH_STAR,
  blockEnd: STAR_SLASH,
  backtickStrings: true,
  keywords: wordSet(
    "as async await break case catch class const continue debugger default delete do else enum export extends finally for from function get if implements import in instanceof interface keyof let module namespace new of package private protected public readonly return satisfies set static super switch this throw try type typeof var void while with yield"
  ),
  types: wordSet(
    "string number boolean bigint symbol unknown never any object Promise Record ReadonlyArray Map Set Uint8Array ArrayBuffer Response Request URL Headers"
  ),
  atoms: wordSet("true false null undefined NaN Infinity"),
};

const PY_GRAMMAR: LangGrammar = {
  id: "py",
  label: "Python",
  lineComment: HASH,
  keywords: wordSet(
    "and as assert async await break class continue def del elif else except finally for from global if import in is lambda match case nonlocal not or pass raise return try while with yield"
  ),
  types: wordSet("int float str bytes bool list dict set tuple object Exception"),
  atoms: wordSet("True False None self cls"),
};

const RUST_GRAMMAR: LangGrammar = {
  id: "rs",
  label: "Rust",
  lineComment: SLASH_SLASH,
  blockStart: SLASH_STAR,
  blockEnd: STAR_SLASH,
  keywords: wordSet(
    "as async await break const continue crate dyn else enum extern fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait type unsafe use where while"
  ),
  types: wordSet(
    "bool char str i8 i16 i32 i64 i128 isize u8 u16 u32 u64 u128 usize f32 f64 String Vec Option Result Box Arc Rc"
  ),
  atoms: wordSet("true false Some None Ok Err"),
};

const BLOOD_GRAMMAR: LangGrammar = {
  id: "blood",
  label: "Blood",
  lineComment: SLASH_SLASH,
  blockStart: SLASH_STAR,
  blockEnd: STAR_SLASH,
  keywords: wordSet(
    "as break const continue effect else enum fn for handle handler if impl in let loop match mod module mut op perform pub ref resume return self struct trait type use where while with"
  ),
  types: wordSet(
    "bool char str i8 i16 i32 i64 i128 isize u8 u16 u32 u64 u128 usize f32 f64 String Unit Vec Option Result"
  ),
  atoms: wordSet("true false Some None Ok Err"),
};

const GO_GRAMMAR: LangGrammar = {
  id: "go",
  label: "Go",
  lineComment: SLASH_SLASH,
  blockStart: SLASH_STAR,
  blockEnd: STAR_SLASH,
  backtickStrings: true,
  keywords: wordSet(
    "break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var"
  ),
  types: wordSet(
    "any bool byte comparable complex64 complex128 error float32 float64 int int8 int16 int32 int64 rune string uint uint8 uint16 uint32 uint64 uintptr"
  ),
  atoms: wordSet("true false nil iota"),
};

const SH_GRAMMAR: LangGrammar = {
  id: "sh",
  label: "Shell",
  lineComment: HASH,
  backtickStrings: true,
  keywords: wordSet(
    "if then else elif fi for while until do done case esac in function select time local export readonly unset return exit break continue shift set trap source eval exec"
  ),
  types: wordSet("echo printf cat grep rg sed awk jq curl git npm node wrangler ls cd mkdir rm cp mv chmod touch head tail sort uniq wc tee xargs"),
  atoms: wordSet("true false"),
};

const SQL_GRAMMAR: LangGrammar = {
  id: "sql",
  label: "SQL",
  lineComment: DASH_DASH,
  blockStart: SLASH_STAR,
  blockEnd: STAR_SLASH,
  caseInsensitive: true,
  keywords: wordSet(
    "select from where join left right inner outer cross on group by order asc desc having limit offset insert into values update set delete create alter drop table index view trigger as distinct union all exists in is not and or between like case when then else end primary key foreign references unique check default constraint pragma begin commit rollback"
  ),
  types: wordSet("integer int bigint text varchar blob real numeric boolean date timestamp json"),
  atoms: wordSet("null true false current_timestamp"),
};

const LUA_GRAMMAR: LangGrammar = {
  id: "lua",
  label: "Lua",
  lineComment: DASH_DASH,
  keywords: wordSet(
    "and break do else elseif end for function goto if in local not or repeat return then until while"
  ),
  atoms: wordSet("true false nil"),
};

const LISP_GRAMMAR: LangGrammar = {
  id: "lisp",
  label: "Lisp / Janet",
  lineComment: HASH,
  keywords: wordSet(
    "def defn var fn let if cond when unless case match do loop while for each map filter reduce quote quasiquote unquote import use require macro defmacro try catch set"
  ),
  atoms: wordSet("true false nil"),
};

const BEAM_GRAMMAR: LangGrammar = {
  id: "beam",
  label: "BEAM / Gleam",
  lineComment: SLASH_SLASH,
  keywords: wordSet(
    "pub fn type opaque import let case if else when todo panic assert use def defmodule defp do end cond with receive after spawn send try rescue catch module export"
  ),
  types: wordSet("Int Float String Bool BitArray List Result Option Nil"),
  atoms: wordSet("true false True False Ok Error None Some nil ok error"),
};

const MARIO_GRAMMAR: LangGrammar = {
  id: "mario",
  label: "Mario DSL",
  lineComment: HASH,
  keywords: wordSet(
    "set add sub mul div mod eq lt gt jmp jz yield allow deny halt if else while loop push load store gas"
  ),
  atoms: wordSet("tainted clean budget cost true false"),
};

const DATALOG_GRAMMAR: LangGrammar = {
  id: "dl",
  label: "Datalog / Rego",
  lineComment: SLASH_SLASH,
  keywords: wordSet(
    "decl input output rule package import default if in some every not contains allow deny violation warn"
  ),
  types: wordSet("symbol number unsigned string bool"),
  atoms: wordSet("true false"),
};

const ZIG_GRAMMAR: LangGrammar = {
  id: "zig",
  label: "Zig",
  lineComment: SLASH_SLASH,
  keywords: wordSet(
    "align allowzero and asm async await break catch comptime const continue defer else enum errdefer error export extern fn for if inline noalias nosuspend or orelse packed pub resume return linksection struct suspend switch test threadlocal try union unreachable usingnamespace var volatile while"
  ),
  types: wordSet("void bool u8 u16 u32 u64 usize i8 i16 i32 i64 isize f32 f64 anyerror anytype"),
  atoms: wordSet("true false null undefined"),
};

const JVM_GRAMMAR: LangGrammar = {
  id: "jvm",
  label: "Java / Swift / C#",
  lineComment: SLASH_SLASH,
  blockStart: SLASH_STAR,
  blockEnd: STAR_SLASH,
  keywords: wordSet(
    "abstract as async await break case catch class const continue default do else enum export extends final finally for func function guard if implements import in init interface internal is let namespace new override package private protected public readonly record return sealed static struct super switch this throw throws try typealias using val var virtual void when where while"
  ),
  types: wordSet("String Int Double Float Bool Boolean Void Object List Map Set Array Task Option"),
  atoms: wordSet("true false null nil self"),
};

const RUBY_GRAMMAR: LangGrammar = {
  id: "rb",
  label: "Ruby",
  lineComment: HASH,
  keywords: wordSet(
    "alias and begin break case class def defined? do else elsif end ensure for if in module next not or redo rescue retry return self super then undef unless until when while yield require"
  ),
  atoms: wordSet("true false nil"),
};

const EXT_TO_LANG: Record<string, { readonly id: string; readonly label: string }> = {
  c: { id: "c", label: "C" },
  h: { id: "c", label: "C Header" },
  cpp: { id: "c", label: "C++" },
  cc: { id: "c", label: "C++" },
  cxx: { id: "c", label: "C++" },
  hpp: { id: "c", label: "C++" },
  m: { id: "c", label: "Obj-C" },
  js: { id: "ts", label: "JavaScript" },
  mjs: { id: "ts", label: "JavaScript" },
  cjs: { id: "ts", label: "JavaScript" },
  jsx: { id: "ts", label: "JSX" },
  ts: { id: "ts", label: "TypeScript" },
  mts: { id: "ts", label: "TypeScript" },
  cts: { id: "ts", label: "TypeScript" },
  tsx: { id: "ts", label: "TSX" },
  json: { id: "json", label: "JSON" },
  jsonc: { id: "json", label: "JSONC" },
  html: { id: "html", label: "HTML" },
  htm: { id: "html", label: "HTML" },
  xml: { id: "html", label: "XML" },
  svg: { id: "html", label: "SVG" },
  css: { id: "css", label: "CSS" },
  scss: { id: "css", label: "SCSS" },
  less: { id: "css", label: "Less" },
  md: { id: "md", label: "Markdown" },
  mdx: { id: "md", label: "MDX" },
  sh: { id: "sh", label: "Shell" },
  bash: { id: "sh", label: "Bash" },
  zsh: { id: "sh", label: "Zsh" },
  env: { id: "ini", label: "Env" },
  py: { id: "py", label: "Python" },
  pyi: { id: "py", label: "Python" },
  rs: { id: "rs", label: "Rust" },
  rt: {id:"rattle",label:"Rattle"},
  ultra: {id:"ultra",label:"Ultra"},
  hex: {id:"hex",label:"Hex"},
  blood: { id: "blood", label: "Blood" },
  go: { id: "go", label: "Go" },
  sql: { id: "sql", label: "SQL" },
  yml: { id: "yaml", label: "YAML" },
  yaml: { id: "yaml", label: "YAML" },
  toml: { id: "ini", label: "TOML" },
  ini: { id: "ini", label: "INI" },
  cfg: { id: "ini", label: "Config" },
  conf: { id: "ini", label: "Config" },
  lua: { id: "lua", label: "Lua" },
  janet: { id: "lisp", label: "Janet" },
  scm: { id: "lisp", label: "Scheme" },
  lisp: { id: "lisp", label: "Lisp" },
  clj: { id: "lisp", label: "Clojure" },
  gleam: { id: "beam", label: "Gleam" },
  ex: { id: "beam", label: "Elixir" },
  exs: { id: "beam", label: "Elixir" },
  erl: { id: "beam", label: "Erlang" },
  mario: { id: "mario", label: "Mario DSL" },
  dl: { id: "dl", label: "Datalog" },
  rego: { id: "dl", label: "Rego" },
  zig: { id: "zig", label: "Zig" },
  java: { id: "jvm", label: "Java" },
  kt: { id: "jvm", label: "Kotlin" },
  swift: { id: "jvm", label: "Swift" },
  cs: { id: "jvm", label: "C#" },
  rb: { id: "rb", label: "Ruby" },
  typ: { id: "md", label: "Typst" },
};

const GRAMMARS: Record<string, LangGrammar> = {
  c: C_GRAMMAR,
  ts: JS_GRAMMAR,
  py: PY_GRAMMAR,
  rs: RUST_GRAMMAR,
  rattle: {...RUST_GRAMMAR,id:"rattle",label:"Rattle",keywords:new Set([...RUST_GRAMMAR.keywords,"requires","ensures","total"])},
  ultra: {id:"ultra",label:"Ultra",keywords:wordSet("box fn extern spec let return")},
  hex: {id:"hex",label:"Hex",lineComment:";",keywords:wordSet("")},
  blood: BLOOD_GRAMMAR,
  go: GO_GRAMMAR,
  sh: SH_GRAMMAR,
  sql: SQL_GRAMMAR,
  lua: LUA_GRAMMAR,
  lisp: LISP_GRAMMAR,
  beam: BEAM_GRAMMAR,
  mario: MARIO_GRAMMAR,
  dl: DATALOG_GRAMMAR,
  zig: ZIG_GRAMMAR,
  jvm: JVM_GRAMMAR,
  rb: RUBY_GRAMMAR,
};

export function detectLanguage(filePath: string): LanguageInfo {
  const base = (filePath || "").split("/").pop() || "";
  const lower = base.toLowerCase();
  if (lower === "dockerfile" || lower.startsWith("dockerfile.")) {return { id: "sh", label: "Dockerfile" };}
  if (lower === "makefile" || lower === "gnumakefile") {return { id: "sh", label: "Makefile" };}
  if (lower.startsWith(".env")) {return { id: "ini", label: "Env" };}
  const dot = lower.lastIndexOf(".");
  if (dot <= 0) {return { id: "plain", label: "Text" };}
  const ext = lower.slice(dot + 1);
  return EXT_TO_LANG[ext] || { id: "plain", label: ext.toUpperCase() };
}

function pushToken(out: SyntaxToken[], kind: SyntaxTokenKind, text: string) {
  if (!text) {return;}
  const prev = out[out.length - 1];
  if (prev && prev.kind === kind) {
    out[out.length - 1] = { kind, text: prev.text + text };
  } else {
    out.push({ kind, text });
  }
}

function isIdentStart(ch: number): boolean {
  return (ch >= 65 && ch <= 90) || (ch >= 97 && ch <= 122) || ch === 95 || ch === 36;
}

function isIdentPart(ch: number): boolean {
  return isIdentStart(ch) || (ch >= 48 && ch <= 57);
}

function isDigit(ch: number): boolean {
  return ch >= 48 && ch <= 57;
}

function tokenizeJson(src: string): ReadonlyArray<SyntaxToken> {
  const out: SyntaxToken[] = [];
  const len = src.length;
  let i = 0;
  while (i < len) {
    const ch = src.charCodeAt(i);
    if (src.startsWith(SLASH_SLASH, i)) {
      const end = src.indexOf("\n", i);
      const next = end < 0 ? len : end;
      pushToken(out, "com", src.slice(i, next));
      i = next;
      continue;
    }
    if (ch === 34) {
      let j = i + 1;
      while (j < len) {
        const c = src.charCodeAt(j);
        if (c === 92) {j += 2; continue;}
        if (c === 34) {j += 1; break;}
        j += 1;
      }
      let k = j;
      while (k < len && (src.charCodeAt(k) === 32 || src.charCodeAt(k) === 9)) {k += 1;}
      const isKey = k < len && src.charCodeAt(k) === 58;
      pushToken(out, isKey ? "prop" : "str", src.slice(i, j));
      i = j;
      continue;
    }
    if (isDigit(ch) || (ch === 45 && i + 1 < len && isDigit(src.charCodeAt(i + 1)))) {
      let j = i + 1;
      while (j < len && /[0-9eE.+_-]/.test(src[j])) {j += 1;}
      pushToken(out, "num", src.slice(i, j));
      i = j;
      continue;
    }
    if (isIdentStart(ch)) {
      let j = i + 1;
      while (j < len && isIdentPart(src.charCodeAt(j))) {j += 1;}
      const word = src.slice(i, j);
      pushToken(out, word === "true" || word === "false" || word === "null" ? "kw" : "plain", word);
      i = j;
      continue;
    }
    pushToken(out, ch === 58 || ch === 44 ? "op" : "plain", src[i]);
    i += 1;
  }
  return out;
}

function tokenizeHtml(src: string): ReadonlyArray<SyntaxToken> {
  const out: SyntaxToken[] = [];
  const len = src.length;
  let i = 0;
  while (i < len) {
    if (src.startsWith("<!--", i)) {
      const end = src.indexOf("-->", i + 4);
      const next = end < 0 ? len : end + 3;
      pushToken(out, "com", src.slice(i, next));
      i = next;
      continue;
    }
    if (src.startsWith("<!", i)) {
      const end = src.indexOf(">", i + 2);
      const next = end < 0 ? len : end + 1;
      pushToken(out, "pre", src.slice(i, next));
      i = next;
      continue;
    }
    if (src[i] === "<") {
      let j = i + 1;
      pushToken(out, "op", "<");
      if (j < len && src[j] === "/") {
        pushToken(out, "op", "/");
        j += 1;
      }
      const nameStart = j;
      while (j < len && /[a-zA-Z0-9_:-]/.test(src[j])) {j += 1;}
      if (j > nameStart) {pushToken(out, "tag", src.slice(nameStart, j));}
      while (j < len && src[j] !== ">") {
        const c = src[j];
        if (c === '"' || c === "'") {
          let q = j + 1;
          while (q < len && src[q] !== c) {q += 1;}
          if (q < len) {q += 1;}
          pushToken(out, "str", src.slice(j, q));
          j = q;
        } else if (/[a-zA-Z_:-]/.test(c)) {
          let a = j + 1;
          while (a < len && /[a-zA-Z0-9_:-]/.test(src[a])) {a += 1;}
          pushToken(out, "attr", src.slice(j, a));
          j = a;
        } else if (c === "=" || c === "/") {
          pushToken(out, "op", c);
          j += 1;
        } else {
          pushToken(out, "plain", c);
          j += 1;
        }
      }
      if (j < len && src[j] === ">") {
        pushToken(out, "op", ">");
        j += 1;
      }
      i = j;
      continue;
    }
    const nextLt = src.indexOf("<", i + 1);
    const next = nextLt < 0 ? len : nextLt;
    pushToken(out, "plain", src.slice(i, next));
    i = next;
  }
  return out;
}

function tokenizeCss(src: string): ReadonlyArray<SyntaxToken> {
  const out: SyntaxToken[] = [];
  const len = src.length;
  let i = 0;
  let inRule = false;
  while (i < len) {
    if (src.startsWith(SLASH_STAR, i)) {
      const end = src.indexOf(STAR_SLASH, i + 2);
      const next = end < 0 ? len : end + 2;
      pushToken(out, "com", src.slice(i, next));
      i = next;
      continue;
    }
    const c = src[i];
    if (c === "{") {inRule = true; pushToken(out, "op", c); i += 1; continue;}
    if (c === "}") {inRule = false; pushToken(out, "op", c); i += 1; continue;}
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < len && src[j] !== c) {
        if (src[j] === "\\") {j += 2; continue;}
        j += 1;
      }
      if (j < len) {j += 1;}
      pushToken(out, "str", src.slice(i, j));
      i = j;
      continue;
    }
    if (c === "@") {
      let j = i + 1;
      while (j < len && /[a-zA-Z0-9_-]/.test(src[j])) {j += 1;}
      pushToken(out, "kw", src.slice(i, j));
      i = j;
      continue;
    }
    if (c === HASH && i + 1 < len && /[0-9a-fA-F]/.test(src[i + 1])) {
      let j = i + 1;
      while (j < len && /[0-9a-fA-F]/.test(src[j])) {j += 1;}
      pushToken(out, inRule ? "num" : "tag", src.slice(i, j));
      i = j;
      continue;
    }
    if (/[0-9]/.test(c)) {
      let j = i + 1;
      while (j < len && /[0-9.%a-zA-Z]/.test(src[j])) {j += 1;}
      pushToken(out, "num", src.slice(i, j));
      i = j;
      continue;
    }
    if (/[a-zA-Z_.-]/.test(c)) {
      let j = i + 1;
      while (j < len && /[a-zA-Z0-9_-]/.test(src[j])) {j += 1;}
      const word = src.slice(i, j);
      let k = j;
      while (k < len && (src[k] === " " || src[k] === "\t")) {k += 1;}
      const isProp = inRule && src[k] === ":";
      pushToken(out, isProp ? "prop" : inRule ? "plain" : "tag", word);
      i = j;
      continue;
    }
    pushToken(out, "plain", c);
    i += 1;
  }
  return out;
}

function tokenizeMarkdown(src: string): ReadonlyArray<SyntaxToken> {
  const out: SyntaxToken[] = [];
  const lines = src.split("\n");
  let inFence = false;
  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];
    const nl = idx < lines.length - 1 ? "\n" : "";
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      pushToken(out, "pre", line + nl);
      continue;
    }
    if (inFence) {
      pushToken(out, "str", line + nl);
      continue;
    }
    if (/^\s*#{1,6}\s/.test(line)) {
      pushToken(out, "kw", line + nl);
      continue;
    }
    if (/^\s*[-*+]\s/.test(line) || /^\s*\d+\.\s/.test(line)) {
      const m = line.match(/^(\s*(?:[-*+]|\d+\.)\s)(.*)$/);
      if (m) {
        pushToken(out, "op", m[1]);
        tokenizeMdInline(out, m[2]);
        if (nl) {pushToken(out, "plain", nl);}
        continue;
      }
    }
    if (/^\s*>/.test(line)) {
      pushToken(out, "com", line + nl);
      continue;
    }
    tokenizeMdInline(out, line);
    if (nl) {pushToken(out, "plain", nl);}
  }
  return out;
}

function tokenizeMdInline(out: SyntaxToken[], line: string) {
  let i = 0;
  const len = line.length;
  while (i < len) {
    if (line[i] === "`") {
      const end = line.indexOf("`", i + 1);
      if (end > i) {
        pushToken(out, "str", line.slice(i, end + 1));
        i = end + 1;
        continue;
      }
    }
    if (line.startsWith("**", i)) {
      const end = line.indexOf("**", i + 2);
      if (end > i + 2) {
        pushToken(out, "fn", line.slice(i, end + 2));
        i = end + 2;
        continue;
      }
    }
    if (line[i] === "[") {
      const close = line.indexOf("](", i + 1);
      const endParen = close > i ? line.indexOf(")", close + 2) : -1;
      if (endParen > close) {
        pushToken(out, "attr", line.slice(i, close + 1));
        pushToken(out, "str", line.slice(close + 1, endParen + 1));
        i = endParen + 1;
        continue;
      }
    }
    pushToken(out, "plain", line[i]);
    i += 1;
  }
}

function tokenizeKeyValue(src: string): ReadonlyArray<SyntaxToken> {
  const out: SyntaxToken[] = [];
  const lines = src.split("\n");
  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];
    const nl = idx < lines.length - 1 ? "\n" : "";
    const trimmed = line.trimStart();
    if (trimmed.startsWith(HASH) || trimmed.startsWith(String.fromCharCode(59))) {
      pushToken(out, "com", line + nl);
      continue;
    }
    if (/^\s*\[.+\]\s*$/.test(line)) {
      pushToken(out, "pre", line + nl);
      continue;
    }
    const kv = line.match(/^(\s*(?:-\s+)?)([A-Za-z0-9_.-]+)(\s*[:=]\s*)(.*)$/);
    if (kv) {
      if (kv[1]) {pushToken(out, "op", kv[1]);}
      pushToken(out, "prop", kv[2]);
      pushToken(out, "op", kv[3]);
      const val = kv[4];
      if (/^(true|false|null|yes|no)$/i.test(val.trim())) {
        pushToken(out, "kw", val);
      } else if (/^-?\d+(\.\d+)?$/.test(val.trim())) {
        pushToken(out, "num", val);
      } else if (/^["']/.test(val.trim())) {
        pushToken(out, "str", val);
      } else {
        pushToken(out, "plain", val);
      }
      if (nl) {pushToken(out, "plain", nl);}
      continue;
    }
    pushToken(out, "plain", line + nl);
  }
  return out;
}

function tokenizeGrammar(src: string, g: LangGrammar): ReadonlyArray<SyntaxToken> {
  const out: SyntaxToken[] = [];
  const len = src.length;
  let i = 0;
  let lineStart = true;

  while (i < len) {
    const ch = src.charCodeAt(i);
    if (ch === 10) {
      pushToken(out, "plain", "\n");
      i += 1;
      lineStart = true;
      continue;
    }
    if (ch === 32 || ch === 9 || ch === 13) {
      let j = i + 1;
      while (j < len) {
        const c = src.charCodeAt(j);
        if (c !== 32 && c !== 9 && c !== 13) {break;}
        j += 1;
      }
      pushToken(out, "plain", src.slice(i, j));
      i = j;
      continue;
    }
    if (g.preprocessor && lineStart && src[i] === HASH) {
      const end = src.indexOf("\n", i);
      const next = end < 0 ? len : end;
      pushToken(out, "pre", src.slice(i, next));
      i = next;
      lineStart = false;
      continue;
    }
    lineStart = false;

    if (g.lineComment && src.startsWith(g.lineComment, i)) {
      const end = src.indexOf("\n", i);
      const next = end < 0 ? len : end;
      pushToken(out, "com", src.slice(i, next));
      i = next;
      continue;
    }
    if (g.blockStart && g.blockEnd && src.startsWith(g.blockStart, i)) {
      const end = src.indexOf(g.blockEnd, i + g.blockStart.length);
      const next = end < 0 ? len : end + g.blockEnd.length;
      pushToken(out, "com", src.slice(i, next));
      i = next;
      continue;
    }
    if (ch === 34 || ch === 39 || (g.backtickStrings && ch === 96)) {
      const quote = ch;
      let j = i + 1;
      while (j < len) {
        const c = src.charCodeAt(j);
        if (c === 92) {j += 2; continue;}
        if (c === quote) {j += 1; break;}
        if (quote !== 96 && c === 10) {break;}
        j += 1;
      }
      pushToken(out, "str", src.slice(i, j));
      i = j;
      continue;
    }
    if (isDigit(ch)) {
      let j = i + 1;
      while (j < len && /[0-9a-fA-FxXoObB._eE]/.test(src[j])) {j += 1;}
      pushToken(out, "num", src.slice(i, j));
      i = j;
      continue;
    }
    if (g.id === "py" && src[i] === "@") {
      let j = i + 1;
      while (j < len && /[A-Za-z0-9_.]/.test(src[j])) {j += 1;}
      pushToken(out, "pre", src.slice(i, j));
      i = j;
      continue;
    }
    if (g.id === "sh" && src[i] === "$") {
      let j = i + 1;
      if (j < len && src[j] === "{") {
        const end = src.indexOf("}", j);
        j = end < 0 ? len : end + 1;
      } else {
        while (j < len && /[A-Za-z0-9_?@#*]/.test(src[j])) {j += 1;}
      }
      pushToken(out, "prop", src.slice(i, j));
      i = j;
      continue;
    }
    if (isIdentStart(ch)) {
      let j = i + 1;
      while (j < len && isIdentPart(src.charCodeAt(j))) {j += 1;}
      const raw = src.slice(i, j);
      const key = g.caseInsensitive ? raw.toLowerCase() : raw;
      if (g.keywords.has(key)) {
        pushToken(out, "kw", raw);
      } else if (g.atoms?.has(key)) {
        pushToken(out, "num", raw);
      } else if (g.types?.has(key) || (raw.length > 1 && raw[0] >= "A" && raw[0] <= "Z" && /[a-z]/.test(raw))) {
        pushToken(out, "type", raw);
      } else if (j < len && src[j] === "(") {
        pushToken(out, "fn", raw);
      } else {
        pushToken(out, "plain", raw);
      }
      i = j;
      continue;
    }
    pushToken(out, OP_CHARS.includes(src[i]) ? "op" : "plain", src[i]);
    i += 1;
  }
  return out;
}

let cachedKey = "";
let cachedResult: ReadonlyArray<SyntaxToken> = [];
const MAX_HIGHLIGHT_CHARS = 180_000;

export function tokenizeSource(filePath: string, source: string): ReadonlyArray<SyntaxToken> {
  if (!source) {return [];}
  const lang = detectLanguage(filePath);
  if (lang.id === "plain" || source.length > MAX_HIGHLIGHT_CHARS) {
    return [{ kind: "plain", text: source }];
  }
  const key = `${lang.id}:${source.length}:${source.slice(0, 48)}:${source.slice(-48)}`;
  if (key === cachedKey && cachedResult.length > 0 && cachedResult.map((t) => t.text).join("") === source) {
    return cachedResult;
  }
  let tokens: ReadonlyArray<SyntaxToken>;
  if (lang.id === "json") {tokens = tokenizeJson(source);}
  else if (lang.id === "html") {tokens = tokenizeHtml(source);}
  else if (lang.id === "css") {tokens = tokenizeCss(source);}
  else if (lang.id === "md") {tokens = tokenizeMarkdown(source);}
  else if (lang.id === "yaml" || lang.id === "ini") {tokens = tokenizeKeyValue(source);}
  else {
    const grammar = GRAMMARS[lang.id];
    tokens = grammar ? tokenizeGrammar(source, grammar) : [{ kind: "plain", text: source }];
  }
  cachedKey = key;
  cachedResult = tokens;
  return tokens;
}
