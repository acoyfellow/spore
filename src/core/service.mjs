import { Context, Effect, Schema } from "effect";
import {
  AmberInput,
  BinsStatusInput,
  BrowserActionInput,
  EvalJsInput,
  ExecInput,
  ForkInput,
  HistoryInput,
  ListFilesInput,
  WriteFilesInput,
  SporeGraphInput,
  GitStatusInput,
  GitLogInput,
  LanguageExecInput,
  ListSporesInput,
  McpfsMountInput,
  McpfsPassportInput,
  McpfsStatusInput,
  MountRepoInput,
  NetFetchInput,
  NetPolicyInput,
  R2StatusInput,
  RaceInput,
  ReadFileInput,
  ReceiptsInput,
  RepoDiffInput,
  ResetInput,
  RewindInput,
  ScoutCheckInput,
  SemguardCheckInput,
  SnapshotRestoreInput,
  SnapshotSaveInput,
  SporeError,
  SwarmInput,
  toToolInputSchema,
  WarmBinsInput,
  WriteFileInput,
} from "./schema.mjs";

export const SporeBox = Context.Service("spore/SporeBox");

export const SPORE_OPERATIONS = [
  {
    name: "exec",
    method: "exec",
    description:
      "Run a shell command in /workspace inside Linux 7.3 (aarch64 Wasm, 64 MiB). Has BusyBox, jq, qjs, sqlite3, plus lazy R2 binaries in /opt/spore (micropython, rg, esbuild, tcc, mlr, valkey-server, valkey-cli, nats-server, nats, typst, cadical, opa, semguard) and any mounted GitHub repo at /repo. Set shadow=true to dry-run and roll back, or semguardGate=true to enforce .semguard/rules before committing.",
    schema: ExecInput,
  },
  {
    name: "eval_js",
    description:
      "Execute JavaScript inside QuickJS-NG (qjs --std) running inside the airgapped Linux kernel. Optional JSON/string input is passed on stdin.",
    method: "evalJs",
    schema: EvalJsInput,
  },
  {
    name: "read_file",
    description: "Read a UTF-8 file from durable /workspace storage (backed by Durable Object SQLite).",
    method: "readFile",
    schema: ReadFileInput,
  },
  {
    name: "write_file",
    description: "Write a UTF-8 file into durable /workspace storage (persisted in SQLite and recorded in history).",
    method: "writeFile",
    schema: WriteFileInput,
  },
  {
    name: "write_files",
    description: "Batch-write multiple files into /workspace in one MCP call.",
    method: "writeFiles",
    schema: WriteFilesInput,
  },
  {
    name: "spore_graph",
    description: "Execute a static multi-step pipeline (write_files -> fast_wasm/exec -> read_file) in a single round-trip.",
    method: "sporeGraph",
    schema: SporeGraphInput,
  },
  {
    name: "git_status",
    description: "Inspect git status (--short --branch) in /workspace.",
    method: "gitStatus",
    schema: GitStatusInput,
  },
  {
    name: "git_log",
    description: "Inspect recent git commits (--oneline) in /workspace.",
    method: "gitLog",
    schema: GitLogInput,
  },
  {
    name: "list_files",
    description: "List all persisted files and directories in /workspace.",
    method: "listFiles",
    schema: ListFilesInput,
  },
  {
    name: "mount_repo",
    description:
      "Lazy-mount any public GitHub repository at /repo via async 9p without cloning. Fetches 0 blob bytes until a file is actually read.",
    method: "mountRepo",
    schema: MountRepoInput,
  },
  {
    name: "repo_diff",
    description: "Inspect copy-on-write edits made inside /repo along with lazy 9p fetch statistics.",
    method: "repoDiff",
    schema: RepoDiffInput,
  },
  {
    name:'language_exec',method:'languageExec',schema:LanguageExecInput,
    description:'Check/build (ephemeral)/run/test/bench .ultra or Zero .wasm/.wasm.hex, check a Zero .hex leaf, or run/test/bench .js, .lua, .py in the ARM64 guest. Test and bench require expected stdout excluding one final newline. Bench checks five outputs. Ultra uses one shadow guest, no stdin, aggregate batchMs.',
  },
  {
    name: "list_spores",
    description: "List Spore stacks, readiness, lazy-loaded toolchains and starter commands.",
    method: "listSpores",
    schema: ListSporesInput,
  },
  {
    name: "bins_status",
    description: "Inspect the lazy R2 /opt/spore 9p mount: available static aarch64 binaries, fetch count, and bytes fetched.",
    method: "binsStatus",
    schema: BinsStatusInput,
  },
  {
    name: "history",
    description: "List recent transactional /workspace steps with file diffs and Sundog Warden verdicts.",
    method: "history",
    schema: HistoryInput,
  },
  {
    name: "rewind",
    description: "Roll back /workspace to an earlier transactional step number (0 clears /workspace).",
    method: "rewind",
    schema: RewindInput,
  },
  {
    name: "fork",
    description: "Signed-in owner: specify ?owner=HANDLE&box=NAME and copy the workspace to a new private repository, optionally running a command there.",
    method: "fork",
    schema: ForkInput,
  },
  {
    name: "race",
    description:
      "Fork parallel Durable Object boxes to race candidate commands and grade them by real kwtel kernel trace and stdout.",
    method: "race",
    schema: RaceInput,
  },
  {
    name: "receipts",
    description:
      "Read the Ed25519 hash-chained kernel execution receipts for this box, or pass verify=true to cryptographically verify the chain.",
    method: "receipts",
    schema: ReceiptsInput,
  },
  {
    name: "amber",
    description:
      "Drive durable Amber dq.wasm approval gates (action: start, answer, evict, status) paused by the Linux kernel.",
    method: "amber",
    schema: AmberInput,
  },
  {
    name: "reset",
    description: "Reboot the Linux 7.3 VM cleanly. Pass wipe=true to also clear /workspace and Warden state.",
    method: "reset",
    schema: ResetInput,
  },
  {
    name: "net_policy",
    description:
      "Inspect or update this box's safe-by-default outbound host allowlist and replay settings. Raw internet is denied by default.",
    method: "netPolicy",
    schema: NetPolicyInput,
  },
  {
    name: "net_fetch",
    description:
      "Fetch an allowlisted https:// URL via the DO host capability proxy with host-side secret injection, kw_warden taint cutoff, and SQLite replay.",
    method: "netFetch",
    schema: NetFetchInput,
  },
  {
    name: "warm_bins",
    description:
      "Eagerly pre-warm selected /opt/spore binaries into cache so subsequent runs require zero lazy fetches.",
    method: "warmBins",
    schema: WarmBinsInput,
  },
  {
    name: "r2_status",
    description: "Inspect the optional read/write /mnt/r2 9p mount backed by the box's R2 prefix.",
    method: "r2Status",
    schema: R2StatusInput,
  },
  {
    name: "snapshot_save",
    description: "Capture a compressed 4 KiB page-delta VM RAM checkpoint with SHA-256 verification into DO SQLite.",
    method: "snapshotSave",
    schema: SnapshotSaveInput,
  },
  {
    name: "snapshot_restore",
    description: "Verify SHA-256 chunk integrity and restore a saved VM RAM page-delta snapshot from DO SQLite.",
    method: "snapshotRestore",
    schema: SnapshotRestoreInput,
  },
  {
    name: "swarm",
    description:
      "Fan out 1 to 8 parallel child Durable Objects, run competing commands/mutants concurrently, diff first syscall divergence, and rank the cleanest winner.",
    method: "swarm",
    schema: SwarmInput,
  },
  {
    name: "mcpfs_status",
    description: "Inspect MCP servers mounted as plain Plan 9 files under /mnt/mcp/ (including built-in /mnt/mcp/peer).",
    method: "mcpfsStatus",
    schema: McpfsStatusInput,
  },
  {
    name: "mcpfs_mount",
    description:
      "Mount any remote HTTPS Streamable HTTP MCP server at /mnt/mcp/<name>/ so Linux tools can ls schemas and write JSON to ./call without exposing tokens inside Linux.",
    method: "mcpfsMount",
    schema: McpfsMountInput,
  },
  {
    name: "semguard_check",
    description:
      "Run semguard (whole-program Datalog static analyzer from semguard.leostera.dev) inside Linux 7.3 against /workspace or /repo and return structured JSON violations, symbol/fact counts, and timings.",
    method: "semguardCheck",
    schema: SemguardCheckInput,
  },
  {
    name: "mcpfs_mint_passport",
    description:
      "Mint a short-lived Ed25519 Tool Passport bound to (server, tool, canonical argsSha256, maxCalls) so Linux processes can write to sensitive /mnt/mcp/<server> mounts.",
    method: "mcpfsMintPassport",
    schema: McpfsPassportInput,
  },
  {
    name: "scout_check",
    description:
      "Run zero-inference deterministic frontend QA (runtime errors, HTTP failures, horizontal overflow, WCAG 2.2 AA labels/contrast/touch targets, broken images) against this Spore's live preview and return Grade A-F plus structured selectors and fixes.",
    method: "scoutCheck",
    schema: ScoutCheckInput,
  },
  {
    name: "browser_action",
    description:
      "Drive headless browserfs v2 (goto, click, type, eval, screenshot, a11y, console) using @e1..@eN semantic refs, fidelity fast|visual, automatic next-snapshot return, UNTRUSTED_WEB tainting, and Plan 9 projection to /workspace/browser/snapshot.txt.",
    method: "browserAction",
    schema: BrowserActionInput,
  },
];

const OPERATION_MAP = new Map(SPORE_OPERATIONS.map((op) => [op.name, op]));

export function getOperationDefinitions() {
  return SPORE_OPERATIONS.map((op) => ({
    name: op.name,
    description: op.description,
    inputSchema: toToolInputSchema(op.schema),
  }));
}

export function runSporeOperation(name, rawInput = {}) {
  return Effect.gen(function* () {
    const op = OPERATION_MAP.get(name);
    if (!op) {
      return yield* Effect.fail(
        new SporeError({
          code: "UNKNOWN_OPERATION",
          status: 404,
          message: `Unknown spore operation: ${name}`,
        })
      );
    }
    const decoded = yield* Schema.decodeUnknownEffect(op.schema)(rawInput ?? {}).pipe(
      Effect.mapError(
        (cause) =>
          new SporeError({
            code: "INVALID_INPUT",
            status: 400,
            message: `Invalid arguments for ${name}: ${String(cause?.message || cause)}`,
          })
      )
    );
    const box = yield* SporeBox;
    const fn = box[op.method];
    if (typeof fn !== "function") {
      return yield* Effect.fail(
        new SporeError({
          code: "UNIMPLEMENTED",
          status: 501,
          message: `SporeBox service missing method: ${op.method}`,
        })
      );
    }
    return yield* fn(decoded);
  });
}
