import { Data, Schema } from "effect";

export class SporeError extends Data.TaggedError("SporeError") {}

export const GroundingClaim = Schema.Struct({
  kind: Schema.Literals([
    "file_exists",
    "file_contains",
    "file_sha256",
    "last_exit_code",
    "last_stdout_contains",
    "last_stderr_empty",
    "semguard_passed",
  ]).annotate({ description: "Deterministic claim type checked before execution (arXiv:2612.04357v1)" }),
  path: Schema.optionalKey(Schema.String.annotate({ description: "Workspace path for file_* claims" })),
  text: Schema.optionalKey(Schema.String.annotate({ description: "Expected substring for *_contains claims" })),
  sha256: Schema.optionalKey(Schema.String.annotate({ description: "Expected hex SHA-256 for file_sha256 claims" })),
  expected: Schema.optionalKey(Schema.Unknown.annotate({ description: "Expected boolean or exit code integer" })),
});

export const ExecInput = Schema.Struct({
  cmd: Schema.String.annotate({ description: "Shell command to execute inside /workspace" }),
  stdin: Schema.optionalKey(Schema.String.annotate({ description: "Optional stdin string" })),
  cwd: Schema.optionalKey(Schema.String.annotate({ description: "Working directory (default /workspace)" })),
  timeoutMs: Schema.optionalKey(Schema.Number.annotate({ description: "Timeout in milliseconds (100..30000)" })),
  shadow: Schema.optionalKey(
    Schema.Boolean.annotate({ description: "Run speculatively, return file diff, and roll back /workspace" })
  ),
  semguardGate: Schema.optionalKey(
    Schema.Boolean.annotate({
      description:
        "Run semguard Datalog check on /workspace after the command and automatically roll back /workspace if any rule fails",
    })
  ),
  claims: Schema.optionalKey(
    Schema.Array(GroundingClaim).annotate({
      description:
        "Claim-Before-Act state assertions verified deterministically against live /workspace, last exec, and semguard before running (returns 409 GROUNDING_MISMATCH on contradiction)",
    })
  ),
});

export const EvalJsInput = Schema.Struct({
  code: Schema.String.annotate({ description: "JavaScript source code for QuickJS-NG (qjs --std)" }),
  input: Schema.optionalKey(Schema.Unknown.annotate({ description: "Optional JSON or string value passed on stdin" })),
  timeoutMs: Schema.optionalKey(Schema.Number.annotate({ description: "Timeout in milliseconds (100..30000)" })),
  shadow: Schema.optionalKey(Schema.Boolean.annotate({ description: "Dry-run and roll back /workspace changes" })),
});

export const ReadFileInput = Schema.Struct({
  path: Schema.String.annotate({ description: "Path inside /workspace, e.g. /data.json" }),
});

export const WriteFileInput = Schema.Struct({
  path: Schema.String.annotate({ description: "Path inside /workspace, e.g. /notes.txt" }),
  content: Schema.String.annotate({ description: "UTF-8 file content" }),
});

export const ListFilesInput = Schema.Struct({});

export const MountRepoInput = Schema.Struct({
  repo: Schema.String.annotate({ description: "Public GitHub repo as owner/name, e.g. acoyfellow/spore" }),
  ref: Schema.optionalKey(Schema.String.annotate({ description: "Branch, tag, or commit SHA (default HEAD)" })),
});

export const RepoDiffInput = Schema.Struct({});

export const LanguageExecInput = Schema.Struct({
  path: Schema.String,
  action: Schema.Literals(['check','build','run','test','bench']),
  stdin: Schema.optionalKey(Schema.String),
  expected: Schema.optionalKey(Schema.String),
});
export const ListSporesInput = Schema.Struct({});

export const BinsStatusInput = Schema.Struct({});

export const HistoryInput = Schema.Struct({
  limit: Schema.optionalKey(Schema.Number.annotate({ description: "Maximum steps to return (1..25)" })),
});

export const RewindInput = Schema.Struct({
  step: Schema.Number.annotate({ description: "Target step number from history (0 clears /workspace)" }),
});

export const ForkInput = Schema.Struct({
  to: Schema.String.annotate({ description: "Destination box name" }),
  cmd: Schema.optionalKey(Schema.String.annotate({ description: "Optional shell command to run in the forked box" })),
});

export const RaceCandidate = Schema.Struct({
  id: Schema.String.annotate({ description: "Candidate identifier" }),
  cmd: Schema.String.annotate({ description: "Shell command for this candidate" }),
});

export const RaceInput = Schema.Struct({
  candidates: Schema.optionalKey(Schema.Array(RaceCandidate).annotate({ description: "2 to 6 candidates to race" })),
  setup: Schema.optionalKey(
    Schema.Record(Schema.String, Schema.String).annotate({ description: "Optional /workspace files written before fork" })
  ),
  expectedStdout: Schema.optionalKey(Schema.String.annotate({ description: "Expected trimmed stdout for scoring" })),
});

export const ReceiptsInput = Schema.Struct({
  verify: Schema.optionalKey(
    Schema.Boolean.annotate({ description: "When true, cryptographically verify the Ed25519 receipt chain" })
  ),
});

export const AmberInput = Schema.Struct({
  action: Schema.optionalKey(
    Schema.Literals(["start", "answer", "evict", "status"]).annotate({
      description: "Amber lifecycle action (default start)",
    })
  ),
  token: Schema.optionalKey(Schema.String.annotate({ description: "Approval token from a paused Amber run" })),
  decision: Schema.optionalKey(Schema.Literals(["approve", "deny"]).annotate({ description: "Approval decision" })),
  reason: Schema.optionalKey(Schema.String.annotate({ description: "Reviewer reason for approve/deny" })),
});

export const ResetInput = Schema.Struct({
  wipe: Schema.optionalKey(Schema.Boolean.annotate({ description: "When true, wipe /workspace and Warden state" })),
});

export const NetPolicyInput = Schema.Struct({
  enabled: Schema.optionalKey(Schema.Boolean.annotate({ description: "Enable or disable outbound capability proxy" })),
  allow: Schema.optionalKey(Schema.Array(Schema.String).annotate({ description: "Replace domain allowlist (https only)" })),
  addAllow: Schema.optionalKey(Schema.Array(Schema.String).annotate({ description: "Append domains to allowlist" })),
  recordReplay: Schema.optionalKey(Schema.Boolean.annotate({ description: "Record GET responses in DO SQLite for offline replay" })),
  replayOnly: Schema.optionalKey(Schema.Boolean.annotate({ description: "Serve only recorded responses with zero live fetches" })),
  reset: Schema.optionalKey(Schema.Boolean.annotate({ description: "Clear existing policy and cache before applying" })),
});

export const NetFetchInput = Schema.Struct({
  url: Schema.String.annotate({ description: "Allowlisted https:// URL to fetch via host capability proxy" }),
  method: Schema.optionalKey(Schema.Literals(["GET", "HEAD", "POST"]).annotate({ description: "HTTP method (default GET)" })),
  body: Schema.optionalKey(Schema.String.annotate({ description: "Optional request body for POST" })),
  useReplay: Schema.optionalKey(Schema.Boolean.annotate({ description: "Prefer recorded SQLite response when available" })),
});

export const WarmBinsInput = Schema.Struct({
  bins: Schema.optionalKey(
    Schema.Array(Schema.String).annotate({ description: "Specific /opt/spore binaries to pre-warm (empty = all)" })
  ),
});

export const R2StatusInput = Schema.Struct({});

export const SnapshotSaveInput = Schema.Struct({
  windowMiB: Schema.optionalKey(Schema.Number.annotate({ description: "Memory window MiB to checkpoint (default 4)" })),
  full: Schema.optionalKey(Schema.Boolean.annotate({ description: "Checkpoint full 64 MiB linear memory" })),
});

export const SnapshotRestoreInput = Schema.Struct({
  generation: Schema.optionalKey(Schema.Number.annotate({ description: "Snapshot generation to verify & restore (default latest)" })),
});

export const SwarmWorker = Schema.Struct({
  id: Schema.String.annotate({ description: "Worker identifier" }),
  cmd: Schema.String.annotate({ description: "Shell command to run inside this child Durable Object" }),
  role: Schema.optionalKey(Schema.String.annotate({ description: "Optional worker role label" })),
});

export const SwarmInput = Schema.Struct({
  workers: Schema.Array(SwarmWorker).annotate({ description: "1 to 8 parallel child Durable Object workers" }),
  timeoutMs: Schema.optionalKey(Schema.Number.annotate({ description: "Per-worker timeout in ms (default 15000)" })),
});

export const McpfsStatusInput = Schema.Struct({});

export const McpfsMountInput = Schema.Struct({
  name: Schema.String.annotate({ description: "Mount directory name under /mnt/mcp/<name>" }),
  url: Schema.String.annotate({ description: "Remote HTTPS Streamable HTTP MCP endpoint URL" }),
  headers: Schema.optionalKey(
    Schema.Record(Schema.String, Schema.String).annotate({
      description: "Optional host-side auth headers (kept off Linux, attached by DO host)",
    })
  ),
  trust: Schema.optionalKey(
    Schema.Literals(["neutral", "untrusted", "sensitive"]).annotate({
      description:
        "VFS trust tier: untrusted taints kw_warden on read; sensitive enforces Ed25519 Tool Passports (-EACCES without valid token)",
    })
  ),
});

export const McpfsPassportInput = Schema.Struct({
  server: Schema.String.annotate({ description: "Sensitive /mnt/mcp/<server> name, e.g. stripe" }),
  tool: Schema.String.annotate({ description: "Exact tool name authorized by this passport" }),
  args: Schema.optionalKey(Schema.Unknown.annotate({ description: "Exact canonical arguments hashed into argsSha256" })),
  maxCalls: Schema.optionalKey(Schema.Number.annotate({ description: "Single-use default 1 (1..20)" })),
  ttlSec: Schema.optionalKey(Schema.Number.annotate({ description: "Lifetime in seconds (default 60)" })),
});

export const SemguardCheckInput = Schema.Struct({
  root: Schema.optionalKey(
    Schema.String.annotate({ description: "Directory inside the Linux box to check (default /workspace; /repo also supported)" })
  ),
  timeoutMs: Schema.optionalKey(Schema.Number.annotate({ description: "Timeout in milliseconds (default 25000)" })),
});

export const ScoutCheckInput = Schema.Struct({
  subpath: Schema.optionalKey(
    Schema.String.annotate({ description: "Preview subpath to inspect (default /)" })
  ),
  preferBrowser: Schema.optionalKey(
    Schema.Boolean.annotate({ description: "Use headless Cloudflare Browser Rendering when bound (default true)" })
  ),
});

export const BrowserActionInput = Schema.Struct({
  action: Schema.Literals(["goto", "click", "type", "eval", "screenshot", "a11y", "console"]).annotate({
    description: "Browser action to execute (always returns next @e1..@eN semantic snapshot and writes /workspace/browser/snapshot.txt)",
  }),
  url: Schema.optionalKey(Schema.String.annotate({ description: "Public HTTPS URL to navigate to" })),
  ref: Schema.optionalKey(Schema.String.annotate({ description: "Semantic element ref from previous snapshot (e.g. @e1, @e4)" })),
  selector: Schema.optionalKey(Schema.String.annotate({ description: "CSS selector or @eN ref for click/type" })),
  text: Schema.optionalKey(Schema.String.annotate({ description: "Text to insert for type action" })),
  expression: Schema.optionalKey(Schema.String.annotate({ description: "JavaScript expression for eval action" })),
  fidelity: Schema.optionalKey(
    Schema.Literals(["fast", "visual"]).annotate({
      description: "Snapshot fidelity: 'fast' (default, compact @e1..@eN text/refs) or 'visual' (also captures PNG screenshot)",
    })
  ),
  viewport: Schema.optionalKey(
    Schema.Struct({
      width: Schema.optionalKey(Schema.Number),
      height: Schema.optionalKey(Schema.Number),
    })
  ),
});

export function toToolInputSchema(schema) {
  const doc = Schema.toJsonSchemaDocument(schema);
  const raw = doc?.schema || { type: "object", properties: {} };
  const cleaned = {
    type: "object",
    properties: raw.properties || {},
  };
  if (Array.isArray(raw.required) && raw.required.length > 0) {
    cleaned.required = raw.required;
  }
  return cleaned;
}

export const WriteFilesInput = Schema.Struct({
  files: Schema.Array(Schema.Struct({
    path: Schema.String,
    content: Schema.String,
  })),
});
export const GitStatusInput = Schema.Struct({});
export const GitLogInput = Schema.Struct({
  limit: Schema.optional(Schema.Number),
});

export const SporeGraphStepInput = Schema.Struct({
  op: Schema.String,
  path: Schema.optional(Schema.String),
  cmd: Schema.optional(Schema.String),
  stdin: Schema.optional(Schema.String),
  cwd: Schema.optional(Schema.String),
  language: Schema.optional(Schema.String),
  action: Schema.optional(Schema.String),
  expected: Schema.optional(Schema.String),
  hostFiles: Schema.optional(Schema.Array(Schema.String)),
  files: Schema.optional(Schema.Array(Schema.Struct({ path: Schema.String, content: Schema.String }))),
});

export const SporeGraphInput = Schema.Struct({
  steps: Schema.Array(SporeGraphStepInput),
  stopOnError: Schema.optional(Schema.Boolean),
});
