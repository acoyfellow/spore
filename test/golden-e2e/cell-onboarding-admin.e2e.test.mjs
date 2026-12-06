import assert from "node:assert/strict";
import test from "node:test";
import { verifyTraceAgainstSpec } from "../../scripts/model-check.mjs";
import cellAdminSpec from "../../specs/cell-onboarding-admin.spec.mjs";
import { buildAdminOverview } from "../../src/admin.mjs";
import { CellRegistryStore } from "../../src/cell/deployer.mjs";
import { isValidCellUrl } from "../../src/cell/proxy.mjs";
import { createSeededDoSqlite } from "../helpers/do-sqlite.mjs";

const SLASH = String.fromCharCode(47);
const ORIGIN = `https:${SLASH}${SLASH}spore.customer0.dev`;
const PUBLIC_CELL = `https:${SLASH}${SLASH}alice-cell.workers.dev`;
const SSRF_CELL = `http:${SLASH}${SLASH}127.0.0.1:8787`;

test("E2E golden path: cell-onboarding-admin seeded SQLite cell lifecycle & read-only admin verified against spec", async () => {
  const { sql, writes } = createSeededDoSqlite();
  const cellStore = new CellRegistryStore(sql);

  const trace = [{ action: "init", state: cellAdminSpec.init() }];

  assert.equal(isValidCellUrl(SSRF_CELL), false);
  trace.push({
    action: "attempt_private_cell_url",
    state: {
      cellConnected: false,
      cellUrlKind: "none",
      adminAllowedForNonAdmin: false,
      adminWriteAccepted: false,
    },
  });

  assert.equal(isValidCellUrl(PUBLIC_CELL), true);
  cellStore.saveCell("alice@example.com", {
    workerName: "alice-cell",
    cellUrl: PUBLIC_CELL,
    bindings: ["SPORE"],
  });
  assert.equal(cellStore.getCell("alice@example.com")?.cellUrl, PUBLIC_CELL);
  trace.push({
    action: "connect_public_https_cell",
    state: {
      cellConnected: true,
      cellUrlKind: "public_https",
      adminAllowedForNonAdmin: false,
      adminWriteAccepted: false,
    },
  });

  const nonAdminRes = await buildAdminOverview({
    request: new Request(`${ORIGIN}/api/admin/overview`, { method: "GET" }),
    identity: { authenticated: true, role: "user", user: { email: "alice@example.com" } },
    env: { SPORE_ADMIN_EMAILS: "admin@example.com" },
  });
  assert.equal(nonAdminRes.status, 403);
  assert.equal(nonAdminRes.body.ok, false);
  trace.push({
    action: "non_admin_get_overview",
    state: {
      cellConnected: true,
      cellUrlKind: "public_https",
      adminAllowedForNonAdmin: nonAdminRes.status === 200,
      adminWriteAccepted: false,
    },
  });

  const adminOk = await buildAdminOverview({
    request: new Request(`${ORIGIN}/api/admin/overview`, { method: "GET" }),
    identity: { authenticated: true, role: "admin", user: { email: "admin@example.com", isAdmin: true } },
    env: { SPORE_ADMIN_EMAILS: "admin@example.com" },
  });
  assert.equal(adminOk.status, 200);
  assert.equal(adminOk.body.ok, true);
  assert.equal(adminOk.body.readOnly, true);

  cellStore.deleteCell("alice@example.com");
  assert.equal(cellStore.getCell("alice@example.com"), null);
  trace.push({
    action: "disconnect_cell",
    state: {
      cellConnected: false,
      cellUrlKind: "none",
      adminAllowedForNonAdmin: false,
      adminWriteAccepted: false,
    },
  });

  assert.ok(writes.length >= 2);
  const check = verifyTraceAgainstSpec(cellAdminSpec, trace);
  assert.equal(check.ok, true, JSON.stringify(check));
});
