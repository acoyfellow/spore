import { Schema } from "effect";
import { HttpApi, HttpApiEndpoint, HttpApiGroup, OpenApi } from "effect/http-api";
import {
  AmberInput,
  BrowserActionInput,
  EvalJsInput,
  ExecInput,
  ForkInput,
  McpfsMountInput,
  McpfsPassportInput,
  MountRepoInput,
  NetFetchInput,
  NetPolicyInput,
  RaceInput,
  RewindInput,
  ScoutCheckInput,
  SemguardCheckInput,
  SnapshotRestoreInput,
  SnapshotSaveInput,
  SwarmInput,
  WarmBinsInput,
} from "./schema.mjs";
import { SPORE_OPERATIONS } from "./service.mjs";

const BoxQuery = Schema.Struct({
  box: Schema.optionalKey(Schema.String.annotate({ description: "Durable Object box name (default: default)" })),
});

const WipeQuery = Schema.Struct({
  box: Schema.optionalKey(Schema.String),
  wipe: Schema.optionalKey(Schema.String.annotate({ description: "Set to 1 to wipe /workspace and Warden state" })),
});

const HistoryQuery = Schema.Struct({
  box: Schema.optionalKey(Schema.String),
  limit: Schema.optionalKey(Schema.String.annotate({ description: "Max history steps (1..25)" })),
});

const boxGroup = HttpApiGroup.make("box")
  .add(
    HttpApiEndpoint.post("exec", "/api/exec", {
      query: BoxQuery,
      payload: ExecInput,
      success: Schema.Unknown,
    })
  )
  .add(
    HttpApiEndpoint.post("evalJs", "/api/js", {
      query: BoxQuery,
      payload: EvalJsInput,
      success: Schema.Unknown,
    })
  )
  .add(
    HttpApiEndpoint.get("listFiles", "/api/files", {
      query: BoxQuery,
      success: Schema.Unknown,
    })
  )
  .add(
    HttpApiEndpoint.post("mountRepo", "/api/repo/mount", {
      query: BoxQuery,
      payload: MountRepoInput,
      success: Schema.Unknown,
    })
  )
  .add(
    HttpApiEndpoint.get("repoDiff", "/api/repo/diff", {
      query: BoxQuery,
      success: Schema.Unknown,
    })
  )
  .add(
    HttpApiEndpoint.get("listSpores", "/api/spores", {
      success: Schema.Unknown,
    })
  )
  .add(
    HttpApiEndpoint.get("binsStatus", "/api/bins/status", {
      query: BoxQuery,
      success: Schema.Unknown,
    })
  )
  .add(
    HttpApiEndpoint.get("history", "/api/history", {
      query: HistoryQuery,
      success: Schema.Unknown,
    })
  )
  .add(
    HttpApiEndpoint.post("rewind", "/api/rewind", {
      query: BoxQuery,
      payload: RewindInput,
      success: Schema.Unknown,
    })
  )
  .add(
    HttpApiEndpoint.post("fork", "/api/fork", {
      query: BoxQuery,
      payload: ForkInput,
      success: Schema.Unknown,
    })
  )
  .add(
    HttpApiEndpoint.post("race", "/api/race", {
      query: BoxQuery,
      payload: RaceInput,
      success: Schema.Unknown,
    })
  )
  .add(
    HttpApiEndpoint.get("receipts", "/api/receipts", {
      query: BoxQuery,
      success: Schema.Unknown,
    })
  )
  .add(
    HttpApiEndpoint.post("verifyReceipts", "/api/receipts/verify", {
      query: BoxQuery,
      success: Schema.Unknown,
    })
  )
  .add(
    HttpApiEndpoint.post("amberStart", "/api/amber/start", {
      query: BoxQuery,
      payload: AmberInput,
      success: Schema.Unknown,
    })
  )
  .add(
    HttpApiEndpoint.post("reset", "/api/reset", {
      query: WipeQuery,
      success: Schema.Unknown,
    })
  )
  .add(
    HttpApiEndpoint.get("status", "/api/status", {
      query: BoxQuery,
      success: Schema.Unknown,
    })
  )
  .add(
    HttpApiEndpoint.post("netPolicy", "/api/net/policy", {
      query: BoxQuery,
      payload: NetPolicyInput,
      success: Schema.Unknown,
    })
  )
  .add(
    HttpApiEndpoint.post("netFetch", "/api/net/fetch", {
      query: BoxQuery,
      payload: NetFetchInput,
      success: Schema.Unknown,
    })
  )
  .add(
    HttpApiEndpoint.post("warmBins", "/api/bins/warm", {
      query: BoxQuery,
      payload: WarmBinsInput,
      success: Schema.Unknown,
    })
  )
  .add(
    HttpApiEndpoint.get("r2Status", "/api/r2/status", {
      query: BoxQuery,
      success: Schema.Unknown,
    })
  )
  .add(
    HttpApiEndpoint.post("snapshotSave", "/api/snapshot/save", {
      query: BoxQuery,
      payload: SnapshotSaveInput,
      success: Schema.Unknown,
    })
  )
  .add(
    HttpApiEndpoint.post("snapshotRestore", "/api/snapshot/restore", {
      query: BoxQuery,
      payload: SnapshotRestoreInput,
      success: Schema.Unknown,
    })
  )
  .add(
    HttpApiEndpoint.post("swarm", "/api/swarm", {
      query: BoxQuery,
      payload: SwarmInput,
      success: Schema.Unknown,
    })
  )
  .add(
    HttpApiEndpoint.get("mcpfsStatus", "/api/mcpfs/status", {
      query: BoxQuery,
      success: Schema.Unknown,
    })
  )
  .add(
    HttpApiEndpoint.post("mcpfsMount", "/api/mcpfs/mount", {
      query: BoxQuery,
      payload: McpfsMountInput,
      success: Schema.Unknown,
    })
  )
  .add(
    HttpApiEndpoint.post("semguardCheck", "/api/semguard/check", {
      query: BoxQuery,
      payload: SemguardCheckInput,
      success: Schema.Unknown,
    })
  )
  .add(
    HttpApiEndpoint.post("mcpfsMintPassport", "/api/mcpfs/passport", {
      query: BoxQuery,
      payload: McpfsPassportInput,
      success: Schema.Unknown,
    })
  )
  .add(
    HttpApiEndpoint.post("scoutCheck", "/api/scout", {
      query: BoxQuery,
      payload: ScoutCheckInput,
      success: Schema.Unknown,
    })
  )
  .add(
    HttpApiEndpoint.post("browserAction", "/api/browser", {
      query: BoxQuery,
      payload: BrowserActionInput,
      success: Schema.Unknown,
    })
  );

export const SporeHttpApi = HttpApi.make("spore").add(boxGroup);

export function buildOpenApiSpec(origin = "https://spore.customer0.dev") {
  const base = OpenApi.fromApi(SporeHttpApi);
  return {
    ...base,
    info: {
      title: "spore — Linux 7.3 inside a Cloudflare Durable Object",
      version: "0.2.0",
      description:
        "Single Effect v4 SporeBox core exposed identically via REST/OpenAPI, Streamable HTTP MCP (29 tools + compact mode), WebSocket/SSH interactive shell, CLI, and Browser.",
    },
    servers: [{ url: origin }],
  };
}

export function buildDoorsDiscovery(origin = "https://spore.customer0.dev") {
  const wsOrigin = origin.replace(/^http/, "ws");
  return {
    name: "spore",
    core: "effect-v4 (SporeBox Context.Service + Schema + HttpApi)",
    operations: SPORE_OPERATIONS.map((op) => op.name),
    doors: {
      browser: {
        url: `${origin}/`,
        description: "effect/ui bootloader + cloudterm terminal across 11 live spores",
      },
      rest: {
        openapi: `${origin}/openapi.json`,
        example: `curl -sS -X POST "${origin}/api/exec?box=demo" -H "content-type: application/json" -d '{"cmd":"uname -a"}'`,
      },
      mcp: {
        url: `${origin}/mcp?box=demo`,
        protocol: "mcp-streamable-http",
        tools: SPORE_OPERATIONS.length,
      },
      ws_ssh: {
        url: `${wsOrigin}/ws?box=demo`,
        cli: `npx --yes --package=github:acoyfellow/spore spore ssh demo`,
        local: `node bin/spore.mjs ssh demo --url ${origin}`,
        description:
          "Interactive terminal session over WebSocket into the exact same LinuxBox Durable Object (supports JSON frames and raw line mode).",
      },
      cli: {
        local: `node bin/spore.mjs exec "uname -a" --box demo --url ${origin}`,
        commands: [
          "exec",
          "ssh",
          "shell",
          "mount",
          "diff",
          "bins",
          "spores",
          "history",
          "rewind",
          "fork",
          "race",
          "receipts",
          "semguard",
          "passport",
          "reset",
        ],
      },
    },
  };
}
