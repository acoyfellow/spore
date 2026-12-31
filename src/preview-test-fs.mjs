const WRAPPED = "appendFile appendFileSync chown chownSync chmod chmodSync copyFile copyFileSync cp cpSync createReadStream createWriteStream glob globSync lchown lchownSync link linkSync lutimes lutimesSync mkdir mkdirSync mkdtemp mkdtempSync open openSync openAsBlob opendir opendirSync readlink readlinkSync rename renameSync rm rmSync rmdir rmdirSync statfs statfsSync symlink symlinkSync truncate truncateSync unlink unlinkSync unwatchFile utimes utimesSync watch watchFile writeFile writeFileSync".split(" ");
const DIRECT = "close closeSync fchmod fchmodSync fchown fchownSync fdatasync fdatasyncSync fstat fstatSync fsync fsyncSync ftruncate ftruncateSync futimes futimesSync read readSync readv readvSync write writeSync writev writevSync constants Stats Dirent ReadStream WriteStream".split(" ");
const READS = ["access", "lstat", "readdir", "readFile", "realpath", "stat"];
const PROMISE_WRAPPED = "appendFile chmod chown copyFile cp glob lchown link lutimes mkdir mkdtemp open opendir readlink rename rm rmdir statfs symlink truncate unlink utimes watch writeFile".split(" ");
const PATH_NAMES = "basename delimiter dirname extname format isAbsolute join matchesGlob normalize parse sep toNamespacedPath win32".split(" ");
const BASE = "__spore_test__";

export const REPO_ROOT = "/repo";
export const TEST_FS_PATHS = { fs: `${BASE}/fs.mjs`, promises: `${BASE}/fs-promises.mjs`, path: `${BASE}/path.mjs`, setup: `${BASE}/setup.mjs`, repo: `${BASE}/repo.bin`, index: `${BASE}/repo-index.json` };

export const TEST_FS_ALIASES = new Map([
  ["node:fs", TEST_FS_PATHS.fs], ["fs", TEST_FS_PATHS.fs],
  ["node:fs/promises", TEST_FS_PATHS.promises], ["fs/promises", TEST_FS_PATHS.promises],
  ["node:path", TEST_FS_PATHS.path], ["path", TEST_FS_PATHS.path], ["node:path/posix", TEST_FS_PATHS.path],
]);

const SETUP_SOURCE = `import process from "node:process";\nprocess.cwd = () => ${JSON.stringify(REPO_ROOT)};\n`;

const PATH_SOURCE = `import real from "node:path";
import "./setup.mjs";
export const resolve = (...parts) => real.resolve(process.cwd(), ...parts);
export const relative = (from, to) => real.relative(resolve(from), resolve(to));
export const { ${PATH_NAMES.join(", ")} } = real;
const path = { ...real, resolve, relative };
path.posix = path;
export const posix = path;
export default path;
`;

const FS_SOURCE = String.raw`import real from "node:fs";
import { Buffer } from "node:buffer";
import { fileURLToPath } from "node:url";
import path from "./path.mjs";
import index from "./repo-index.json";
import blob from "./repo.bin";
const ROOT = "/repo";
const COMPILED = "/bundle";
const files = new Map(index);
const folders = new Map([["", new Set()]]);
for (const name of files.keys()) {
  const parts = name.split("/");
  for (let depth = 0; depth < parts.length; depth += 1) {
    const parent = parts.slice(0, depth).join("/");
    if (!folders.has(parent)) {folders.set(parent, new Set());}
    folders.get(parent).add(parts[depth]);
  }
}

function absolute(target) {
  if (target instanceof URL || target?.protocol === "file:") {return path.normalize(fileURLToPath(target));}
  if (typeof target === "string") {return path.resolve(target);}
  return Buffer.isBuffer(target) ? path.resolve(target.toString()) : "";
}

function repoPath(target) {
  const full = absolute(target);
  for (const root of [ROOT, COMPILED]) {
    if (full === root) {return "";}
    if (!full.startsWith(root + "/")) {continue;}
    const name = full.slice(root.length + 1);
    if (/(?:^|\/)(?:node_modules|\.git)(?:\/|$)/.test(name)) {throw new Error("node_modules and .git are not available as files in Spore tests: " + name);}
    return name;
  }
  return null;
}

function fail(code, errno, message, syscall, name) {
  const file = name ? ROOT + "/" + name : ROOT;
  return Object.assign(new Error(code + ": " + message + ", " + syscall + " '" + file + "'"), { code, errno, syscall, path: file });
}

function find(name, syscall) {
  if (files.has(name)) {return "file";}
  if (folders.has(name)) {return "folder";}
  const parts = name.split("/");
  for (let depth = 1; depth < parts.length; depth += 1) {
    if (files.has(parts.slice(0, depth).join("/"))) {throw fail("ENOTDIR", -20, "not a directory", syscall, name);}
  }
  throw fail("ENOENT", -2, "no such file or directory", syscall, name);
}

function describe(name, syscall) {
  const isFile = find(name, syscall) === "file";
  const size = isFile ? files.get(name)[1] : 0;
  const time = new Date(0);
  return {
    dev: 0, ino: 0, mode: isFile ? 0o100444 : 0o040555, nlink: 1, uid: 0, gid: 0, rdev: 0, size, blksize: 4096, blocks: Math.ceil(size / 512),
    atimeMs: 0, mtimeMs: 0, ctimeMs: 0, birthtimeMs: 0, atime: time, mtime: time, ctime: time, birthtime: time,
    isFile: () => isFile, isDirectory: () => !isFile, isSymbolicLink: () => false, isFIFO: () => false, isSocket: () => false, isBlockDevice: () => false, isCharacterDevice: () => false,
  };
}

function encodingOf(options) {
  return typeof options === "string" ? options : options?.encoding;
}

function list(name, options) {
  if (find(name, "scandir") === "file") {throw fail("ENOTDIR", -20, "not a directory", "scandir", name);}
  const encoding = encodingOf(options);
  if (encoding && encoding !== "utf8" && encoding !== "utf-8") {throw new Error("readdir encoding " + encoding + " is not supported for repo files");}
  const out = [];
  const walk = (folder, prefix) => {
    for (const entry of [...folders.get(folder)].sort()) {
      const child = folder ? folder + "/" + entry : entry;
      const isDirectory = folders.has(child);
      const parentPath = folder ? ROOT + "/" + folder : ROOT;
      out.push(options?.withFileTypes
        ? { name: entry, parentPath, path: parentPath, isFile: () => !isDirectory, isDirectory: () => isDirectory, isSymbolicLink: () => false, isFIFO: () => false, isSocket: () => false, isBlockDevice: () => false, isCharacterDevice: () => false }
        : prefix + entry);
      if (options?.recursive && isDirectory) {walk(child, prefix + entry + "/");}
    }
  };
  walk(name, "");
  return out;
}

const repo = {
  access(name, mode = 0) {
    find(name, "access");
    if (mode & 2) {throw fail("EROFS", -30, "read-only file system", "access", name);}
    if (mode & 1 && files.has(name)) {throw new Error("File modes are not known for repo files");}
  },
  lstat: (name, options) => {
    if (options?.bigint) {throw new Error("bigint stats are not supported for repo files");}
    return describe(name, "lstat");
  },
  readdir: list,
  readFile(name, options) {
    if (find(name, "open") === "folder") {throw fail("EISDIR", -21, "illegal operation on a directory", "read", name);}
    const [offset, size] = files.get(name);
    const bytes = Buffer.from(blob.slice(offset, offset + size));
    const encoding = encodingOf(options);
    return encoding && encoding !== "buffer" ? bytes.toString(encoding) : bytes;
  },
  realpath(name) {
    find(name, "realpath");
    return name ? ROOT + "/" + name : ROOT;
  },
  stat: (name, options) => {
    if (options?.bigint) {throw new Error("bigint stats are not supported for repo files");}
    try {
      return describe(name, "stat");
    } catch (error) {
      if (options?.throwIfNoEntry === false && error.code === "ENOENT") {return undefined;}
      throw error;
    }
  },
};

function localPath(target) {
  return typeof target === "string" && !path.isAbsolute(target) ? path.resolve(target) : target;
}

function syncReader(name) {
  return (target, ...args) => {
    const found = repoPath(target);
    return found === null ? real[name + "Sync"](localPath(target), ...args) : repo[name](found, ...args);
  };
}

function promiseReader(name) {
  return async (target, ...args) => {
    const found = repoPath(target);
    return found === null ? real.promises[name](localPath(target), ...args) : repo[name](found, ...args);
  };
}

function callbackReader(name) {
  return (target, ...args) => {
    const done = args.pop();
    if (typeof done !== "function") {throw new TypeError("The callback argument must be a function");}
    promiseReader(name)(target, ...args).then((value) => queueMicrotask(() => done(null, value)), (error) => queueMicrotask(() => done(error)));
  };
}

function guard(owner, name) {
  return (...args) => {
    const twoPaths = /^(?:copyFile|cp|link|rename|symlink)/.test(name);
    const count = twoPaths ? 2 : 1;
    if (/^glob/.test(name) || args.slice(0, count).some((target) => repoPath(target) !== null)) {
      throw Object.assign(new Error("EROFS: repo files are read-only in Spore tests, and fs." + name + " is not supported on them"), { code: "EROFS", errno: -30, syscall: name });
    }
    return owner[name](...args);
  };
}

export { real };
export const existsSync = (target) => {
  const found = repoPath(target);
  return found === null ? real.existsSync(target) : files.has(found) || folders.has(found);
};
export const exists = (target, done) => {queueMicrotask(() => done(existsSync(target)));};
__EXPORTS__
`;

function buildFsSource() {
  const lines = [
    ...READS.flatMap((name) => [`export const ${name}Sync = syncReader("${name}");`, `export const ${name} = callbackReader("${name}");`]),
    ...WRAPPED.map((name) => `export const ${name} = guard(real, "${name}");`),
    `export const { ${DIRECT.join(", ")} } = real;`,
    "export const promises = { constants: real.promises.constants };",
    ...READS.map((name) => `promises.${name} = promiseReader("${name}");`),
    ...PROMISE_WRAPPED.map((name) => `promises.${name} = async (...args) => guard(real.promises, "${name}")(...args);`),
    `export default { ${[...READS.flatMap((name) => [`${name}Sync`, name]), ...WRAPPED, ...DIRECT, "existsSync", "exists", "promises"].join(", ")} };`,
  ];
  return FS_SOURCE.replace("__EXPORTS__", () => lines.join("\n"));
}

const PROMISES_SOURCE = `import { promises } from "./fs.mjs";\nexport const { constants, ${[...READS, ...PROMISE_WRAPPED].join(", ")} } = promises;\nexport default promises;\n`;

export const TEST_FS_SOURCES = {
  [TEST_FS_PATHS.setup]: SETUP_SOURCE,
  [TEST_FS_PATHS.path]: PATH_SOURCE,
  [TEST_FS_PATHS.fs]: buildFsSource(),
  [TEST_FS_PATHS.promises]: PROMISES_SOURCE,
};

export function packRepoFiles(files) {
  const index = [];
  let size = 0;
  for (const [name, bytes] of files) {
    index.push([name, [size, bytes.byteLength]]);
    size += bytes.byteLength;
  }
  const blob = new Uint8Array(size);
  for (const [name, [offset]] of index) {blob.set(files.get(name), offset);}
  return { [TEST_FS_PATHS.repo]: { data: blob.buffer }, [TEST_FS_PATHS.index]: { json: index } };
}
