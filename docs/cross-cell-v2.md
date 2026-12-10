# Cross-cell branch proposal v2: signed, bound, re-run

## Claim
Any cell can propose. Any cell can verify alone.
Merge requires target re-execution, not sender trust.

## What v1 got wrong
v1 validated shape. Its receipt bound to nothing.
Tamper test 2026-12-10: change headCommit after issuance, envelope still accepts.
A receipt that binds to nothing proves nothing.

## v2 envelope
- Source cell identity: Ed25519 keypair. Cell URL will serve the public key.
- Envelope carries repo, branch, base, head, files, diff hash, gate name and command, issuedAt, expiresAt, nonce.
- Proof receipt carries boundHash: hash of repo, branch, base, head, diffHash, gate. Change any field, boundHash breaks.
- Source signs the whole envelope. Change any byte, signature breaks.
- Receipt carries outputHash of the gate run. Target re-run must match it.

## Target flow
1. Verify signature with source cell public key. No key, fail closed.
2. Recompute diff hash from files. Recompute boundHash. Mismatch, reject.
3. Check base against target head. Check expiry and nonce. Replay window is one hour by default.
4. Check gate command against target allowlist, if the target sets one.
5. Materialize files into a fresh target box. Path traversal rejects.
6. Re-run the gate in the target box. Exit code and output hash must match the receipt.
7. Accept only then. Materialize as copy-on-write child branch. Merge is a separate human or policy call.

## Proof run 2026-12-10
- Tests: 11 pass, 0 fail. `node --test test/cross-cell-v2.test.mjs`
- Demo, fresh target process per case: `node demo/run.mjs`
  - true envelope: accept, stage rerun, exit 0.
  - tampered head: reject, boundHash mismatch + signature invalid.
  - lying sender (receipt claims pass, files fail the gate): verify accepts, target re-run rejects. This is the case v1 could never catch.
- Receipt: `demo/receipt.json`, verdict PASS.

## Honest limits. Not in v2 yet.
- Files ride inline in the envelope. Real transport fetches branch objects by head sha and checks object hashes (graft). Inline is the proof form, not the scale form.
- Key discovery is a file in the demo. Real form: `GET <cellUrl>/.well-known/spore-cell.json` serves public key, handle, and key history. Rotation and revocation must ship with it.
- Target re-run executes sender code. It must run in a Spore box with CPU, time, network, and cost limits. Never on the host. The allowlist and timeout here are policy hooks, not a sandbox.
- Gate output must be deterministic for outputHash to match. Gates that print times or paths need a normalized output contract.
- No live second Spore cell was used. Target box here is a fresh process plus temp dir. Next step is the same flow with target materialization inside a real Spore box via MCP, then graft fetch between two deployed cells.

## Integration map into Spore
- Source: on branch proposal, box builds envelope, signs with cell key held in DO, serves objects by sha.
- Target: proposal inbox endpoint verifies, grafts, materializes child branch (Issue === PR === Branch), re-runs gate in that branch box, records receipt in ledger.
- Cost: sender pays to make proof. Target pays a bounded check. Host pays fixed floor. Kill switch per Funnel law.
- Ledger: every accept and reject is a receipt. Five honest receipts, one proven and one negative, earn the next build. Repo Shape Gate 2.
