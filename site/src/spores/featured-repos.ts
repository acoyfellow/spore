export interface FeaturedRepoEntry {
  readonly name: string;
  readonly ownerHandle: string;
  readonly badge: string;
  readonly title: string;
  readonly summary: string;
  readonly runtime: string;
  readonly tags: ReadonlyArray<string>;
}

export const FEATURED_REPOS: ReadonlyArray<FeaturedRepoEntry> = [
  {
    name: "lobe",
    ownerHandle: "acoyfellow",
    badge: "ML · 19-DO Spine",
    title: "Stackable .lobe Adapter Cartridges",
    summary: "Hot-swappable .lobe binary adapter cartridges on a frozen 19-DO LFM2-1.2B spine.",
    runtime: "lobe",
    tags: ["lobe", "lfm2", "wasm-simd", "durable-objects"],
  },
  {
    name: "prove",
    ownerHandle: "acoyfellow",
    badge: "Verification",
    title: "Shared Verification & Admission Engine",
    summary: "https://prove.customer0.dev — Lane-based code verification, proofs, and admission gates.",
    runtime: "worker",
    tags: ["prove", "verification", "receipts"],
  },
  {
    name: "cosm-ui-ultra",
    ownerHandle: "acoyfellow",
    badge: "Ultra · 57 KB Wasm",
    title: "Ultra COSM/2 Twin Patch Host",
    summary: "Ultra-compiled COSM/2 UI & 3D engine (0-import Wasm, 72.9 ns frames).",
    runtime: "ultra",
    tags: ["ultra", "cosm", "wasm", "ui"],
  },
  {
    name: "cosmic",
    ownerHandle: "acoyfellow",
    badge: "COSM/2 · MCP",
    title: "COSM/2 MCP Chat Renderer",
    summary: "https://cosmic.customer0.dev — COSM/2 MCP chat renderer with 2,471 B parser.",
    runtime: "cosm",
    tags: ["cosmic", "cosm2", "mcp"],
  },
  {
    name: "cloudterm",
    ownerHandle: "acoyfellow",
    badge: "Terminal · OSC 9999",
    title: "Cloudflare Terminal + Inline COSM/2",
    summary: "https://cloudterm.customer0.dev — Browser terminal with OSC 9999 inline COSM/2 widgets.",
    runtime: "pty",
    tags: ["cloudterm", "pty", "osc-9999", "cosm2"],
  },
  {
    name: "nemo-do",
    ownerHandle: "acoyfellow",
    badge: "30B MoE · DO+R2",
    title: "Containerless Sharded 30B MoE",
    summary: "Containerless sharded 30B MoE on Cloudflare Durable Objects + R2 + 591 B Wasm SIMD.",
    runtime: "wasm",
    tags: ["moe", "wasm-simd", "r2", "durable-objects"],
  },
  {
    name: "bitmamba-do",
    ownerHandle: "acoyfellow",
    badge: "Ternary SSM",
    title: "Ternary Mamba-2 in 0-Import Wasm",
    summary: "Ternary Mamba-2 SSM in 0-import WebAssembly with constant 4,144-byte state.",
    runtime: "wasm",
    tags: ["mamba", "ternary", "wasm"],
  },
  {
    name: "r36s-voice",
    ownerHandle: "acoyfellow",
    badge: "53 KB TTS",
    title: "sanoTTS Offline Neural Voice",
    summary: "53 KB offline neural TTS (sanoTTS en-hfc-26k) + System 0 dogfood demo.",
    runtime: "c99",
    tags: ["tts", "sanotts", "voice", "edge"],
  },
  {
    name: "mcp-forge-do",
    ownerHandle: "acoyfellow",
    badge: "MCP Gate",
    title: "OpenAPI -> Approved MCP Server",
    summary: "Compiles an OpenAPI 3.x spec into an MCP server with approval hold and kill switch.",
    runtime: "worker",
    tags: ["mcp", "openapi", "gate"],
  },
];

export const PROFILE_PINNED_REPOS: ReadonlyArray<string> = [
  "lobe",
  "prove",
  "cosm-ui-ultra",
  "cosmic",
  "cloudterm",
  "nemo-do",
];
