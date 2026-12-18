const README_MD = `# Zero-Secret Broker — Blast-Radius-Zero Execution Architecture

Eliminates cross-tenant secret dumps from shared native \`tcmalloc\` process memory by keeping the untrusted execution Worker **100% secret-less** and isolating all credentials behind a pure-TS, zero-untrusted-code Service Binding Worker (\`spore-secret-broker\`).

## Enforced Controls
1. **Execution-Worker Env Audit:** Fails closed if any \`SECRET\`, \`TOKEN\`, \`API_KEY\`, \`sk_live_\`, or \`ghp_\` binding exists in the execution Worker.
2. **Single-Use Ed25519 Capability Passports:** Short-lived, host-scoped, nonce-protected passports verified via WebCrypto Ed25519.
3. **IFC Taint Cutoff:** Refuses privileged secret use whenever caller \`IfcLattice\` mask carries \`UNTRUSTED_WEB\`, \`UNTRUSTED_MAIL\`, or \`UNTRUSTED_CHAT\`.
4. **SSRF & Metadata Guard:** Enforces \`https:\` public allowlisted hosts only; blocks loopback, RFC1918, CGNAT, and \`169.254.169.254\`.
5. **Output Secret Redaction:** Scrubs any accidental upstream secret reflection before returning bytes to the execution Worker.

## Files
- \`index.html\` — Live Zero-Secret Broker verifier UI
- \`broker-check.sh\` — In-box hygiene script verifying guest \`env\` has zero production credentials
- \`spore.json\` — Spore manifest
`;

const BROKER_CHECK_SH = `#!/bin/sh
set -eu
echo "Checking guest environment for leaked secrets..."
env | grep -E 'sk_live_|ghp_|STRIPE_SECRET|API_KEY' && exit 1 || echo "CLEAN: zero production secrets in guest env"
`;

const SPORE_JSON = JSON.stringify(
  {
    name: "zero-secret-broker",
    title: "Zero-Secret Broker · Capability-Scoped Ed25519 Secret Isolation",
    runtime: "linux-7.3-do",
    entry: "index.html",
    zeroContainers: true,
    apiEndpoint: "/api/hacktron/broker/demo",
  },
  null,
  2
);

const INDEX_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Zero-Secret Broker · Spore</title>
<style>
:root { color-scheme: light; --bg: #fafafa; --card: #ffffff; --ink: #111815; --muted: #5b6861; --line: #e2e8e4; --ok: #15803d; }
* { box-sizing: border-box; }
body { margin: 0; font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; background: var(--bg); color: var(--ink); line-height: 1.45; }
main { max-width: 960px; margin: 0 auto; padding: 20px 16px 40px; }
h1 { margin: 0 0 6px; font-size: 20px; }
p.sub { margin: 0 0 14px; color: var(--muted); font-size: 13.5px; }
.bar { display: flex; flex-wrap: wrap; gap: 8px; margin: 12px 0; }
button { min-height: 36px; padding: 6px 12px; border-radius: 8px; border: 1px solid var(--line); background: var(--card); color: var(--ink); font-size: 13px; font-weight: 500; cursor: pointer; }
button.primary { background: var(--ink); color: #fff; border-color: var(--ink); }
.card { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 14px; margin-top: 12px; }
pre { margin: 0; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; white-space: pre-wrap; word-break: break-word; max-height: 360px; overflow: auto; }
.pill { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 11.5px; font-weight: 600; background: #e8f5ec; color: var(--ok); }
</style>
</head>
<body>
<main>
  <h1>Zero-Secret Broker <span class="pill">BLAST RADIUS ZERO</span></h1>
  <p class="sub">Audit execution-Worker env hygiene and test Ed25519 capability passports, IFC taint cutoffs, replay rejection, SSRF blocks, and output redaction.</p>
  <div class="bar">
    <button id="btn-demo" class="primary" type="button">Run 5-Scenario Broker Proof</button>
    <button id="btn-audit" type="button">Audit Live Execution Worker Env</button>
  </div>
  <section class="card">
    <pre id="out">Click a button above to verify Zero-Secret Broker invariants.</pre>
  </section>
</main>
<script>
(function(){
  var out = document.getElementById("out");
  document.getElementById("btn-demo").addEventListener("click", async function(){
    out.textContent = "Running Ed25519 capability broker proof...";
    var res = await fetch("/api/hacktron/broker/demo", { method: "POST" });
    out.textContent = JSON.stringify(await res.json(), null, 2);
  });
  document.getElementById("btn-audit").addEventListener("click", async function(){
    out.textContent = "Auditing execution Worker env...";
    var res = await fetch("/api/hacktron/broker/audit");
    out.textContent = JSON.stringify(await res.json(), null, 2);
  });
})();
</script>
</body>
</html>
`;

export function buildZeroSecretBrokerSeedFiles() {
  return {
    "README.md": README_MD,
    "index.html": INDEX_HTML,
    "broker-check.sh": BROKER_CHECK_SH,
    "spore.json": SPORE_JSON,
  };
}
