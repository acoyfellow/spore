import fs from "node:fs";
import { Story } from "@alchemy.run/domain/Story";
import * as Verify from "@alchemy.run/domain/Verify";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import { describe, expect, it } from "vitest";
import {
  ExpiryAlarmRefused,
  GitPackPushed,
  GitRepoProvisioned,
  GitRepoRepacked,
  HandleExpiryAlarm,
  ProvisionGitRepo,
  PushGitPack,
  RepackGitRepo,
} from "../src/GitRepo/GitRepo.commands.ts";
import {
  CorruptPackRejected,
  SporeGitRepoId,
  StaleRefRejected,
} from "../src/GitRepo/GitRepo.rejections.ts";
import { SporeGitModel, SporeGitRepo } from "../src/GitRepo/SporeGitRepo.aggregate.ts";

const NodeFsLayer = Layer.mergeAll(
  Path.layer,
  FileSystem.layerNoop({
    exists: (p) => Effect.sync(() => fs.existsSync(p)),
    readFileString: (p) => Effect.sync(() => fs.readFileSync(p, "utf8")),
    realPath: (p) => Effect.sync(() => fs.realpathSync(p)),
  })
);

const story = Story.make(SporeGitModel);
const repoId = SporeGitRepoId.make("box-starter-vite");

describe("SporeGitRepo Alchemy Domain behavior model", () => {
  it("inductively proves all 10 persistence, CAS, fsck, and zero-deletion rules with Z3", async () => {
    const report = await Effect.runPromise(
      Verify.aggregate(SporeGitRepo, {
        source: new URL("../src/GitRepo/SporeGitRepo.aggregate.ts", import.meta.url),
        require: {
          proved: [
            "NeverDeleted",
            "AlwaysPersistent",
            "NeverSyncsUpstreamGitHub",
            "PositiveObjectsAndBytesWhenActive",
            "RepackCountNonNegative",
            "RefusedExpiryCountNonNegative",
            "ActiveRepoNeverReturnsToEmpty",
            "ObjectCountNeverShrinks",
            "RepackPreservesExactObjectCount",
            "ExpiryAlarmPreservesRepoAndHead",
          ],
        },
      }).pipe(Effect.provide(NodeFsLayer))
    );
    expect(report.undone).toEqual([]);
    expect(report.rules.length).toBe(10);
    expect(report.rules.every((r) => r.standing === "proved")).toBe(true);
  }, 30_000);

  it("enforces eject -> push -> stale-reject -> repack -> refuse-expiry story", async () => {
    await Effect.runPromise(
      story(
        Story.when(
          new ProvisionGitRepo({
            repoId,
            headOid: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            objectCount: 180,
            packBytes: 640_000,
            strictHashVerified: true,
            sourceKind: "eject",
          })
        ),
        Story.then(
          SporeGitRepo.ref(repoId),
          new GitRepoProvisioned({
            headOid: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            objectCount: 180,
            packBytes: 640_000,
            sourceKind: "eject",
          })
        ),
        Story.when(
          new PushGitPack({
            repoId,
            expectedOldOid: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            newHeadOid: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
            addedObjects: 4,
            newPackBytes: 645_120,
            strictHashVerified: true,
          })
        ),
        Story.then(
          SporeGitRepo.ref(repoId),
          new GitPackPushed({
            previousHeadOid: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            headOid: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
            addedObjects: 4,
            newPackBytes: 645_120,
          })
        ),
        Story.when(
          new PushGitPack({
            repoId,
            expectedOldOid: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            newHeadOid: "cccccccccccccccccccccccccccccccccccccccc",
            addedObjects: 2,
            newPackBytes: 648_000,
            strictHashVerified: true,
          })
        ),
        Story.rejected(
          new StaleRefRejected({
            expectedOid: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            actualOid: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
          })
        ),
        Story.when(
          new RepackGitRepo({
            repoId,
            outputObjects: 184,
            outputPackBytes: 410_000,
            strictFsckPassed: true,
            tier: "flat",
          })
        ),
        Story.then(
          SporeGitRepo.ref(repoId),
          new GitRepoRepacked({
            beforeBytes: 645_120,
            afterBytes: 410_000,
            objectCount: 184,
            tier: "flat",
          })
        ),
        Story.when(
          new RepackGitRepo({
            repoId,
            outputObjects: 180,
            outputPackBytes: 400_000,
            strictFsckPassed: true,
            tier: "paged",
          })
        ),
        Story.rejected(
          new CorruptPackRejected({
            reason: "repack failed strict fsck or object count mismatch",
          })
        ),
        Story.when(
          new HandleExpiryAlarm({
            repoId,
            reason: "legacy-1h-ttl",
          })
        ),
        Story.then(
          SporeGitRepo.ref(repoId),
          new ExpiryAlarmRefused({
            reason: "legacy-1h-ttl",
          })
        ),
        Story.state(SporeGitRepo.ref(repoId), {
          _tag: "Active",
          persistent: true,
          deleted: false,
          upstreamSync: "none",
          headOid: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
          objectCount: 184,
          packBytes: 410_000,
          repackCount: 1,
          refusedExpiryAlarms: 1,
          lastRepackBeforeBytes: 645_120,
          lastRepackAfterBytes: 410_000,
        })
      )
    );
  });
});
