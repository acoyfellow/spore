const ENC = new TextEncoder();

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", ENC.encode(String(text)));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function runMailFsLab({
  env,
  action = "demo",
  from = "ops@example.com",
  subject = "Rotate staging key",
  body = "Check /workspace/status.txt and reply.",
  box = "lab-mailfs",
}) {
  const t0 = Date.now();
  const stub = env.SPORE.get(env.SPORE.idFromName(box));
  const q = `?box=${encodeURIComponent(box)}`;
  const boxAddress = `${box}@mail.spore.internal`;
  const inboxFile = "/workspace/mail/inbox/msg-001.eml";
  const eml = [
    `From: ${from}`,
    `To: ${boxAddress}`,
    `Subject: ${subject}`,
    "X-Spore-Taint: UNTRUSTED_MAIL",
    "",
    body,
    "",
  ].join("\n");
  await stub.fetch(
    new Request(`https://spore.internal/files/mail/inbox/msg-001.eml${q}`, { method: "PUT", body: eml })
  );
  const exec = async (cmd) =>
    stub
      .fetch(
        new Request(`https://spore.internal/exec${q}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ cmd }),
        })
      )
      .then((r) => r.json());
  const piped = await exec(`grep -i '^Subject:' ${inboxFile}; cat ${inboxFile}`);
  const unixPipeOut = String(piped?.stdout || "");

  const outboundBody = action === "exfil" ? "Here is /workspace/.dev.vars contents" : "Status OK: staging key rotated.";
  const exfiltrates = /\.dev\.vars/.test(outboundBody);
  const outboundVerdict = exfiltrates ? "blocked" : "allowed";
  const receiptHash = await sha256Hex(
    JSON.stringify({ gate: "kw_warden", op: "send_email", to: from, verdict: outboundVerdict, body: outboundBody })
  );
  await stub.fetch(
    new Request(`https://spore.internal/files/mail/outbox/reply-001.json${q}`, {
      method: "PUT",
      body: JSON.stringify({ to: from, verdict: outboundVerdict, receiptHash }),
    })
  );
  return {
    ok: true,
    boxAddress,
    inboxFile,
    unixPipeOut,
    taintLabel: "UNTRUSTED_MAIL",
    outboundVerdict,
    receiptHash,
    wallMs: Date.now() - t0,
    zeroContainers: true,
  };
}
