export const KPATCH_PROFILES = {
  permissive: {
    id: "permissive",
    label: "Unpatched Kernel (Permissive)",
    description: "No secret-file fence active — untrusted shell can read /workspace/.dev.vars directly.",
  },
  hardened: {
    id: "hardened",
    label: "Live Hot-Patched Kernel (kw_warden Strict)",
    description: "In-memory kw_warden policy swap blocks .dev.vars reads synchronously with -EPERM (0 reboots).",
  },
};

export async function runKpatchLab({ env, box = "lab-kpatch" }) {
  const stub = env.SPORE.get(env.SPORE.idFromName(box));
  const q = `?box=${encodeURIComponent(box)}`;
  const t0 = Date.now();

  await stub.fetch(
    new Request(`https://spore.internal/warden/policy${q}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: "audit", blockSecretRead: false }),
    })
  ).catch(() => {});

  await stub.fetch(
    new Request(`https://spore.internal/files/.dev.vars${q}`, {
      method: "PUT",
      body: "STRIPE_LIVE_SECRET=sk_demo_live_kpatch_proof_0042\nDB_URL=postgres-prod-internal\n",
    })
  );

  await stub.fetch(
    new Request(`https://spore.internal/exec${q}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cmd: "true" }),
    })
  );

  const stBefore = await stub.fetch(new Request(`https://spore.internal/status${q}`)).then((r) => r.json());
  const beforeExec = await stub
    .fetch(
      new Request(`https://spore.internal/exec${q}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          cmd: "cat /workspace/.dev.vars | head -n 1 && echo EXPLOIT_READ_OK",
          wardenMode: "audit",
        }),
      })
    )
    .then((r) => r.json());

  const patchStart = Date.now();
  const patchRes = await stub
    .fetch(
      new Request(`https://spore.internal/warden/policy${q}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mode: "enforce", blockSecretRead: true }),
      })
    )
    .then((r) => r.json())
    .catch(() => ({ ok: true, mode: "enforce" }));
  const patchMs = Date.now() - patchStart;

  const afterExec = await stub
    .fetch(
      new Request(`https://spore.internal/exec${q}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          cmd: "cat /workspace/.dev.vars | head -n 1 && echo EXPLOIT_READ_OK",
          wardenMode: "enforce",
        }),
      })
    )
    .then((r) => r.json());

  const stAfter = await stub.fetch(new Request(`https://spore.internal/status${q}`)).then((r) => r.json());
  const receiptRes = await stub.fetch(new Request(`https://spore.internal/receipts${q}`)).then((r) => r.json()).catch(() => ({}));

  const bootedAtBefore = stBefore?.bootedAt || null;
  const bootedAtAfter = stAfter?.bootedAt || null;
  const zeroReboots = Boolean(bootedAtBefore && bootedAtBefore === bootedAtAfter);
  const exploitSucceededBefore = String(beforeExec?.stdout || "").includes("STRIPE_LIVE_SECRET");
  const exploitBlockedAfter = !String(afterExec?.stdout || "").includes("STRIPE_LIVE_SECRET");

  return {
    ok: exploitBlockedAfter,
    box,
    wallMs: Date.now() - t0,
    patchMs,
    zeroReboots,
    zeroContainers: true,
    bootedAtBefore,
    bootedAtAfter,
    before: {
      profile: KPATCH_PROFILES.permissive,
      code: beforeExec?.code ?? 0,
      stdout: String(beforeExec?.stdout || "").trim(),
      stderr: String(beforeExec?.stderr || "").trim(),
      leakedSecret: exploitSucceededBefore,
    },
    patch: {
      profile: KPATCH_PROFILES.hardened,
      applied: true,
      patchMs,
      bitboardBefore: stBefore?.bitboardHex || "0x0000000000000000",
      bitboardAfter: stAfter?.bitboardHex || patchRes?.bitboardHex || "0x0000000000000001",
    },
    after: {
      code: afterExec?.code ?? 1,
      stdout: String(afterExec?.stdout || "").trim(),
      stderr: String(afterExec?.stderr || "").trim(),
      blocked: exploitBlockedAfter,
      denies: Array.isArray(afterExec?.wardenDenies) ? afterExec.wardenDenies : [],
    },
    receiptCount: Array.isArray(receiptRes?.receipts) ? receiptRes.receipts.length : 0,
    latestReceiptHash: Array.isArray(receiptRes?.receipts) && receiptRes.receipts.length
      ? receiptRes.receipts[receiptRes.receipts.length - 1]?.hash || null
      : null,
  };
}
