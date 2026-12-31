import { parse } from "es-module-lexer/js";
import { transform } from "sucrase";

const COMMAND = /^node ((?:\.\/)?[\w@+.-]+(?:\/[\w@+.-]+)*\.(?:mjs|js|ts|mts))((?: [\w@%+=:,./-]+)*)$/;
const decoder = new TextDecoder();

export const CHECK_RECEIPT_SCHEMA = "spore.check-receipt.v1";
export const CHECK_RUNNER = "__spore_test__/run-script.mjs";
export const MAX_OUTPUT_CHARS = 1024 * 1024;

export const CHECK_RUNTIME = String.raw`import process from "node:process";
import { format } from "node:util";
const LIMIT = 1024 * 1024;
const SETTLE_MS = 50;
const STOP = new Error("process.exit");

function describe(error) {
  return "Uncaught " + (error instanceof Error ? error.name + ": " + error.message : String(error)) + "\n";
}

export async function runScript(file, args, load) {
  const saved = { log: console.log, info: console.info, debug: console.debug, warn: console.warn, error: console.error, exit: process.exit, exitCode: process.exitCode, argv: process.argv, setTimeout: globalThis.setTimeout, setInterval: globalThis.setInterval, clearTimeout: globalThis.clearTimeout, clearInterval: globalThis.clearInterval };
  const writers = [process.stdout, process.stderr].filter(Boolean).map((stream) => [stream, stream.write]);
  let output = "";
  let exit = null;
  let changed = 0;
  let stop;
  const stopped = new Promise((resolve) => {stop = resolve;});
  const finish = (code) => {
    if (exit === null) {exit = Number(code) || 0;}
    stop();
  };
  const write = (text) => {
    if (exit !== null) {return true;}
    changed += 1;
    output += typeof text === "string" ? text : new TextDecoder().decode(text);
    if (output.length > LIMIT) {
      output = output.slice(0, LIMIT) + "\nThe output was too long\n";
      finish(1);
    }
    return true;
  };
  const crash = (error) => {
    if (error === STOP || exit !== null) {return;}
    write(describe(error));
    finish(1);
  };
  const onRejection = (event) => {
    event.preventDefault();
    crash(event.reason);
  };
  const timers = new Map();
  let nextTimer = 1;
  const guard = (fn, args) => {
    try {
      const value = fn(...args);
      if (typeof value?.then === "function") {value.then(undefined, crash);}
    } catch (error) {
      crash(error);
    }
  };
  const clear = (id) => {
    const timer = timers.get(Number(id));
    timers.delete(Number(id));
    if (timer) {saved.clearTimeout.call(globalThis, timer.handle);}
  };
  const startTimer = (id) => {
    const timer = timers.get(id);
    timer.handle = timer.repeat
      ? saved.setInterval.call(globalThis, () => guard(timer.fn, timer.args), timer.ms)
      : saved.setTimeout.call(globalThis, () => {
        timers.delete(id);
        changed += 1;
        guard(timer.fn, timer.args);
      }, timer.ms);
  };
  const createTimer = (repeat) => (fn, ms, ...args) => {
    const id = nextTimer++;
    changed += 1;
    timers.set(id, { fn, ms, args, repeat });
    startTimer(id);
    return id;
  };
  const pause = (ms) => new Promise((resolve) => {saved.setTimeout.call(globalThis, resolve, ms);});
  const print = (...values) => {write(format(...values) + "\n");};
  Object.assign(console, { log: print, info: print, debug: print, warn: print, error: print });
  for (const [stream] of writers) {stream.write = write;}
  process.argv = ["node", file, ...args];
  process.exitCode = undefined;
  process.exit = (code = process.exitCode) => {
    finish(code);
    throw STOP;
  };
  globalThis.setTimeout = createTimer(false);
  globalThis.setInterval = createTimer(true);
  globalThis.clearTimeout = clear;
  globalThis.clearInterval = clear;
  globalThis.addEventListener?.("unhandledrejection", onRejection);
  process.on("unhandledRejection", crash);
  const settle = async () => {
    let before = -1;
    while (exit === null && (timers.size > 0 || before !== changed)) {
      before = changed;
      await pause(SETTLE_MS);
    }
    finish(process.exitCode);
  };
  try {
    await Promise.race([stopped, load().then(settle).catch(crash)]);
    return { exitCode: exit, output };
  } finally {
    for (const id of [...timers.keys()]) {clear(id);}
    globalThis.removeEventListener?.("unhandledrejection", onRejection);
    process.off("unhandledRejection", crash);
    for (const [stream, original] of writers) {stream.write = original;}
    const { log, info, debug, warn, error, exit: savedExit, exitCode, argv, ...globals } = saved;
    Object.assign(console, { log, info, debug, warn, error });
    Object.assign(process, { exit: savedExit, exitCode, argv });
    Object.assign(globalThis, globals);
  }
}
`;

export function wrapScript(code) {
  const [imports] = parse(code);
  const specifiers = [...new Set(imports.filter(({ type }) => type !== "dynamic" && type !== "import-meta").map(({ specifier }) => specifier))];
  const compiled = transform(code, { transforms: ["imports"], disableESTransforms: true, preserveDynamicImport: true, production: true }).code;
  const body = specifiers.reduce((text, specifier) => text.replace(`require('${specifier}')`, () => `__load(${JSON.stringify(specifier)})`), compiled);
  return [
    ...specifiers.map((specifier, index) => `import * as __dep${index} from ${JSON.stringify(specifier)};`),
    "const __wrap = (namespace) => Object.defineProperties({}, { __esModule: { value: true }, ...Object.fromEntries(Object.keys(namespace).map((key) => [key, { enumerable: true, get: () => namespace[key] }])) });",
    `const __deps = { ${specifiers.map((specifier, index) => `${JSON.stringify(specifier)}: __dep${index}`).join(", ")} };`,
    "const __load = (name) => __wrap(__deps[name]);",
    "const exports = {};",
    `export default async () => {${body}\n};`,
    "",
  ].join("\n");
}

function readScripts(workspace) {
  const source = workspace.get("package.json");
  if (!source) {return {};}
  try {
    const { scripts } = JSON.parse(typeof source === "string" ? source : decoder.decode(source));
    return scripts && typeof scripts === "object" ? scripts : {};
  } catch {
    return {};
  }
}

export function readCheckCommand(workspace, name) {
  const scripts = readScripts(workspace);
  const command = Object.hasOwn(scripts, name) ? scripts[name] : null;
  const [, target, rest] = COMMAND.exec(typeof command === "string" ? command.trim() : "") || [];
  if (!target) {return { command, file: "", args: [] };}
  const file = target.replace(/^\.\//, "");
  return { command, file: file.split("/").includes("..") || !workspace.has(file) ? "" : file, args: rest.split(" ").filter(Boolean) };
}

export function listChecks(workspace) {
  return Object.keys(readScripts(workspace)).filter((name) => readCheckCommand(workspace, name).file).sort();
}
