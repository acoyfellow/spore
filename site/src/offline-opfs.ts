export interface BrowserOfflineCaps {
  readonly wasm: boolean;
  readonly sharedArrayBuffer: boolean;
  readonly opfs: boolean;
  readonly online: boolean;
}

export interface OfflineFile {
  readonly path: string;
  readonly content: string;
}

export interface OfflineCommandResult {
  readonly output: string;
  readonly code: number;
}

export interface SyncPayload {
  readonly files: ReadonlyArray<OfflineFile>;
}

export function checkBrowserOfflineCaps(): BrowserOfflineCaps {
  const nav = typeof navigator === "undefined" ? undefined : navigator;
  return {
    wasm: typeof WebAssembly !== "undefined",
    sharedArrayBuffer: typeof SharedArrayBuffer !== "undefined",
    opfs: Boolean(nav && nav.storage && typeof nav.storage.getDirectory === "function"),
    online: nav ? nav.onLine !== false : true,
  };
}

const FALLBACK_KEY = "spore-offline-files";

function normalizePath(path: string): string {
  return path.replace(/^\/+/, "").replaceAll(/\/+/g, "/");
}

function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed === "" ? 0 : trimmed.split(/\s+/).length;
}

export class OfflineWorkspaceStore {
  private memory: Map<string, string> = new Map();
  private loaded = false;

  private async root(): Promise<FileSystemDirectoryHandle | null> {
    if (!checkBrowserOfflineCaps().opfs) {return null;}
    try {
      return await navigator.storage.getDirectory();
    } catch {
      return null;
    }
  }

  private loadFallback(): void {
    if (this.loaded) {return;}
    this.loaded = true;
    try {
      const raw = typeof localStorage === "undefined" ? null : localStorage.getItem(FALLBACK_KEY);
      if (raw) {this.memory = new Map(Object.entries(JSON.parse(raw) as Record<string, string>));}
    } catch {
      this.memory = new Map();
    }
  }

  private saveFallback(): void {
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(FALLBACK_KEY, JSON.stringify(Object.fromEntries(this.memory)));
      }
    } catch {
      return;
    }
  }

  async listFiles(): Promise<Array<string>> {
    const root = await this.root();
    if (!root) {
      this.loadFallback();
      return [...this.memory.keys()].sort();
    }
    const names: Array<string> = [];
    const iterable = root as unknown as { keys(): AsyncIterable<string> };
    for await (const name of iterable.keys()) {names.push(name);}
    return names.sort();
  }

  async writeFile(path: string, content: string): Promise<void> {
    const name = normalizePath(path).split("/").join("__");
    const root = await this.root();
    if (!root) {
      this.loadFallback();
      this.memory.set(name, content);
      this.saveFallback();
      return;
    }
    const handle = await root.getFileHandle(name, { create: true });
    const writable = await handle.createWritable();
    await writable.write(content);
    await writable.close();
  }

  async readFile(path: string): Promise<string | null> {
    const name = normalizePath(path).split("/").join("__");
    const root = await this.root();
    if (!root) {
      this.loadFallback();
      return this.memory.has(name) ? (this.memory.get(name) as string) : null;
    }
    try {
      const handle = await root.getFileHandle(name);
      return await (await handle.getFile()).text();
    } catch {
      return null;
    }
  }

  async removeFile(path: string): Promise<boolean> {
    const name = normalizePath(path).split("/").join("__");
    const root = await this.root();
    if (!root) {
      this.loadFallback();
      const had = this.memory.delete(name);
      this.saveFallback();
      return had;
    }
    try {
      await root.removeEntry(name);
      return true;
    } catch {
      return false;
    }
  }

  async runLocalCommand(cmd: string): Promise<OfflineCommandResult> {
    const parts = cmd.trim().split(/\s+/).filter((p) => p !== "");
    const [name, ...args] = parts;
    switch (name) {
      case undefined:
        return { output: "", code: 0 };
      case "help":
        return { output: "ls cat echo pwd uname wc rm help", code: 0 };
      case "pwd":
        return { output: "/opfs", code: 0 };
      case "uname":
        return { output: "Spore-Offline browser-wasm opfs", code: 0 };
      case "ls":
        return { output: (await this.listFiles()).join("\n"), code: 0 };
      case "echo": {
        const redirect = args.indexOf(">");
        if (redirect === -1) {return { output: args.join(" "), code: 0 };}
        const target = args[redirect + 1];
        if (!target) {return { output: "echo: missing target", code: 1 };}
        await this.writeFile(target, args.slice(0, redirect).join(" ") + "\n");
        return { output: "", code: 0 };
      }
      case "cat": {
        if (!args[0]) {return { output: "cat: missing file", code: 1 };}
        const text = await this.readFile(args[0]);
        return text === null
          ? { output: `cat: ${args[0]}: No such file`, code: 1 }
          : { output: text, code: 0 };
      }
      case "wc": {
        if (!args[0]) {return { output: "wc: missing file", code: 1 };}
        const text = await this.readFile(args[0]);
        if (text === null) {return { output: `wc: ${args[0]}: No such file`, code: 1 };}
        const lines = text === "" ? 0 : text.split("\n").length - (text.endsWith("\n") ? 1 : 0);
        return { output: `${lines} ${countWords(text)} ${text.length} ${args[0]}`, code: 0 };
      }
      case "rm": {
        if (!args[0]) {return { output: "rm: missing file", code: 1 };}
        const removed = await this.removeFile(args[0]);
        return removed
          ? { output: "", code: 0 }
          : { output: `rm: ${args[0]}: No such file`, code: 1 };
      }
      default:
        return { output: `${name}: command not found (try help)`, code: 127 };
    }
  }

  async buildSyncPayload(): Promise<SyncPayload> {
    const names = await this.listFiles();
    const files: Array<OfflineFile> = [];
    for (const name of names) {
      const content = await this.readFile(name);
      if (content !== null) {files.push({ path: name.replace(/__/g, "/"), content });}
    }
    return { files };
  }
}
