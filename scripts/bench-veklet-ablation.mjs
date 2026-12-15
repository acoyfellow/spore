import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { canonicalJsonString, sha256Hex } from "../src/core/primitives.mjs";
import {
  exportPublicKeyJwk,
  generateSigningKeyPair,
  importPublicKeyJwk,
} from "../src/receipt-chain.mjs";
import {
  VEKLET_BENCH_KERNELS,
  buildKernelTestHarnessC,
  compileVekletToC99,
  runSpeculativeConstrainedVekletDecode,
} from "../src/veklet.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..");
const OLLAMA_URL = process.env.OLLAMA_URL || "http://127.0.0.1:11434";
const OLLAMA_MODEL = process.env.VEKLET_MODEL || "inkling-2-mini:latest";
const RECEIPT_PATH = path.join(REPO, ".context", "veklet-ablation-receipt.json");
const REPORT_PATH = path.join(REPO, ".context", "veklet-ablation-report.md");

const ENC = new TextEncoder();

function toHex(buf) {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function fromHex(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForWorkerd(baseUrl, child, timeoutMs = 45_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`wrangler dev exited early with code ${child.exitCode}`);
    }
    try {
      const res = await fetch(`${baseUrl}/api/version`);
      if (res.ok) {return;}
    } catch {}
    await sleep(250);
  }
  throw new Error(`Timed out waiting for workerd at ${baseUrl}`);
}

async function doPutFile(baseUrl, box, filePath, content) {
  const res = await fetch(`${baseUrl}/api/files/${filePath}?box=${encodeURIComponent(box)}`, {
    method: "PUT",
    body: content,
  });
  if (!res.ok) {
    throw new Error(`PUT /api/files/${filePath} failed: ${res.status}`);
  }
}

async function doExec(baseUrl, box, cmd, timeoutMs = 20_000) {
  const t0 = Date.now();
  const res = await fetch(`${baseUrl}/api/exec?box=${encodeURIComponent(box)}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ cmd, timeoutMs }),
  });
  const data = await res.json().catch(() => ({ ok: false, error: "Invalid exec JSON" }));
  return {
    httpStatus: res.status,
    wallMs: Date.now() - t0,
    ok: Boolean(data?.ok) && Number(data?.exitCode) === 0,
    exitCode: data?.exitCode ?? null,
    stdout: String(data?.stdout || ""),
    stderr: String(data?.stderr || ""),
    bootMs: data?.bootMs ?? null,
  };
}

async function ollamaRawGenerate(prompt, { numPredict = 160, logprobs = false, topLogprobs = 12, stop = ["<|end_message|>"] } = {}) {
  const t0 = Date.now();
  const res = await fetch(`${OLLAMA_URL}/api/generate`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model: OLLAMA_MODEL,
      raw: true,
      prompt,
      stream: false,
      logprobs,
      top_logprobs: logprobs ? topLogprobs : undefined,
      options: {
        temperature: 0,
        num_predict: numPredict,
        stop,
      },
    }),
  });
  if (!res.ok) {
    throw new Error(`Ollama HTTP ${res.status}: ${await res.text()}`);
  }
  const j = await res.json();
  return {
    response: String(j.response || "").replace(/<\|end_message\|>[\s\S]*$/, ""),
    promptEvalCount: Number(j.prompt_eval_count || 0),
    evalCount: Number(j.eval_count || 0),
    wallMs: Date.now() - t0,
    logprobs: Array.isArray(j.logprobs) ? j.logprobs : [],
  };
}

function formatCParams(kernel) {
  return kernel.params
    .map((p) => {
      if (p.type === "i32[]") {return `int32_t *${p.name}`;}
      if (p.type === "u32") {return `uint32_t ${p.name}`;}
      return `int32_t ${p.name}`;
    })
    .join(", ");
}

function formatVekletSignature(kernel) {
  const params = kernel.params.map((p) => `${p.name}:${p.type}`).join(", ");
  return `fn ${kernel.name}(${params}) -> ${kernel.returnType}`;
}

function stripFences(raw) {
  const s = String(raw || "").trim();
  const m = /```[a-zA-Z0-9_-]*\n([\s\S]*?)```/.exec(s);
  return (m ? m[1] : s).trim();
}

function buildAsmPrompt(kernel, feedback = "") {
  const regMap = kernel.params
    .map((p, i) => (p.type === "i32[]" ? `x${i}=${p.name} (int32_t*)` : `w${i}=${p.name} (${p.type})`))
    .join(", ");
  const fb = feedback ? `\nPrevious attempt failed:\n${feedback}\nFix it.` : "";
  return [
    "<|message_user|>Write aarch64 GNU assembly (.text, .global, AAPCS64) for one function. Output ONLY assembly code, no markdown.",
    "Example:",
    ".text",
    ".global min_i32",
    "min_i32:",
    "  cmp w0, w1",
    "  csel w0, w0, w1, lt",
    "  ret",
    "",
    `Now write aarch64 GNU assembly for ${kernel.name}(${regMap}) returning ${kernel.returnType} in w0.`,
    `Task: ${kernel.description}${fb}<|end_message|><|message_model|><|content_thinking|><|content_text|>`,
  ].join("\n");
}

function buildC99Prompt(kernel, feedback = "") {
  const fb = feedback ? `\nPrevious attempt failed:\n${feedback}\nFix it.` : "";
  return [
    "<|message_user|>Write one C99 function using stdint.h types. Output ONLY the C function, no main(), no markdown.",
    "Example:",
    "int32_t min_i32(int32_t a, int32_t b) {",
    "  return a < b ? a : b;",
    "}",
    "",
    `Now write: int32_t ${kernel.name}(${formatCParams(kernel)})`,
    `Task: ${kernel.description}${fb}<|end_message|><|message_model|><|content_thinking|><|content_text|>`,
  ].join("\n");
}

function buildVekletPrompt(kernel, feedback = "") {
  const fb = feedback ? `\nPrevious attempt failed:\n${feedback}\nFix it.` : "";
  return [
    "<|message_user|>Write one Veklet function. Veklet syntax: no semicolons, no type keywords inside body, local vars assigned as x = expr, loops use while cond { ... }, branches use if cond { ... } else { ... } or cond ? a : b, return uses ret expr. Output ONLY the Veklet function, no markdown.",
    "Example:",
    "fn min_i32(a:i32, b:i32) -> i32 {",
    "  r = a < b ? a : b",
    "  ret r",
    "}",
    "",
    `Now write: ${formatVekletSignature(kernel)}`,
    `Task: ${kernel.description}${fb}<|end_message|><|message_model|><|content_thinking|><|content_text|>`,
  ].join("\n");
}

async function runAsmCandidateInDo(baseUrl, box, kernel, asmText) {
  const cleanAsm = stripFences(asmText);
  const decl = `extern int32_t ${kernel.name}(${formatCParams(kernel)});`;
  const harnessC = buildKernelTestHarnessC(kernel, decl);
  const tag = (await sha256Hex(`${kernel.id}\0${cleanAsm}\0${harnessC}`)).slice(0, 12);
  const asmFile = `vk_${tag}.S`;
  const cFile = `vk_${tag}.c`;
  await doPutFile(baseUrl, box, asmFile, `${cleanAsm}\n`);
  await doPutFile(baseUrl, box, cFile, harnessC);
  const exec = await doExec(baseUrl, box, `tcc -run /workspace/${cFile} /workspace/${asmFile}`);
  const m = /VEKLET_RESULT\s+(\d+)\/(\d+)/.exec(exec.stdout);
  const compiled = Boolean(m) || (exec.ok && !/error:|undefined symbol/i.test(exec.stderr));
  const passed = m ? Number(m[1]) : 0;
  const total = m ? Number(m[2]) : kernel.cases.length;
  const semanticPass = exec.ok && passed === kernel.cases.length && total === kernel.cases.length;
  return { compiled, semanticPass, passed, total, execMs: exec.wallMs, error: semanticPass ? "" : (exec.stderr || exec.stdout).slice(0, 240) };
}

async function runCCandidateInDo(baseUrl, box, kernel, cSource) {
  const harnessC = buildKernelTestHarnessC(kernel, cSource);
  const tag = (await sha256Hex(`${kernel.id}\0${harnessC}`)).slice(0, 12);
  const cFile = `vk_${tag}.c`;
  await doPutFile(baseUrl, box, cFile, harnessC);
  const exec = await doExec(baseUrl, box, `tcc -run /workspace/${cFile}`);
  const m = /VEKLET_RESULT\s+(\d+)\/(\d+)/.exec(exec.stdout);
  const compiled = Boolean(m) || (exec.ok && !/error:|undefined symbol/i.test(exec.stderr));
  const passed = m ? Number(m[1]) : 0;
  const total = m ? Number(m[2]) : kernel.cases.length;
  const semanticPass = exec.ok && passed === kernel.cases.length && total === kernel.cases.length;
  return { compiled, semanticPass, passed, total, execMs: exec.wallMs, error: semanticPass ? "" : (exec.stderr || exec.stdout).slice(0, 240) };
}

function summarizeArm(armId, rows) {
  const n = rows.length || 1;
  const sum = (fn) => rows.reduce((acc, r) => acc + Number(fn(r) || 0), 0);
  const firstCompile = rows.filter((r) => r.firstShotCompile).length;
  const firstPass = rows.filter((r) => r.firstShotSemanticPass).length;
  const finalPass = rows.filter((r) => r.finalSemanticPass).length;
  const compiledButWrongFirst = rows.filter((r) => r.firstShotCompile && !r.firstShotSemanticPass).length;
  const totalLlmOut = sum((r) => r.llmOutputTokens);
  const totalForced = sum((r) => r.forcedTokens);
  const totalPrompt = sum((r) => r.promptTokens);
  const totalTokens = totalPrompt + totalLlmOut;
  const totalWallMs = sum((r) => r.wallMs);
  const totalExecMs = sum((r) => r.doExecMs);
  const maskedSteps = sum((r) => r.maskedSteps);
  const avgValidProbShare = Number((sum((r) => r.avgValidProbShare ?? 1) / n).toFixed(4));
  return {
    armId,
    kernels: rows.length,
    firstShotCompileCount: firstCompile,
    firstShotCompileRate: Number((firstCompile / n).toFixed(4)),
    firstShotSemanticPassCount: firstPass,
    firstShotSemanticPassRate: Number((firstPass / n).toFixed(4)),
    compiledButWrongFirstCount: compiledButWrongFirst,
    finalSemanticPassCount: finalPass,
    finalSemanticPassRate: Number((finalPass / n).toFixed(4)),
    llmOutputTokens: totalLlmOut,
    forcedTokens: totalForced,
    forcedTokenRatio: totalLlmOut + totalForced > 0 ? Number((totalForced / (totalLlmOut + totalForced)).toFixed(4)) : 0,
    promptTokens: totalPrompt,
    totalTokens,
    totalWallMs,
    avgWallMs: Math.round(totalWallMs / n),
    avgDoExecMs: Math.round(totalExecMs / n),
    maskedSteps,
    avgValidProbShare,
  };
}

function renderSummaryTable(summary) {
  const header = [
    "| Arm | 1st Compile | 1st Semantic Pass | Compiled-But-Wrong | Final Pass | LLM Out Tok | Forced 0-Pass Tok | Total Tok | Avg Wall (ms) | Masked Steps |",
    "| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
  ];
  const rows = summary.map(
    (s) =>
      `| ${s.armId} | ${s.firstShotCompileCount}/${s.kernels} (${Math.round(s.firstShotCompileRate * 100)}%) | ${s.firstShotSemanticPassCount}/${s.kernels} (${Math.round(s.firstShotSemanticPassRate * 100)}%) | ${s.compiledButWrongFirstCount} | ${s.finalSemanticPassCount}/${s.kernels} (${Math.round(s.finalSemanticPassRate * 100)}%) | ${s.llmOutputTokens} | ${s.forcedTokens} (${Math.round(s.forcedTokenRatio * 100)}%) | ${s.totalTokens} | ${s.avgWallMs} | ${s.maskedSteps} |`
  );
  return [...header, ...rows].join("\n");
}

async function verifyReceiptFile() {
  if (!fs.existsSync(RECEIPT_PATH)) {
    throw new Error(`Receipt file missing: ${RECEIPT_PATH}`);
  }
  const receipt = JSON.parse(fs.readFileSync(RECEIPT_PATH, "utf8"));
  const canonicalPayload = canonicalJsonString(receipt.payload);
  const recomputedHash = await sha256Hex(canonicalPayload);
  if (recomputedHash !== receipt.payloadSha256) {
    throw new Error(`Payload hash mismatch: expected ${receipt.payloadSha256}, got ${recomputedHash}`);
  }
  const pubKey = await importPublicKeyJwk(receipt.publicKeyJwk);
  const validSig = await globalThis.crypto.subtle.verify(
    { name: "Ed25519" },
    pubKey,
    fromHex(receipt.signatureHex),
    ENC.encode(recomputedHash)
  );
  if (!validSig) {
    throw new Error("Ed25519 signature verification failed");
  }
  const p = receipt.payload;
  if (!p?.environment?.uname || !/Linux\s+aarch64/.test(p.environment.uname)) {
    throw new Error("Receipt missing verified Linux aarch64 DO uname");
  }
  if (!p?.referenceSuite?.allPassed || Number(p?.referenceSuite?.passedCount) < 10) {
    throw new Error("Receipt reference Veklet suite did not pass all 10 kernels in DO");
  }
  if (!Array.isArray(p.summary) || p.summary.length !== 4) {
    throw new Error("Receipt must contain all 4 ablation arms");
  }
  for (const arm of p.summary) {
    if (Number(arm.kernels) < 10) {
      throw new Error(`Arm ${arm.armId} ran fewer than 10 kernels (${arm.kernels})`);
    }
  }
  console.log("VERIFIED VEKLET 4-WAY ABLATION RECEIPT");
  console.log(`Receipt SHA-256: ${receipt.payloadSha256}`);
  console.log(`Model: ${p.environment.model} | Guest: ${p.environment.uname} | Reference DO: ${p.referenceSuite.passedCount}/${p.referenceSuite.totalCount}`);
  console.log("");
  console.log(renderSummaryTable(p.summary));
}

async function runAblation() {
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const persistDir = path.join("/tmp/veklet-ablation", `workerd-${Date.now()}-${port}`);
  fs.mkdirSync(persistDir, { recursive: true });
  const child = spawn(
    "npx",
    [
      "wrangler",
      "dev",
      "--local",
      "--ip",
      "127.0.0.1",
      "--port",
      String(port),
      "--persist-to",
      persistDir,
      "--show-interactive-dev-session=false",
    ],
    {
      cwd: REPO,
      detached: true,
      env: { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false" },
      stdio: ["ignore", "pipe", "pipe"],
    }
  );
  const logs = [];
  child.stdout.on("data", (d) => logs.push(String(d)));
  child.stderr.on("data", (d) => logs.push(String(d)));

  try {
    await waitForWorkerd(baseUrl, child, 45_000);
    const box = "veklet-ablation-box";
    const unameExec = await doExec(baseUrl, box, "uname -s -m");
    if (!unameExec.ok || !/Linux\s+aarch64/.test(unameExec.stdout)) {
      throw new Error(`Unexpected DO guest uname: ${unameExec.stdout} ${unameExec.stderr}`);
    }

    const referenceResults = [];
    for (const kernel of VEKLET_BENCH_KERNELS) {
      const res = await fetch(`${baseUrl}/api/lab/veklet`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ box, kernelId: kernel.id, action: "compile-and-run" }),
      }).then((r) => r.json());
      referenceResults.push({
        kernelId: kernel.id,
        ok: Boolean(res.ok),
        passed: Number(res.passed || 0),
        total: Number(res.total || kernel.cases.length),
        wallMs: Number(res.wallMs || 0),
      });
      if (!res.ok) {
        throw new Error(`Reference Veklet kernel ${kernel.id} failed in DO: ${JSON.stringify(res)}`);
      }
    }

    const policyExec = await doExec(baseUrl, box, "cat /mnt/llm/policy.json");
    const livePolicy = JSON.parse(policyExec.stdout);

    const armResults = {
      "A-raw-aarch64-asm": [],
      "B-unconstrained-c99": [],
      "C-veklet-unconstrained": [],
      "D-veklet-constrained-forced": [],
    };

    for (const kernel of VEKLET_BENCH_KERNELS) {
      console.log(`[kernel ${kernel.id}] running Arms A, B, C, D...`);

      {
        const t0 = Date.now();
        let promptTokens = 0;
        let llmOutputTokens = 0;
        let doExecMs = 0;
        let firstShotCompile = false;
        let firstShotSemanticPass = false;
        let finalSemanticPass = false;
        let feedback = "";
        let lastCode = "";
        for (let attempt = 1; attempt <= 2; attempt += 1) {
          const gen = await ollamaRawGenerate(buildAsmPrompt(kernel, feedback), { numPredict: 192 });
          promptTokens += gen.promptEvalCount;
          llmOutputTokens += gen.evalCount;
          lastCode = gen.response;
          const run = await runAsmCandidateInDo(baseUrl, box, kernel, gen.response);
          doExecMs += run.execMs;
          if (attempt === 1) {
            firstShotCompile = run.compiled;
            firstShotSemanticPass = run.semanticPass;
          }
          if (run.semanticPass) {
            finalSemanticPass = true;
            break;
          }
          feedback = run.error || "Output did not pass all tests.";
        }
        armResults["A-raw-aarch64-asm"].push({
          kernelId: kernel.id,
          firstShotCompile,
          firstShotSemanticPass,
          finalSemanticPass,
          promptTokens,
          llmOutputTokens,
          forcedTokens: 0,
          maskedSteps: 0,
          avgValidProbShare: 1,
          wallMs: Date.now() - t0,
          doExecMs,
          snippet: lastCode.slice(0, 180),
        });
      }

      {
        const t0 = Date.now();
        let promptTokens = 0;
        let llmOutputTokens = 0;
        let doExecMs = 0;
        let firstShotCompile = false;
        let firstShotSemanticPass = false;
        let finalSemanticPass = false;
        let feedback = "";
        let lastCode = "";
        for (let attempt = 1; attempt <= 2; attempt += 1) {
          const gen = await ollamaRawGenerate(buildC99Prompt(kernel, feedback), { numPredict: 192 });
          promptTokens += gen.promptEvalCount;
          llmOutputTokens += gen.evalCount;
          lastCode = stripFences(gen.response);
          const run = await runCCandidateInDo(baseUrl, box, kernel, lastCode);
          doExecMs += run.execMs;
          if (attempt === 1) {
            firstShotCompile = run.compiled;
            firstShotSemanticPass = run.semanticPass;
          }
          if (run.semanticPass) {
            finalSemanticPass = true;
            break;
          }
          feedback = run.error || "Output did not pass all tests.";
        }
        armResults["B-unconstrained-c99"].push({
          kernelId: kernel.id,
          firstShotCompile,
          firstShotSemanticPass,
          finalSemanticPass,
          promptTokens,
          llmOutputTokens,
          forcedTokens: 0,
          maskedSteps: 0,
          avgValidProbShare: 1,
          wallMs: Date.now() - t0,
          doExecMs,
          snippet: lastCode.slice(0, 180),
        });
      }

      {
        const t0 = Date.now();
        let promptTokens = 0;
        let llmOutputTokens = 0;
        let doExecMs = 0;
        let firstShotCompile = false;
        let firstShotSemanticPass = false;
        let finalSemanticPass = false;
        let feedback = "";
        let lastCode = "";
        for (let attempt = 1; attempt <= 2; attempt += 1) {
          const gen = await ollamaRawGenerate(buildVekletPrompt(kernel, feedback), { numPredict: 160 });
          promptTokens += gen.promptEvalCount;
          llmOutputTokens += gen.evalCount;
          lastCode = stripFences(gen.response);
          const compiled = compileVekletToC99(lastCode);
          if (!compiled.ok) {
            if (attempt === 1) {
              firstShotCompile = false;
              firstShotSemanticPass = false;
            }
            feedback = `Veklet compiler error (${compiled.code}): ${compiled.error}`;
            continue;
          }
          const run = await runCCandidateInDo(baseUrl, box, kernel, compiled.cSource);
          doExecMs += run.execMs;
          if (attempt === 1) {
            firstShotCompile = run.compiled;
            firstShotSemanticPass = run.semanticPass;
          }
          if (run.semanticPass) {
            finalSemanticPass = true;
            break;
          }
          feedback = run.error || "Failed test vectors.";
        }
        armResults["C-veklet-unconstrained"].push({
          kernelId: kernel.id,
          firstShotCompile,
          firstShotSemanticPass,
          finalSemanticPass,
          promptTokens,
          llmOutputTokens,
          forcedTokens: 0,
          maskedSteps: 0,
          avgValidProbShare: 1,
          wallMs: Date.now() - t0,
          doExecMs,
          snippet: lastCode.slice(0, 180),
        });
      }

      {
        const t0 = Date.now();
        let promptTokens = 0;
        let llmOutputTokens = 0;
        let forcedTokens = 0;
        let maskedSteps = 0;
        let validProbShare = 1;
        let doExecMs = 0;
        let firstShotCompile = false;
        let firstShotSemanticPass = false;
        let finalSemanticPass = false;
        let feedback = "";
        let lastCode = "";
        for (let attempt = 1; attempt <= 2; attempt += 1) {
          const basePrompt = buildVekletPrompt(kernel, feedback);
          const decoded = await runSpeculativeConstrainedVekletDecode({
            spec: kernel,
            maxBursts: 8,
            maxTokens: 120,
            burstFn: async (prefix) => {
              const g = await ollamaRawGenerate(`${basePrompt}${prefix}`, {
                numPredict: 24,
                logprobs: true,
                topLogprobs: 16,
              });
              return {
                evalCount: g.evalCount,
                promptEvalCount: g.promptEvalCount,
                logprobs: g.logprobs,
              };
            },
          });
          promptTokens += decoded.metrics.modelPromptTokens;
          llmOutputTokens += decoded.metrics.llmTokens;
          forcedTokens += decoded.metrics.forcedTokens;
          maskedSteps += decoded.metrics.maskedSteps;
          validProbShare = decoded.metrics.avgValidProbShare;
          lastCode = decoded.source;
          if (!decoded.ok) {
            if (attempt === 1) {
              firstShotCompile = false;
              firstShotSemanticPass = false;
            }
            feedback = `Veklet compiler error: ${decoded.compiled?.error || "invalid"}`;
            continue;
          }
          const run = await runCCandidateInDo(baseUrl, box, kernel, decoded.compiled.cSource);
          doExecMs += run.execMs;
          if (attempt === 1) {
            firstShotCompile = run.compiled;
            firstShotSemanticPass = run.semanticPass;
          }
          if (run.semanticPass) {
            finalSemanticPass = true;
            break;
          }
          feedback = run.error || "Compiled cleanly but failed test vectors.";
        }
        armResults["D-veklet-constrained-forced"].push({
          kernelId: kernel.id,
          firstShotCompile,
          firstShotSemanticPass,
          finalSemanticPass,
          promptTokens,
          llmOutputTokens,
          forcedTokens,
          maskedSteps,
          avgValidProbShare: validProbShare,
          wallMs: Date.now() - t0,
          doExecMs,
          snippet: lastCode.slice(0, 180),
        });
      }
    }

    const summary = Object.entries(armResults).map(([armId, rows]) => summarizeArm(armId, rows));
    const payload = {
      schemaVersion: "veklet-ablation-v1",
      generatedAt: new Date().toISOString(),
      environment: {
        model: OLLAMA_MODEL,
        ollamaUrl: OLLAMA_URL,
        uname: unameExec.stdout.trim(),
        doBootMs: unameExec.bootMs,
        livePolicyPathCount: Array.isArray(livePolicy?.allowedPaths) ? livePolicy.allowedPaths.length : 0,
      },
      referenceSuite: {
        allPassed: referenceResults.every((r) => r.ok),
        passedCount: referenceResults.filter((r) => r.ok).length,
        totalCount: referenceResults.length,
        results: referenceResults,
      },
      summary,
      arms: armResults,
    };

    const canonicalPayload = canonicalJsonString(payload);
    const payloadSha256 = await sha256Hex(canonicalPayload);
    const keyPair = await generateSigningKeyPair();
    const publicKeyJwk = await exportPublicKeyJwk(keyPair);
    const sigBuf = await globalThis.crypto.subtle.sign({ name: "Ed25519" }, keyPair.privateKey, ENC.encode(payloadSha256));
    const receipt = {
      version: "veklet-receipt-v1",
      algorithm: "Ed25519",
      payloadSha256,
      signatureHex: toHex(sigBuf),
      publicKeyJwk,
      payload,
    };

    fs.mkdirSync(path.dirname(RECEIPT_PATH), { recursive: true });
    fs.writeFileSync(RECEIPT_PATH, `${JSON.stringify(receipt, null, 2)}\n`);

    const reportMd = [
      "# Veklet 4-Way Ablation Inside a Real Spore Linux 7.3 DO",
      "",
      `- **Generated:** ${payload.generatedAt}`,
      `- **Model:** \`${OLLAMA_MODEL}\` (local Ollama, temperature 0, 1-shot syntax example per arm, max 2 attempts)`,
      `- **Execution Host:** Real local \`workerd\` Spore Linux 7.3 DO (\`${payload.environment.uname}\`, \`tcc -run\`)`,
      `- **Reference Veklet Suite in DO:** ${payload.referenceSuite.passedCount}/${payload.referenceSuite.totalCount} passed`,
      `- **Signed Receipt SHA-256 (Ed25519):** \`${payloadSha256}\``,
      "",
      renderSummaryTable(summary),
      "",
    ].join("\n");
    fs.writeFileSync(REPORT_PATH, reportMd);

    console.log("\n=== ABLATION COMPLETE ===");
    console.log(reportMd);
  } finally {
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {}
    try {
      fs.rmSync(persistDir, { recursive: true, force: true });
    } catch {}
  }
}

if (process.argv.includes("--verify")) {
  await verifyReceiptFile();
} else {
  await runAblation();
}
